"use client";

import Link from "next/link";
import { useActionState, useId, useState, type FormEvent } from "react";
import { requestPasswordReset, updatePassword, type AuthState } from "@/app/actions/auth";
import { PasswordEye, playfulFieldClass } from "@/components/auth-form";
import { emailError, passwordError } from "@/lib/validation";

const buttonClass =
  "font-label-lg text-label-lg rounded-2xl bg-primary-container py-3.5 font-bold text-on-primary shadow-md transition-colors hover:bg-secondary disabled:opacity-70";

export function ResetLinkNotice({ message }: { message: string }) {
  return (
    <div className="flex flex-col gap-space-md">
      <h2 className="font-headline-md text-headline-md text-primary">New password</h2>
      <p className="font-body-md text-body-md text-on-surface-variant">{message}</p>
      <Link href="/forgot-password" className={`${buttonClass} text-center`}>
        Request a new link
      </Link>
      <Link href="/login" className="font-body-sm text-body-sm text-center font-semibold text-secondary">
        Back to log in
      </Link>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(requestPasswordReset, null);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const invalidEmail = emailError(String(new FormData(event.currentTarget).get("email") ?? ""));
    setEmailMessage(invalidEmail);
    if (invalidEmail) event.preventDefault();
  }

  return (
    <form action={formAction} className="flex flex-col gap-space-md" noValidate onSubmit={onSubmit}>
      <h2 className="font-headline-md text-headline-md text-primary">Forgot password</h2>
      <p className="-mt-2 font-body-md text-body-md text-on-surface-variant">
        Use the email on the parent account. We’ll send a link to choose a new password.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-label-sm text-label-sm text-primary">Email address</span>
        <input
          name="email"
          required
          type="email"
          autoComplete="email"
          className={playfulFieldClass}
          placeholder="maya@example.com"
          maxLength={160}
          aria-invalid={emailMessage ? true : undefined}
        />
        {emailMessage ? <span className="font-body-sm text-body-sm text-error">{emailMessage}</span> : null}
      </label>
      {state?.error ? <p className="font-body-sm text-body-sm text-error">{state.error}</p> : null}
      {state?.message ? (
        <p className="font-body-sm text-body-sm rounded-lg bg-surface-container-low p-space-sm text-primary">
          {state.message}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Please wait..." : "Send reset link"}
      </button>
      <Link href="/login" className="font-body-sm text-body-sm text-center font-semibold text-secondary">
        Back to log in
      </Link>
    </form>
  );
}

export function ResetPasswordForm() {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(updatePassword, null);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  const passwordId = useId();
  const confirmId = useId();
  const rulesId = useId();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirmPassword = String(data.get("confirmPassword") ?? "");
    const next: typeof fieldErrors = {};
    const invalidPassword = passwordError(password, "signup");
    if (invalidPassword) next.password = invalidPassword;
    if (password !== confirmPassword) next.confirmPassword = "Those passwords do not match.";
    setFieldErrors(next);
    if (next.password || next.confirmPassword) event.preventDefault();
  }

  return (
    <form action={formAction} className="flex flex-col gap-space-md" noValidate onSubmit={onSubmit}>
      <h2 className="font-headline-md text-headline-md text-primary">New password</h2>
      <p className="-mt-2 font-body-md text-body-md text-on-surface-variant">
        Choose a new password, then we’ll sign you in.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={passwordId} className="font-label-sm text-label-sm text-primary">
          New password
        </label>
        <span className="relative block">
          <input
            id={passwordId}
            name="password"
            required
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            className={`${playfulFieldClass} pr-11`}
            placeholder="At least 8 characters"
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={rulesId}
          />
          <button
            type="button"
            className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-on-surface-variant"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            <PasswordEye hidden={!showPassword} />
          </button>
        </span>
        <span id={rulesId} className="font-body-sm text-body-sm text-on-surface-variant">
          At least 8 characters, with one letter and one number.
        </span>
        {fieldErrors.password ? (
          <span className="font-body-sm text-body-sm text-error">{fieldErrors.password}</span>
        ) : null}
      </div>
      <label className="flex flex-col gap-1" htmlFor={confirmId}>
        <span className="font-label-sm text-label-sm text-primary">Confirm password</span>
        <input
          id={confirmId}
          name="confirmPassword"
          required
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          className={playfulFieldClass}
          placeholder="Repeat the password"
          aria-invalid={fieldErrors.confirmPassword ? true : undefined}
        />
        {fieldErrors.confirmPassword ? (
          <span className="font-body-sm text-body-sm text-error">{fieldErrors.confirmPassword}</span>
        ) : null}
      </label>
      {state?.error ? <p className="font-body-sm text-body-sm text-error">{state.error}</p> : null}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Please wait..." : "Save password"}
      </button>
      <Link href="/login" className="font-body-sm text-body-sm text-center font-semibold text-secondary">
        Back to log in
      </Link>
    </form>
  );
}
