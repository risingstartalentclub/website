import { impersonatedName, impersonationBlockedMessage } from "@/lib/impersonation";
import { findUnusedPayment, recoverPaidOrders } from "@/lib/payments";
import { limitPayment } from "@/lib/public-limits";
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  RazorpayError,
  razorpayKeyId,
  rupeesToPaise,
} from "@/lib/razorpay";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, isServiceRoleConfigured, paymentSetupMessage } from "@/lib/supabase/service";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, message: string) {
  return Response.json({ ok: false, message }, { status });
}

export async function POST(request: Request) {
  if (await impersonatedName()) return fail(403, impersonationBlockedMessage);
  if (!isSupabaseConfigured() || !isRazorpayConfigured() || !isServiceRoleConfigured()) {
    return fail(503, paymentSetupMessage);
  }

  let body: { contestSlug?: unknown; participantId?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, "Send the contest to pay for.");
  }
  const contestSlug = typeof body.contestSlug === "string" ? body.contestSlug.trim() : "";
  const participantId = typeof body.participantId === "string" ? body.participantId.trim() : "";
  if (!/^[a-z0-9-]{2,80}$/i.test(contestSlug)) return fail(400, "Choose a contest before paying.");
  if (participantId && !uuidPattern.test(participantId)) return fail(400, "Choose one of your children.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Log in with the parent account before paying.");

  const { data: parent } = await supabase
    .from("parents")
    .select("email, full_name, mobile")
    .eq("id", user.id)
    .maybeSingle();
  if (!parent || typeof parent.email !== "string") {
    return fail(401, "Log in with the parent account before paying.");
  }

  const limited = await limitPayment(parent.email);
  if (!limited.allowed) return fail(429, limited.message);

  const { data: contest, error: contestError } = await supabase
    .from("contests")
    .select("slug, name, registration_status, entry_fee")
    .eq("slug", contestSlug)
    .maybeSingle();
  if (contestError) return fail(500, "We could not open this contest. Please try again in a moment.");
  if (!contest || contest.registration_status === "closed") {
    return fail(400, "This contest is not open for entries.");
  }
  const amountPaise = rupeesToPaise(contest.entry_fee);
  if (amountPaise === 0) return fail(400, "This contest is free. No payment is needed.");
  if (amountPaise < 100) return fail(400, "The entry fee must be at least ₹1.");

  if (participantId) {
    const { data: child } = await supabase
      .from("participants")
      .select("id")
      .eq("id", participantId)
      .eq("parent_id", user.id)
      .maybeSingle();
    if (!child) return fail(400, "Choose one of your children.");
    const { data: entered } = await supabase
      .from("entries")
      .select("id")
      .eq("participant_id", participantId)
      .eq("contest_slug", contestSlug)
      .maybeSingle();
    if (entered) return fail(409, "This child is already entered in this contest.");
  }

  const service = createServiceClient();
  let unused = await findUnusedPayment(service, user.id, contestSlug);
  if (!unused) {
    await recoverPaidOrders(service, user.id, contestSlug);
    unused = await findUnusedPayment(service, user.id, contestSlug);
  }
  if (unused) {
    return Response.json({ ok: true, alreadyPaid: true, orderId: unused.order_id });
  }

  try {
    const order = await createRazorpayOrder({
      amountPaise,
      receipt: `rs_${Date.now().toString(36)}_${user.id.slice(0, 8)}`,
      notes: { contest: contestSlug, parent: user.id },
    });
    const { error: saveError } = await service.from("payments").insert({
      order_id: order.id,
      user_id: user.id,
      contest_slug: contestSlug,
      amount_paise: order.amount,
      currency: order.currency,
    });
    if (saveError) {
      console.error("create-order: could not save payment row", saveError.code, saveError.message);
      if (saveError.code === "42P01" || saveError.code === "PGRST205") {
        return fail(500, "Run supabase/9-payments-and-city.sql in the Supabase SQL editor, then try again.");
      }
      if (saveError.code === "42501") {
        return fail(500, "Payment setup error: SUPABASE_SERVICE_ROLE_KEY is not the service role key. Please contact us.");
      }
      return fail(500, "We could not start the payment. Please try again in a moment.");
    }
    return Response.json({
      ok: true,
      alreadyPaid: false,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: razorpayKeyId(),
      contestTitle: contest.name,
      prefill: {
        name: typeof parent.full_name === "string" ? parent.full_name : "",
        email: parent.email,
        contact: typeof parent.mobile === "string" ? parent.mobile : "",
      },
    });
  } catch (error) {
    if (error instanceof RazorpayError) {
      return fail(error.status === 401 ? 401 : 500, "We could not start the payment. Please try again in a moment.");
    }
    return fail(500, "We could not start the payment. Please try again in a moment.");
  }
}
