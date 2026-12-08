"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { checkPendingPayments, type PaymentCheckState } from "@/app/actions/payments";
import type { AdminPayment } from "@/lib/admin-path";

type StatusFilter = "all" | "paid" | "unused" | "created";

const statusFilters: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "paid", label: "Paid" },
  { id: "unused", label: "Paid, no entry" },
  { id: "created", label: "Not completed" },
];

function rupees(amount: number) {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function statusOf(payment: AdminPayment): Exclude<StatusFilter, "all" | "paid"> | "done" {
  if (payment.status !== "paid") return "created";
  return payment.used ? "done" : "unused";
}

function StatusBadge({ payment }: { payment: AdminPayment }) {
  const status = statusOf(payment);
  const styles = {
    done: "bg-green-100 text-green-800",
    unused: "bg-amber-100 text-amber-900",
    created: "bg-surface-container text-on-surface-variant",
  } as const;
  const labels = { done: "Paid ✓", unused: "Paid · no entry", created: "Not completed" } as const;
  return (
    <span className={`font-label-sm text-label-sm inline-block rounded-full px-2.5 py-0.5 whitespace-nowrap ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(rows: AdminPayment[]) {
  const header = ["Date", "Status", "Amount (INR)", "Contest", "Child", "Participant code", "Parent", "Email", "Phone", "Razorpay payment ID", "Order ID"];
  const lines = rows.map((row) =>
    [
      row.when,
      statusOf(row) === "done" ? "Paid" : statusOf(row) === "unused" ? "Paid, no entry" : "Not completed",
      row.amount,
      row.contestTitle,
      row.childName,
      row.participantCode,
      row.parentName,
      row.parentEmail,
      row.parentPhone,
      row.paymentId,
      row.orderId,
    ]
      .map(csvCell)
      .join(","),
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `payments-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function AdminPayments({ payments, ready }: { payments: AdminPayment[]; ready: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [contest, setContest] = useState("all");
  const [query, setQuery] = useState("");
  const [check, setCheck] = useState<PaymentCheckState>(null);
  const [checking, startCheck] = useTransition();

  const paid = payments.filter((payment) => payment.status === "paid");
  const total = paid.reduce((sum, payment) => sum + payment.amount, 0);
  const unused = paid.filter((payment) => !payment.used);
  const unfinished = payments.filter((payment) => payment.status !== "paid");

  const byContest = useMemo(() => {
    const map = new Map<string, { title: string; count: number; amount: number }>();
    for (const payment of payments) {
      if (payment.status !== "paid") continue;
      const item = map.get(payment.contestSlug) ?? { title: payment.contestTitle, count: 0, amount: 0 };
      item.count += 1;
      item.amount += payment.amount;
      map.set(payment.contestSlug, item);
    }
    return [...map.entries()].sort((a, b) => b[1].amount - a[1].amount);
  }, [payments]);

  const contestOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const payment of payments) map.set(payment.contestSlug, payment.contestTitle);
    return [...map.entries()];
  }, [payments]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return payments.filter((payment) => {
      if (status === "paid" && payment.status !== "paid") return false;
      if (status === "unused" && statusOf(payment) !== "unused") return false;
      if (status === "created" && payment.status === "paid") return false;
      if (contest !== "all" && payment.contestSlug !== contest) return false;
      if (!needle) return true;
      return [
        payment.parentName,
        payment.parentEmail,
        payment.parentPhone,
        payment.childName,
        payment.participantCode,
        payment.paymentId,
        payment.orderId,
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [payments, status, contest, query]);

  const shownTotal = shown.reduce((sum, payment) => sum + (payment.status === "paid" ? payment.amount : 0), 0);

  function runCheck() {
    startCheck(async () => {
      const result = await checkPendingPayments();
      setCheck(result);
      router.refresh();
    });
  }

  if (!ready) {
    return (
      <p className="font-body-md text-body-md rounded-xl bg-error-container px-4 py-3 text-on-error-container">
        Payments could not be loaded. Run supabase/9-payments-and-city.sql in the Supabase SQL editor, then open this
        page again.
      </p>
    );
  }

  const tiles = [
    { label: "Collected", value: rupees(total), note: `${paid.length} paid payment${paid.length === 1 ? "" : "s"}` },
    {
      label: "Average fee",
      value: paid.length ? rupees(Math.round((total / paid.length) * 100) / 100) : "—",
      note: "per paid entry",
    },
    {
      label: "Paid, no entry",
      value: String(unused.length),
      note: unused.length ? "Parent paid but did not finish" : "All paid entries saved",
      warn: unused.length > 0,
    },
    { label: "Not completed", value: String(unfinished.length), note: "Checkout opened, not paid" },
  ];

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className={`rounded-xl p-4 shadow-sm ${tile.warn ? "bg-amber-50 ring-1 ring-amber-300" : "bg-surface-container-lowest"}`}
          >
            <dt className="font-label-sm text-label-sm text-on-surface-variant uppercase">{tile.label}</dt>
            <dd className="font-headline-md text-headline-md mt-1 text-primary">{tile.value}</dd>
            <dd className="font-body-sm text-body-sm text-on-surface-variant">{tile.note}</dd>
          </div>
        ))}
      </dl>

      {byContest.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {byContest.map(([slug, item]) => (
            <button
              key={slug}
              type="button"
              onClick={() => setContest(contest === slug ? "all" : slug)}
              aria-pressed={contest === slug}
              className={`font-body-sm text-body-sm rounded-full px-3 py-1.5 shadow-sm ${
                contest === slug ? "bg-primary-container text-on-primary" : "bg-surface-container-lowest text-on-surface"
              }`}
            >
              <b>{item.title}</b> · {item.count} paid · {rupees(item.amount)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-container-lowest p-3 shadow-sm">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Payment status">
          {statusFilters.map((filter) => (
            <button
              key={filter.id}
              type="button"
              onClick={() => setStatus(filter.id)}
              aria-pressed={status === filter.id}
              className={`font-label-md text-label-md rounded-lg px-3 py-1.5 ${
                status === filter.id ? "bg-primary-container text-on-primary" : "bg-surface-container text-primary"
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <select
          value={contest}
          onChange={(event) => setContest(event.target.value)}
          aria-label="Contest"
          className="font-body-sm text-body-sm rounded-lg bg-surface-container px-3 py-2 text-on-surface"
        >
          <option value="all">All contests</option>
          {contestOptions.map(([slug, title]) => (
            <option key={slug} value={slug}>
              {title}
            </option>
          ))}
        </select>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search parent, child, code, payment ID"
          aria-label="Search payments"
          className="font-body-sm text-body-sm min-w-[220px] flex-1 rounded-lg bg-surface-container px-3 py-2 text-on-surface outline-none"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={runCheck}
            disabled={checking}
            className="font-label-md text-label-md rounded-lg bg-surface-container px-3 py-2 whitespace-nowrap text-primary disabled:opacity-60"
            title="Asks Razorpay about unfinished orders from the last 7 days"
          >
            {checking ? "Checking…" : "Check with Razorpay"}
          </button>
          <button
            type="button"
            onClick={() => downloadCsv(shown)}
            disabled={shown.length === 0}
            className="font-label-md text-label-md rounded-lg bg-primary-container px-3 py-2 whitespace-nowrap text-on-primary disabled:opacity-60"
          >
            Export CSV
          </button>
        </div>
      </div>

      {check ? (
        <p
          role="status"
          className={`font-body-sm text-body-sm rounded-lg px-3 py-2 ${check.ok ? "bg-green-50 text-green-800" : "bg-error-container text-on-error-container"}`}
        >
          {check.message}
        </p>
      ) : null}

      <p className="font-body-sm text-body-sm text-on-surface-variant">
        {shown.length} of {payments.length} payment{payments.length === 1 ? "" : "s"} · {rupees(shownTotal)} collected in
        this view
      </p>

      {shown.length === 0 ? (
        <div className="rounded-xl bg-surface-container-lowest p-6 text-center shadow-sm">
          <p className="font-headline-sm text-headline-sm text-primary">
            {payments.length ? "No payments match" : "No payments yet"}
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl bg-surface-container-lowest shadow-sm xl:block">
            <table className="w-full border-collapse text-left">
              <thead className="bg-surface-container-low">
                <tr>
                  {["Date", "Parent", "Contest / child", "Amount", "Status", "Razorpay"].map((heading) => (
                    <th key={heading} className="font-label-sm text-label-sm px-4 py-3 text-on-surface-variant uppercase">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((payment) => (
                  <tr key={payment.id} className="border-t border-surface-variant/70 align-top">
                    <td className="font-body-sm text-body-sm px-4 py-3 whitespace-nowrap text-on-surface-variant">
                      {payment.when}
                    </td>
                    <td className="font-body-sm text-body-sm px-4 py-3 text-on-surface">
                      <p className="font-semibold text-primary">{payment.parentName}</p>
                      {payment.parentEmail ? (
                        <a href={`mailto:${payment.parentEmail}`} className="block text-secondary">
                          {payment.parentEmail}
                        </a>
                      ) : null}
                      {payment.parentPhone ? (
                        <a href={`tel:${payment.parentPhone}`} className="block text-on-surface-variant">
                          {payment.parentPhone}
                        </a>
                      ) : null}
                    </td>
                    <td className="font-body-sm text-body-sm px-4 py-3 text-on-surface">
                      <p>{payment.contestTitle}</p>
                      {payment.childName ? (
                        <p className="text-on-surface-variant">
                          {payment.childName}
                          {payment.participantCode ? (
                            <span className="ml-2 rounded bg-primary-container px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-on-primary">
                              {payment.participantCode}
                            </span>
                          ) : null}
                        </p>
                      ) : null}
                    </td>
                    <td className="font-body-md text-body-md px-4 py-3 font-semibold whitespace-nowrap text-primary">
                      {rupees(payment.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge payment={payment} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs break-all text-on-surface-variant">
                      {payment.paymentId ? <p className="text-on-surface">{payment.paymentId}</p> : null}
                      <p>{payment.orderId}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:hidden">
            {shown.map((payment) => (
              <article key={payment.id} className="rounded-xl bg-surface-container-lowest p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-headline-sm text-headline-sm truncate text-primary">{payment.parentName}</p>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">{payment.when}</p>
                  </div>
                  <p className="font-headline-sm text-headline-sm whitespace-nowrap text-primary">{rupees(payment.amount)}</p>
                </div>
                <div className="font-body-sm text-body-sm mt-2 flex flex-wrap items-center gap-2 text-on-surface">
                  <StatusBadge payment={payment} />
                  <span>{payment.contestTitle}</span>
                  {payment.childName ? <span className="text-on-surface-variant">· {payment.childName}</span> : null}
                  {payment.participantCode ? (
                    <span className="rounded bg-primary-container px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-on-primary">
                      {payment.participantCode}
                    </span>
                  ) : null}
                </div>
                <div className="font-body-sm text-body-sm mt-2 flex flex-wrap gap-x-3 text-secondary">
                  {payment.parentEmail ? <a href={`mailto:${payment.parentEmail}`}>{payment.parentEmail}</a> : null}
                  {payment.parentPhone ? <a href={`tel:${payment.parentPhone}`}>{payment.parentPhone}</a> : null}
                </div>
                <p className="mt-2 font-mono text-xs break-all text-on-surface-variant">
                  {payment.paymentId || payment.orderId}
                </p>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
