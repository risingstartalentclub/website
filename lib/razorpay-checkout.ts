// Browser-side Razorpay Standard Checkout. Talks to /api/create-order and
// /api/verify-payment; it never sees the key secret.

type CheckoutResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type CheckoutOptions = {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  prefill: { name?: string; email?: string; contact?: string };
  theme: { color: string };
  handler: (response: CheckoutResponse) => void;
  modal: { ondismiss: () => void; confirm_close?: boolean };
};

type CheckoutInstance = {
  open: () => void;
  on: (event: "payment.failed", callback: (response: { error?: { description?: string } }) => void) => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => CheckoutInstance;
  }
}

export type PayResult =
  | { status: "paid"; orderId: string }
  | { status: "cancelled" }
  | { status: "error"; message: string };

const scriptSrc = "https://checkout.razorpay.com/v1/checkout.js";
let scriptPromise: Promise<void> | null = null;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = scriptSrc;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        script.remove();
        reject(new Error("checkout"));
      };
      document.body.appendChild(script);
    });
  }
  return scriptPromise;
}

async function postJson(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok && data.ok === true, data };
}

function messageOf(data: Record<string, unknown>, fallback: string) {
  return typeof data.message === "string" && data.message ? data.message : fallback;
}

/**
 * Collects the entry fee for one child. Resolves "paid" with the order id the
 * entry form must submit, "cancelled" if the parent closes the checkout, or an error.
 */
export async function payEntryFee(input: {
  contestSlug: string;
  participantId?: string;
  description: string;
}): Promise<PayResult> {
  let order: Record<string, unknown>;
  try {
    const created = await postJson("/api/create-order", {
      contestSlug: input.contestSlug,
      participantId: input.participantId || undefined,
    });
    if (!created.ok) {
      return { status: "error", message: messageOf(created.data, "We could not start the payment.") };
    }
    order = created.data;
  } catch {
    return { status: "error", message: "Check your internet connection and try again." };
  }

  if (order.alreadyPaid === true && typeof order.orderId === "string") {
    return { status: "paid", orderId: order.orderId };
  }

  try {
    await loadCheckout();
  } catch {
    return { status: "error", message: "The payment window could not load. Check your connection and try again." };
  }
  const Razorpay = window.Razorpay;
  if (!Razorpay) return { status: "error", message: "The payment window could not load. Please try again." };

  const prefill = (order.prefill ?? {}) as CheckoutOptions["prefill"];

  return new Promise<PayResult>((resolve) => {
    let settled = false;
    let lastFailure = "";
    const finish = (result: PayResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const checkout = new Razorpay({
      key: String(order.keyId),
      amount: Number(order.amount),
      currency: String(order.currency),
      order_id: String(order.orderId),
      name: "Rising Star Talent Club",
      description: input.description.slice(0, 250),
      prefill,
      theme: { color: "#8E1B1B" },
      handler: async (response) => {
        try {
          const verified = await postJson("/api/verify-payment", response);
          if (verified.ok) {
            finish({ status: "paid", orderId: response.razorpay_order_id });
          } else {
            finish({
              status: "error",
              message: messageOf(
                verified.data,
                `We could not confirm the payment. Keep this payment ID: ${response.razorpay_payment_id}`,
              ),
            });
          }
        } catch {
          finish({
            status: "error",
            message: `Payment received but we could not confirm it. Tap the button again to finish. Payment ID: ${response.razorpay_payment_id}`,
          });
        }
      },
      modal: {
        confirm_close: true,
        ondismiss: () =>
          finish(lastFailure ? { status: "error", message: lastFailure } : { status: "cancelled" }),
      },
    });
    checkout.on("payment.failed", (response) => {
      lastFailure = response.error?.description
        ? `Payment failed: ${response.error.description}`
        : "Payment failed. No money was taken. Please try again.";
    });
    checkout.open();
  });
}
