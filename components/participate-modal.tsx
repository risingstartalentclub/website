"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { saveChild, submitEntry, type EntryState } from "@/app/actions/entries";
import { Icon } from "@/components/icon";
import { payEntryFee } from "@/lib/razorpay-checkout";
import { ageError, cityError, genderError, instagramError } from "@/lib/validation";

export type ModalContest = {
  slug: string;
  title: string;
  categoryLabel: string;
  reward: string;
  fee: string;
  /** Entry fee in rupees. 0 means free. */
  feeAmount: number;
  deadline: string;
  participationMessage?: string;
};

export type SavedChild = {
  id: string;
  fullName: string;
  age: number;
  gender: "boy" | "girl";
  instagramUrl: string;
  city?: string;
};

const initialState: EntryState = null;

function rupees(amount: number) {
  return `₹${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

function EntryRound({
  contest,
  savedChildren,
  startNew,
  onAnother,
}: {
  contest: ModalContest;
  savedChildren: SavedChild[];
  startNew: boolean;
  onAnother: () => void;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(submitEntry, initialState);
  const [mode, setMode] = useState<"saved" | "new">(startNew || savedChildren.length === 0 ? "new" : "saved");
  const [gender, setGender] = useState<"" | "boy" | "girl">("");
  const [pickedChild, setPickedChild] = useState(savedChildren[0]?.id ?? "");
  const [paying, setPaying] = useState(false);
  const [payMessage, setPayMessage] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const orderRef = useRef<HTMLInputElement>(null);
  /** Id of a new child already saved before payment (paid contests). */
  const savedChildRef = useRef<HTMLInputElement>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    age?: string;
    gender?: string;
    instagram?: string;
    city?: string;
  }>({});
  const paid = contest.feeAmount > 0;

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [router, state?.ok]);

  useEffect(() => {
    if (state?.needsPayment && orderRef.current) orderRef.current.value = "";
  }, [state]);

  async function collectFee() {
    setPaying(true);
    setPayMessage("");

    // Save a new child before taking the fee, so a problem with the details
    // shows up before the parent pays.
    let participantId = mode === "saved" ? pickedChild : savedChildRef.current?.value || "";
    if (mode === "new" && !participantId && formRef.current) {
      const details = new FormData(formRef.current);
      let saved: Awaited<ReturnType<typeof saveChild>> | null = null;
      try {
        saved = await saveChild(details);
      } catch {
        saved = null;
      }
      if (!saved || !saved.ok) {
        setPaying(false);
        setPayMessage(saved && !saved.ok ? saved.message : "The child could not be saved. Check your connection and try again.");
        return;
      }
      participantId = saved.participantId;
      if (savedChildRef.current) savedChildRef.current.value = participantId;
    }

    const result = await payEntryFee({
      contestSlug: contest.slug,
      participantId: participantId || undefined,
      description: `${contest.title} entry fee`,
    });
    setPaying(false);
    if (result.status === "paid") {
      if (orderRef.current) orderRef.current.value = result.orderId;
      formRef.current?.requestSubmit();
    } else if (result.status === "cancelled") {
      setPayMessage("Payment cancelled. Your child is not entered yet.");
    } else {
      setPayMessage(result.message);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (mode === "new") {
      const data = new FormData(event.currentTarget);
      const fullName = String(data.get("fullName") ?? "").trim();
      const next = {
        fullName: fullName.length < 2 || fullName.length > 120 ? "Enter the full name for the certificate." : undefined,
        age: ageError(String(data.get("age") ?? "")) ?? undefined,
        gender: genderError(String(data.get("gender") ?? "")) ?? undefined,
        instagram: instagramError(String(data.get("instagramUrl") ?? "")) ?? undefined,
        city: cityError(String(data.get("city") ?? "")) ?? undefined,
      };
      setFieldErrors(next);
      if (next.fullName || next.age || next.gender || next.instagram || next.city) {
        event.preventDefault();
        return;
      }
    } else {
      setFieldErrors({});
    }
    if (paid && !orderRef.current?.value) {
      event.preventDefault();
      void collectFee();
    }
  }

  if (state?.ok) {
    const instruction = state.instruction || contest.participationMessage || "";
    return (
      <div className="flex flex-col gap-4">
        <div className="rs-note">
          <p className="text-lg font-bold text-[color:var(--rs-ink)]">Thank you</p>
          <p className="rs-success mt-1">{state.message}</p>
          {instruction ? <p className="mt-3 whitespace-pre-wrap">{instruction}</p> : null}
        </div>
        <button type="button" className="rs-btn rs-btn-ghost" onClick={onAnother}>
          Add another child
        </button>
      </div>
    );
  }

  const busy = pending || paying;
  const label = paying
    ? "Opening payment..."
    : pending
      ? "Saving entry..."
      : paid
        ? `Pay ${rupees(contest.feeAmount)} & Confirm Entry`
        : "Confirm Free Participation";

  return (
    <form ref={formRef} className="flex flex-col gap-5" action={formAction} noValidate onSubmit={onSubmit}>
      <input type="hidden" name="contestSlug" value={contest.slug} />
      <input ref={orderRef} type="hidden" name="paymentOrderId" defaultValue="" />
      {mode === "new" ? <input ref={savedChildRef} type="hidden" name="participantId" defaultValue="" /> : null}
      {mode === "saved" ? (
        <div>
          <h4 className="rs-step-title">
            <span className="rs-num">1</span>Choose a child
          </h4>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Choose a child</legend>
            {savedChildren.map((child) => {
              const selected = pickedChild === child.id;
              return (
                <label key={child.id} className="rs-choice !justify-between" data-selected={selected}>
                  <input
                    type="radio"
                    name="participantId"
                    value={child.id}
                    checked={selected}
                    onChange={() => setPickedChild(child.id)}
                    className="sr-only"
                  />
                  <span>{child.fullName}</span>
                  <span className="text-sm font-medium opacity-80">
                    Age {child.age} · {child.gender === "boy" ? "Boy" : "Girl"}
                  </span>
                </label>
              );
            })}
          </fieldset>
          <button type="button" className="rs-btn rs-btn-ghost mt-3" onClick={() => setMode("new")}>
            Add a new child
          </button>
        </div>
      ) : (
        <div>
          <h4 className="rs-step-title">
            <span className="rs-num">1</span>Child details
          </h4>
          <p className="rs-hint !mt-0">This name is printed on the certificate.</p>
          {savedChildren.length > 0 ? (
            <button type="button" className="rs-btn rs-btn-ghost mt-3" onClick={() => setMode("saved")}>
              Choose a saved child
            </button>
          ) : null}
          <label className="rs-label" htmlFor={`${contest.slug}-name`}>
            Full name for certificate
          </label>
          <input
            id={`${contest.slug}-name`}
            name="fullName"
            required
            type="text"
            minLength={2}
            maxLength={120}
            placeholder="Name as it should appear"
            aria-invalid={fieldErrors.fullName ? true : undefined}
            className="rs-input"
          />
          {fieldErrors.fullName ? <p className="rs-error">{fieldErrors.fullName}</p> : null}
          <div className="rs-row">
            <div>
              <label className="rs-label" htmlFor={`${contest.slug}-age`}>
                Age
              </label>
              <input
                id={`${contest.slug}-age`}
                name="age"
                required
                type="number"
                min={0}
                max={21}
                inputMode="numeric"
                placeholder="0 to 21"
                aria-invalid={fieldErrors.age ? true : undefined}
                className="rs-input"
              />
              {fieldErrors.age ? <p className="rs-error">{fieldErrors.age}</p> : null}
            </div>
            <div>
              <label className="rs-label" htmlFor={`${contest.slug}-city`}>
                City
              </label>
              <input
                id={`${contest.slug}-city`}
                name="city"
                type="text"
                maxLength={60}
                placeholder="Bangalore"
                autoComplete="address-level2"
                aria-invalid={fieldErrors.city ? true : undefined}
                className="rs-input"
              />
              {fieldErrors.city ? <p className="rs-error">{fieldErrors.city}</p> : null}
            </div>
          </div>
          <fieldset>
            <legend className="rs-label">Boy or girl</legend>
            <div className="rs-row">
              {(["boy", "girl"] as const).map((value) => (
                <label key={value} className="rs-choice" data-selected={gender === value}>
                  <input
                    type="radio"
                    name="gender"
                    value={value}
                    checked={gender === value}
                    onChange={() => {
                      setGender(value);
                      setFieldErrors((current) => ({ ...current, gender: undefined }));
                    }}
                    className="sr-only"
                  />
                  {value === "boy" ? "Boy" : "Girl"}
                </label>
              ))}
            </div>
            {fieldErrors.gender ? <p className="rs-error">{fieldErrors.gender}</p> : null}
          </fieldset>
          <label className="rs-label" htmlFor={`${contest.slug}-instagram`}>
            Instagram profile URL <span className="font-normal opacity-70">(optional)</span>
          </label>
          <input
            id={`${contest.slug}-instagram`}
            name="instagramUrl"
            type="url"
            placeholder="https://instagram.com/name"
            maxLength={300}
            aria-invalid={fieldErrors.instagram ? true : undefined}
            className="rs-input"
          />
          {fieldErrors.instagram ? <p className="rs-error">{fieldErrors.instagram}</p> : null}
        </div>
      )}

      <div>
        <h4 className="rs-step-title">
          <span className="rs-num">2</span>
          {paid ? "Pay & confirm" : "Confirm"}
        </h4>
        {paid ? (
          <p className="rs-hint !mt-0 mb-3">
            Entry fee {rupees(contest.feeAmount)} per child, paid securely with Razorpay (UPI, cards, net banking).
          </p>
        ) : null}
        <button className="rs-btn" type="submit" disabled={busy}>
          {label}
        </button>
        {payMessage ? (
          <p className="rs-error" role="status">
            {payMessage}
          </p>
        ) : null}
        {state?.message ? (
          <p className="rs-error" role="status">
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function ParticipateModal({
  contest,
  children = [],
  onClose,
}: {
  contest: ModalContest | null;
  children?: SavedChild[];
  onClose: () => void;
}) {
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!contest) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [contest, onClose]);

  if (!contest) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-[#1b2a5c]/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${contest.slug}-title`}
    >
      <div className="rs-panel relative max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto !rounded-b-none shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:!rounded-b-[20px]">
        <button
          aria-label="Close"
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-[color:var(--rs-tint)] text-[color:var(--rs-ink)] transition-colors hover:bg-[#fbebcb]"
          type="button"
          onClick={onClose}
        >
          <Icon name="close" className="text-[20px]" />
        </button>

        <div className="flex flex-wrap items-center gap-2 pr-10">
          <span className="rounded-full bg-[color:var(--rs-tint)] px-3 py-1 text-xs font-bold text-[color:var(--rs-gold)]">
            {contest.categoryLabel}
          </span>
          <span className="rounded-full bg-[color:var(--rs-maroon)] px-3 py-1 text-xs font-bold text-white">
            {contest.fee}
          </span>
        </div>
        <h3 id={`${contest.slug}-title`} className="-mt-2 pr-8 text-2xl leading-tight font-extrabold text-[color:var(--rs-ink)]">
          {contest.title}
        </h3>
        <div className="rs-note flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <span>Prize</span>
            <b className="text-right">{contest.reward}</b>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span>Last date</span>
            <b className="text-right">{contest.deadline}</b>
          </div>
        </div>

        <EntryRound
          key={round}
          contest={contest}
          savedChildren={children}
          startNew={round > 0}
          onAnother={() => setRound((value) => value + 1)}
        />
        <p className="text-center text-xs text-[color:var(--rs-soft)]">
          By participating you agree to Rising Star Fair Play Guidelines.
        </p>
      </div>
    </div>
  );
}
