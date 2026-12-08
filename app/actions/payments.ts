"use server";

import { revalidatePath } from "next/cache";
import { markPaid } from "@/lib/payments";
import { findCapturedPayment, isRazorpayConfigured } from "@/lib/razorpay";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service";

export type PaymentCheckState = { ok: boolean; message: string } | null;

/**
 * Asks Razorpay about unfinished orders from the last 7 days and marks the ones
 * that were actually paid (for example when a parent closed the tab after paying).
 */
export async function checkPendingPayments(): Promise<PaymentCheckState> {
  if (!isSupabaseConfigured() || !isRazorpayConfigured() || !isServiceRoleConfigured()) {
    return { ok: false, message: "Razorpay or the Supabase service role key is not set up." };
  }
  const supabase = await createClient("admin");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Log in with an admin account." };
  const { data: adminRow } = await supabase.from("admins").select("id").eq("id", user.id).maybeSingle();
  if (!adminRow) return { ok: false, message: "Only an admin can check payments." };

  const service = createServiceClient();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: pending, error } = await service
    .from("payments")
    .select("order_id")
    .eq("status", "created")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(25);
  if (error) return { ok: false, message: "Could not read payments. Please try again." };

  let found = 0;
  let failed = 0;
  for (const row of pending ?? []) {
    try {
      const captured = await findCapturedPayment(row.order_id as string);
      if (captured) {
        await markPaid(service, row.order_id as string, captured.id);
        found += 1;
      }
    } catch {
      failed += 1;
    }
  }

  revalidatePath("/admin");
  const checked = pending?.length ?? 0;
  if (checked === 0) return { ok: true, message: "No unfinished orders in the last 7 days." };
  return {
    ok: failed === 0,
    message:
      `Checked ${checked} unfinished order${checked === 1 ? "" : "s"}: ${found} paid at Razorpay` +
      (found ? " and now marked paid." : ".") +
      (failed ? ` ${failed} could not be checked — try again later.` : ""),
  };
}
