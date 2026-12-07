"use client";

import { useActionState, useState, type FormEvent } from "react";
import { sendMessage, type ContactState } from "@/app/actions/contact";
import { contactMessageError, contactNameError, emailError } from "@/lib/validation";

const fieldClass = "rs-input";

export function ContactSection() {
  const [state, formAction, pending] = useActionState<ContactState, FormData>(sendMessage, null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    message?: string;
  }>({});

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const next = {
      name: contactNameError(String(data.get("name") ?? "")) ?? undefined,
      email: emailError(String(data.get("email") ?? "")) ?? undefined,
      message: contactMessageError(String(data.get("message") ?? "")) ?? undefined,
    };
    setFieldErrors(next);
    if (next.name || next.email || next.message) event.preventDefault();
  }

  return (
    <section className="w-full scroll-mt-20 bg-surface-container-low py-space-xl" id="contact">
      <div className="mx-auto grid max-w-[1280px] gap-gutter px-margin-mobile md:px-margin lg:grid-cols-12">
        <div className="lg:col-span-5">
          <span className="font-label-sm text-label-sm mb-space-xs block font-bold tracking-widest text-secondary uppercase">
            Participant Support
          </span>
          <h2 className="font-headline-xl text-headline-xl-mobile md:text-headline-xl text-primary">
            Contact Us
          </h2>
          <p className="font-body-md text-body-md mt-2 max-w-md text-on-surface-variant">
            Our support team helps with submission guidelines and child safety
            standards.
          </p>
        </div>
        <div className="rs-panel sm:p-8 lg:col-span-7">
          {state?.ok ? (
            <p className="rs-success text-base">{state.message}</p>
          ) : (
            <form action={formAction} className="flex flex-col gap-3" noValidate onSubmit={onSubmit}>
              <label className="block">
                <span className="rs-label">Name</span>
                <input
                  name="name"
                  required
                  type="text"
                  autoComplete="name"
                  maxLength={120}
                  className={fieldClass}
                  aria-invalid={fieldErrors.name ? true : undefined}
                />
                {fieldErrors.name ? <span className="rs-error block">{fieldErrors.name}</span> : null}
              </label>
              <label className="block">
                <span className="rs-label">Email address</span>
                <input
                  name="email"
                  required
                  type="email"
                  autoComplete="email"
                  maxLength={160}
                  className={fieldClass}
                  aria-invalid={fieldErrors.email ? true : undefined}
                />
                {fieldErrors.email ? (
                  <span className="rs-error block">{fieldErrors.email}</span>
                ) : null}
              </label>
              <label className="block">
                <span className="rs-label">Message</span>
                <textarea
                  name="message"
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={5}
                  className={fieldClass}
                  aria-invalid={fieldErrors.message ? true : undefined}
                />
                {fieldErrors.message ? (
                  <span className="rs-error block">{fieldErrors.message}</span>
                ) : null}
              </label>
              {state?.message ? <p className="rs-error">{state.message}</p> : null}
              <button
                type="submit"
                disabled={pending}
                className="rs-btn mt-2"
              >
                {pending ? "Sending..." : "Send Message"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
