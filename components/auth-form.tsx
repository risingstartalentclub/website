"use client";

import Link from "next/link";
import { useActionState, useId, useState, type FormEvent } from "react";
import { signIn, signInAdmin, signUp, type AuthState } from "@/app/actions/auth";
import { Icon } from "@/components/icon";
import { emailError, mobileError, passwordError } from "@/lib/validation";

// Both variants now use the shared Rising Star form input (see app/globals.css).
export const fieldClass = "rs-input";

export const playfulFieldClass = "rs-input";

export function PasswordEye({ hidden }: { hidden: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {hidden ? (
        <>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
          <path d="M9.9 5.1A10.8 10.8 0 0 1 12 5c5 0 9.3 3.1 11 7a11.8 11.8 0 0 1-4.2 5.1" />
          <path d="M6.7 6.7A11.6 11.6 0 0 0 2 12c1.7 3.9 6 7 10 7 1.6 0 3.1-.4 4.5-1" />
        </>
      )}
    </svg>
  );
}

export function AuthForm({
  mode,
  nextPath,
  onSwitch,
  titleId,
  allowSignup = true,
  adminGate = false,
  heading,
  headingClassName = "pr-8",
  submitLabel,
  note,
  playful = false,
}: {
  mode: "login" | "signup";
  nextPath?: string;
  onSwitch?: () => void;
  titleId?: string;
  allowSignup?: boolean;
  adminGate?: boolean;
  heading?: string;
  headingClassName?: string;
  submitLabel?: string;
  note?: string;
  playful?: boolean;
}) {
  const action = mode === "signup" ? signUp : adminGate ? signInAdmin : signIn;
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    action,
    null,
  );
  const isSignup = mode === "signup";
  const inputClass = playful ? playfulFieldClass : fieldClass;
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  const [mobile, setMobile] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    guardianName?: string;
    mobile?: string;
    email?: string;
    password?: string;
  }>({});

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const next: typeof fieldErrors = {};
    if (isSignup) {
      const guardianName = String(data.get("guardianName") ?? "").trim();
      if (guardianName.length < 2 || guardianName.length > 120) {
        next.guardianName = "Enter the parent or guardian name.";
      }
      const invalidMobile = mobileError(String(data.get("mobile") ?? ""));
      if (invalidMobile) next.mobile = invalidMobile;
    }
    const invalidEmail = emailError(String(data.get("email") ?? ""));
    if (invalidEmail) next.email = invalidEmail;
    const invalidPassword = passwordError(
      String(data.get("password") ?? ""),
      isSignup ? "signup" : "login",
    );
    if (invalidPassword) next.password = invalidPassword;
    setFieldErrors(next);
    if (next.guardianName || next.mobile || next.email || next.password) {
      event.preventDefault();
    }
  }

  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate onSubmit={onSubmit}>
      <h2 id={titleId} className={`font-headline-md text-headline-md text-[color:var(--rs-ink)] ${headingClassName}`}>
        {heading ?? (isSignup ? "Register" : "Log In")}
      </h2>
      {note ? <p className="-mt-1 font-body-md text-body-md text-[color:var(--rs-soft)]">{note}</p> : null}
      {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}
      {isSignup ? (
        <>
          <label className="block">
            <span className="rs-label">Parent or guardian name</span>
            <input
              name="guardianName"
              required
              type="text"
              autoComplete="name"
              className={inputClass}
              placeholder="e.g. Priya Iyer"
              minLength={2}
              maxLength={120}
              aria-invalid={fieldErrors.guardianName ? true : undefined}
            />
            {fieldErrors.guardianName ? (
              <span className="rs-error block">{fieldErrors.guardianName}</span>
            ) : null}
          </label>
          <label className="block">
            <span className="rs-label">Mobile number</span>
            <input
              name="mobile"
              required
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              className={inputClass}
              placeholder="98765 43210"
              maxLength={10}
              pattern="[6-9][0-9]{9}"
              value={mobile}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").slice(0, 10);
                setMobile(digits);
                setFieldErrors((current) => ({
                  ...current,
                  mobile:
                    digits && !/^[6-9]/.test(digits)
                      ? "Enter a 10-digit mobile number starting with 6, 7, 8, or 9."
                      : undefined,
                }));
              }}
              aria-invalid={fieldErrors.mobile ? true : undefined}
            />
            {fieldErrors.mobile ? (
              <span className="rs-error block">{fieldErrors.mobile}</span>
            ) : null}
          </label>
        </>
      ) : null}
      <label className="block">
        <span className="rs-label">Email address</span>
        <input
          name="email"
          required
          type="email"
          autoComplete="email"
          className={inputClass}
          placeholder="maya@example.com"
          maxLength={160}
          aria-invalid={fieldErrors.email ? true : undefined}
        />
        {fieldErrors.email ? (
          <span className="rs-error block">{fieldErrors.email}</span>
        ) : null}
      </label>
      <div>
        <span className="flex items-center justify-between gap-3">
          <label htmlFor={passwordId} className="rs-label">
            Password
          </label>
          {isSignup || adminGate ? null : (
            <Link
              href="/forgot-password"
              className="text-sm font-semibold text-[color:var(--rs-gold)] underline-offset-4 hover:underline"
            >
              Forgot password?
            </Link>
          )}
        </span>
        <span className="relative block">
          <input
            id={passwordId}
            name="password"
            required
            type={showPassword ? "text" : "password"}
            autoComplete={isSignup ? "new-password" : "current-password"}
            minLength={isSignup ? 8 : undefined}
            maxLength={72}
            className={`${inputClass} pr-11`}
            placeholder={isSignup ? "At least 8 characters" : "Your password"}
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={isSignup ? "password-rules" : undefined}
          />
          <button
            type="button"
            className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[color:var(--rs-soft)]"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            <PasswordEye hidden={!showPassword} />
          </button>
        </span>
        {isSignup ? (
          <span id="password-rules" className="rs-hint block">
            At least 8 characters, with one letter and one number.
          </span>
        ) : null}
        {fieldErrors.password ? (
          <span className="rs-error block">{fieldErrors.password}</span>
        ) : null}
      </div>
      {state?.error ? <p className="rs-error">{state.error}</p> : null}
      {state?.message ? (
        <p className="rs-note">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rs-btn mt-2"
      >
        {pending ? "Please wait..." : submitLabel ?? (isSignup ? "Create Free Account" : "Log In")}
      </button>
      {allowSignup ? (
        isSignup ? (
          <p className="text-center text-sm text-[color:var(--rs-soft)]">
            Already have an account?{" "}
            {onSwitch ? (
              <button type="button" onClick={onSwitch} className="font-semibold text-[color:var(--rs-gold)] underline-offset-4 hover:underline">
                Log In
              </button>
            ) : (
              <Link
                href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"}
                className="font-semibold text-[color:var(--rs-gold)] underline-offset-4 hover:underline"
              >
                Log In
              </Link>
            )}
          </p>
        ) : (
          <p className="rs-note text-center text-base">
            <Icon name="stars" filled className="mr-1 inline-block align-[-3px] text-[20px] text-[color:var(--rs-gold)]" />
            New parent?{" "}
            {onSwitch ? (
              <button type="button" onClick={onSwitch} className="font-bold text-[color:var(--rs-ink)] underline decoration-[color:var(--rs-gold)] decoration-2 underline-offset-4">
                Register here
              </button>
            ) : (
              <Link
                href={nextPath ? `/signup?next=${encodeURIComponent(nextPath)}` : "/signup"}
                className="font-bold text-[color:var(--rs-ink)] underline decoration-[color:var(--rs-gold)] decoration-2 underline-offset-4"
              >
                Register here
              </Link>
            )}
          </p>
        )
      ) : null}
    </form>
  );
}
