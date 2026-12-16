// Server-only payment bookkeeping shared by /api/create-order, /api/verify-payment
// and the submitEntry action. Never import this file from a "use client" module.
import type { SupabaseClient } from "@supabase/supabase-js";
import { findCapturedPayment } from "@/lib/razorpay";

export type PaymentRow = {
  id: string;
  order_id: string;
  user_id: string;
  contest_slug: string;
  amount_paise: number;
  status: "created" | "paid";
};

const paymentColumns = "id, order_id, user_id, contest_slug, amount_paise, status";

/**
 * A paid payment for this parent and contest that no entry has used yet.
 * It lets a parent finish registering after paying, even if the page closed.
 */
export async function findUnusedPayment(
  service: SupabaseClient,
  userId: string,
  contestSlug: string,
): Promise<PaymentRow | null> {
  const { data: paid, error } = await service
    .from("payments")
    .select(paymentColumns)
    .eq("user_id", userId)
    .eq("contest_slug", contestSlug)
    .eq("status", "paid")
    .order("paid_at", { ascending: true });
  if (error || !paid || paid.length === 0) return null;

  const ids = paid.map((row) => row.id as string);
  const { data: used } = await service.from("entries").select("payment_id").in("payment_id", ids);
  const usedIds = new Set((used ?? []).map((row) => row.payment_id as string));
  return (paid.find((row) => !usedIds.has(row.id as string)) as PaymentRow | undefined) ?? null;
}

/**
 * Checks this parent's unpaid orders from the last 7 days at Razorpay and marks
 * any that were actually paid. Covers a tab that closed between payment and
 * verification (common when a phone switches to a UPI app), so a parent who
 * comes back days later reuses that payment instead of paying twice.
 */
export async function recoverPaidOrders(
  service: SupabaseClient,
  userId: string,
  contestSlug: string,
) {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: pending } = await service
    .from("payments")
    .select("id, order_id")
    .eq("user_id", userId)
    .eq("contest_slug", contestSlug)
    .eq("status", "created")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);

  for (const row of pending ?? []) {
    try {
      const captured = await findCapturedPayment(row.order_id as string);
      if (captured) {
        await markPaid(service, row.order_id as string, captured.id);
      }
    } catch {
      // Razorpay lookups are best effort here; a new order is created instead.
    }
  }
}

export async function markPaid(service: SupabaseClient, orderId: string, paymentId: string) {
  return service
    .from("payments")
    .update({ status: "paid", payment_id: paymentId, paid_at: new Date().toISOString() })
    .eq("order_id", orderId)
    .eq("status", "created");
}

/** The paid, unused payment a parent is submitting an entry with. */
export async function paymentForEntry(
  service: SupabaseClient,
  input: { orderId: string; userId: string; contestSlug: string },
): Promise<PaymentRow | null> {
  const { data, error } = await service
    .from("payments")
    .select(paymentColumns)
    .eq("order_id", input.orderId)
    .eq("user_id", input.userId)
    .eq("contest_slug", input.contestSlug)
    .eq("status", "paid")
    .maybeSingle();
  if (error || !data) return null;
  const { data: used } = await service
    .from("entries")
    .select("id")
    .eq("payment_id", data.id)
    .maybeSingle();
  return used ? null : (data as PaymentRow);
}
