import { markPaid } from "@/lib/payments";
import { isRazorpayConfigured, isValidPaymentSignature } from "@/lib/razorpay";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, isServiceRoleConfigured, paymentSetupMessage } from "@/lib/supabase/service";

function fail(status: number, message: string) {
  return Response.json({ ok: false, message }, { status });
}

function field(body: Record<string, unknown>, name: string) {
  const value = body[name];
  return typeof value === "string" && /^[A-Za-z0-9_]{6,120}$/.test(value) ? value : "";
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured() || !isRazorpayConfigured() || !isServiceRoleConfigured()) {
    return fail(503, paymentSetupMessage);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail(400, "The payment details are missing.");
  }
  const orderId = field(body, "razorpay_order_id");
  const paymentId = field(body, "razorpay_payment_id");
  const signature = field(body, "razorpay_signature");
  if (!orderId || !paymentId || !signature) return fail(400, "The payment details are missing.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Log in with the parent account to confirm the payment.");

  if (!isValidPaymentSignature(orderId, paymentId, signature)) {
    return fail(400, "We could not confirm this payment. If money was taken, contact us with the payment ID.");
  }

  const service = createServiceClient();
  const { data: payment } = await service
    .from("payments")
    .select("id, status, payment_id")
    .eq("order_id", orderId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!payment) return fail(404, "This payment does not belong to your account.");

  if (payment.status === "paid") {
    return payment.payment_id === paymentId
      ? Response.json({ ok: true, orderId })
      : fail(400, "This order was already paid with a different payment.");
  }

  const { error } = await markPaid(service, orderId, paymentId);
  if (error) return fail(500, "Your payment went through, but we could not save it yet. Please try again.");
  return Response.json({ ok: true, orderId });
}
