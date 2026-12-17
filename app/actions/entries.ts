"use server";

import { revalidatePath } from "next/cache";
import { impersonatedName, impersonationBlockedMessage } from "@/lib/impersonation";
import { limitEntry } from "@/lib/public-limits";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured, supabaseSetupMessage } from "@/lib/supabase/env";
import { paymentForEntry } from "@/lib/payments";
import { rupeesToPaise } from "@/lib/razorpay";
import { createServiceClient, isServiceRoleConfigured, paymentSetupMessage } from "@/lib/supabase/service";
import { ageError, cityError, genderError, instagramError } from "@/lib/validation";

export type EntryState = {
  ok: boolean;
  message: string;
  instruction?: string;
  participantId?: string;
  /** Unique code from supabase/13-contest-participant-codes.sql, e.g. RSTC-04-01. */
  participantCode?: string;
  /** Set when a paid contest needs a payment before this entry can be saved. */
  needsPayment?: boolean;
} | null;

const schemaMessage =
  "Run supabase/4-participants.sql in the Supabase SQL editor, then try again.";

const participantIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the entry's participant code. Empty before supabase/11-participant-code.sql is run. */
async function codeFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  participantId: string,
  contestSlug: string,
) {
  const { data, error } = await supabase
    .from("entries")
    .select("participant_code")
    .eq("participant_id", participantId)
    .eq("contest_slug", contestSlug)
    .maybeSingle();
  if (error || !data || typeof data.participant_code !== "string") return "";
  return data.participant_code;
}

function needsSchema(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "42703" ||
    error.code === "42883" ||
    error.message?.includes("participants") === true
  );
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Validates the new-child fields and saves the child, or returns the parent's
 * existing child with the same name and age (so a retry never adds a duplicate).
 */
async function createChild(
  supabase: ServerClient,
  userId: string,
  formData: FormData,
  city: string,
): Promise<{ id: string; fullName: string } | { message: string }> {
  const fullName = String(formData.get("fullName") ?? "").trim().replace(/\s+/g, " ");
  const age = String(formData.get("age") ?? "");
  const gender = String(formData.get("gender") ?? "");
  const instagramUrl = String(formData.get("instagramUrl") ?? "").trim();

  if (fullName.length < 2 || fullName.length > 120) return { message: "Enter the full name for the certificate." };
  const invalidAge = ageError(age);
  if (invalidAge) return { message: invalidAge };
  const invalidGender = genderError(gender);
  if (invalidGender) return { message: invalidGender };
  const invalidInstagram = instagramError(instagramUrl);
  if (invalidInstagram) return { message: invalidInstagram };

  const { data: existing } = await supabase
    .from("participants")
    .select("id, full_name")
    .eq("parent_id", userId)
    .ilike("full_name", fullName.replace(/[\\%_]/g, (match) => `\\${match}`))
    .eq("age", Number(age))
    .limit(1)
    .maybeSingle();
  if (existing && typeof existing.full_name === "string") return { id: existing.id, fullName: existing.full_name };

  const { data: created, error: createError } = await supabase
    .from("participants")
    .insert({
      parent_id: userId,
      full_name: fullName,
      age: Number(age),
      gender,
      instagram_url: instagramUrl || null,
      ...(city ? { city } : {}),
    })
    .select("id, full_name")
    .single();
  if (needsSchema(createError)) return { message: schemaMessage };
  if (createError || !created) {
    console.error("Could not save child", createError?.code, createError?.message);
    return { message: "We could not save this child. Please try again in a moment." };
  }
  return { id: created.id, fullName: created.full_name };
}

export type SaveChildState = { ok: true; participantId: string; fullName: string } | { ok: false; message: string };

/**
 * Saves a new child before any payment, so a problem with the details shows up
 * before the parent pays. The entry itself is still made by submitEntry.
 */
export async function saveChild(formData: FormData): Promise<SaveChildState> {
  if (await impersonatedName()) return { ok: false, message: impersonationBlockedMessage };
  if (!isSupabaseConfigured()) return { ok: false, message: supabaseSetupMessage };
  const city = String(formData.get("city") ?? "").trim().replace(/\s+/g, " ");
  const invalidCity = cityError(city);
  if (invalidCity) return { ok: false, message: invalidCity };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, message: "Log in with the parent account before entering a contest." };
  const limited = await limitEntry(user.email);
  if (!limited.allowed) return { ok: false, message: limited.message };

  const created = await createChild(supabase, user.id, formData, city);
  if ("message" in created) return { ok: false, message: created.message };
  revalidatePath("/parent-panel");
  return { ok: true, participantId: created.id, fullName: created.fullName };
}

export async function submitEntry(
  _previous: EntryState,
  formData: FormData,
): Promise<EntryState> {
  if (await impersonatedName()) return { ok: false, message: impersonationBlockedMessage };
  const contestSlug = String(formData.get("contestSlug") ?? "").trim();
  const existingId = String(formData.get("participantId") ?? "").trim();
  const paymentOrderId = String(formData.get("paymentOrderId") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim().replace(/\s+/g, " ");

  if (!isSupabaseConfigured()) {
    return { ok: false, message: supabaseSetupMessage };
  }
  if (contestSlug.length < 2 || contestSlug.length > 80) {
    return { ok: false, message: "Choose a contest before submitting." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, message: "Log in with the parent account before entering a contest." };
  }

  const { data: parent, error: parentError } = await supabase
    .from("parents")
    .select("email")
    .eq("id", user.id)
    .maybeSingle();
  if (parentError || !parent || typeof parent.email !== "string") {
    return { ok: false, message: "Log in with the parent account before entering a contest." };
  }

  const limited = await limitEntry(parent.email);
  if (!limited.allowed) return { ok: false, message: limited.message };

  let { data: contest, error: contestError } = await supabase
    .from("contests")
    .select("name, registration_status, entry_fee, participation_message")
    .eq("slug", contestSlug)
    .maybeSingle();
  if (contestError?.code === "42703") {
    const retry = await supabase
      .from("contests")
      .select("name, registration_status, entry_fee")
      .eq("slug", contestSlug)
      .maybeSingle();
    contest = retry.data ? { ...retry.data, participation_message: null } : null;
    contestError = retry.error;
  }
  if (contestError) {
    return { ok: false, message: "We could not open this contest. Please try again in a moment." };
  }
  if (!contest || contest.registration_status === "closed" || typeof contest.name !== "string") {
    return { ok: false, message: "Choose an open contest before submitting." };
  }

  const invalidCity = cityError(city);
  if (invalidCity) return { ok: false, message: invalidCity };

  // Paid contests: the server checks for a verified, unused Razorpay payment
  // before it saves anything. The database refuses paid entries from browsers.
  const paid = rupeesToPaise(contest.entry_fee) > 0;
  let paymentRowId: string | null = null;
  if (paid) {
    if (!isServiceRoleConfigured()) return { ok: false, message: paymentSetupMessage };
    if (!/^order_[A-Za-z0-9]{6,40}$/.test(paymentOrderId)) {
      return { ok: false, needsPayment: true, message: "Pay the entry fee to finish this registration." };
    }
    const payment = await paymentForEntry(createServiceClient(), {
      orderId: paymentOrderId,
      userId: user.id,
      contestSlug,
    });
    if (!payment) {
      return { ok: false, needsPayment: true, message: "We could not find a paid, unused fee for this contest. Please pay again." };
    }
    paymentRowId = payment.id;
  }

  let participantId = "";
  let participantName = "";

  if (existingId) {
    if (!participantIdPattern.test(existingId)) {
      return { ok: false, message: "Choose a child before submitting." };
    }
    const { data: child, error: childError } = await supabase
      .from("participants")
      .select("id, full_name, city")
      .eq("id", existingId)
      .eq("parent_id", user.id)
      .maybeSingle();
    if (needsSchema(childError)) return { ok: false, message: schemaMessage };
    if (childError || !child || typeof child.full_name !== "string") {
      return { ok: false, message: "Choose one of your children before submitting." };
    }
    participantId = child.id;
    participantName = child.full_name;
    if (city && city !== child.city && isServiceRoleConfigured()) {
      // Ownership was checked above with the parent's own session.
      await createServiceClient().from("participants").update({ city }).eq("id", child.id).eq("parent_id", user.id);
    }
  } else {
    const created = await createChild(supabase, user.id, formData, city);
    if ("message" in created) return { ok: false, message: created.message };
    participantId = created.id;
    participantName = created.fullName;
  }

  const entryRow = {
    participant_name: participantName,
    email: parent.email,
    contest_slug: contestSlug,
    contest_title: contest.name,
    user_id: user.id,
    participant_id: participantId,
  };
  const { error } = paymentRowId
    ? await createServiceClient().from("entries").insert({ ...entryRow, payment_id: paymentRowId })
    : await supabase.from("entries").insert(entryRow);

  if (error) {
    if (needsSchema(error)) return { ok: false, message: schemaMessage };
    if (error.code === "23505") {
      if (error.message?.includes("payment")) {
        return { ok: false, needsPayment: true, message: "That payment was already used. Please pay for this child." };
      }
      return {
        ok: false,
        participantId,
        participantCode: await codeFor(supabase, participantId, contestSlug),
        message: "This child is already entered in this contest.",
      };
    }
    if (error.code === "42501") {
      return { ok: false, message: "Choose an open contest before submitting." };
    }
    return { ok: false, message: "We could not save this entry. Please try again in a moment." };
  }

  revalidatePath("/parent-panel");
  const participantCode = await codeFor(supabase, participantId, contestSlug);
  const instruction =
    contest && "participation_message" in contest && typeof contest.participation_message === "string"
      ? contest.participation_message
      : "";
  return {
    ok: true,
    message: participantCode
      ? `${participantName} is entered. Participant code: ${participantCode}. You can add another child to this contest.`
      : `${participantName} is entered. You can add another child to this contest.`,
    instruction,
    participantId,
    participantCode,
  };
}
