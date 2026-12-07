// Server-only Razorpay helpers. Never import this file from a "use client" module:
// it reads RAZORPAY_KEY_SECRET.
import { createHmac, timingSafeEqual } from "node:crypto";

const apiBase = "https://api.razorpay.com/v1";

export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function isRazorpayConfigured() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function razorpayKeyId() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  if (!keyId) throw new RazorpayError("Razorpay is not configured.", 500);
  return keyId;
}

function keySecret() {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) throw new RazorpayError("Razorpay is not configured.", 500);
  return secret;
}

function authHeader() {
  return `Basic ${Buffer.from(`${razorpayKeyId()}:${keySecret()}`).toString("base64")}`;
}

async function razorpayFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: authHeader(),
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
  } catch {
    throw new RazorpayError("Could not reach Razorpay.", 502);
  }
  if (response.status === 401) {
    throw new RazorpayError("Razorpay rejected the API keys.", 401);
  }
  if (!response.ok) {
    throw new RazorpayError(`Razorpay request failed (${response.status}).`, 500);
  }
  return (await response.json()) as T;
}

/** Converts a rupee amount from the contests table into paise. */
export function rupeesToPaise(value: number | string) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100);
}

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
  status: "created" | "attempted" | "paid";
};

export async function createRazorpayOrder(input: {
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 100) {
    throw new RazorpayError("The amount must be at least 100 paise.", 400);
  }
  return razorpayFetch<RazorpayOrder>("/orders", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amountPaise,
      currency: "INR",
      receipt: input.receipt.slice(0, 40),
      notes: input.notes,
    }),
  });
}

type OrderPayments = {
  items: { id: string; status: string; order_id: string; amount: number }[];
};

/**
 * Looks up a captured payment for an order directly at Razorpay. Used to recover
 * when a parent paid but closed the page before the browser could report it.
 */
export async function findCapturedPayment(orderId: string) {
  const order = await razorpayFetch<RazorpayOrder>(`/orders/${encodeURIComponent(orderId)}`);
  if (order.status !== "paid") return null;
  const payments = await razorpayFetch<OrderPayments>(
    `/orders/${encodeURIComponent(orderId)}/payments`,
  );
  return payments.items.find((item) => item.status === "captured" && item.order_id === orderId) ?? null;
}

/** HMAC-SHA256(order_id + "|" + payment_id, key_secret), compared in constant time. */
export function isValidPaymentSignature(orderId: string, paymentId: string, signature: string) {
  const expected = createHmac("sha256", keySecret()).update(`${orderId}|${paymentId}`).digest("hex");
  const given = Buffer.from(signature, "utf8");
  const wanted = Buffer.from(expected, "utf8");
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
