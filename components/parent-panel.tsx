import type { ReactNode } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ClaimPrizeForm } from "@/components/claim-prize-form";
import { LogoutButton } from "@/components/logout-button";
import { OpenEntryForm } from "@/components/open-entry-form";
import type { SavedChild } from "@/components/participate-modal";
import { entryPhotoBucket } from "@/lib/entry-photos";
import { getContests } from "@/lib/get-contests";
import { getSiteImages } from "@/lib/get-site-images";
import { contestEntryPath, parentEntryPath, parentPanelPath } from "@/lib/parent-panel";
import { applyContestImages } from "@/lib/site-images";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getViewer } from "@/lib/viewer";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatEntryDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  const monthIndex = Number(month) - 1;
  if (!year || !day || monthIndex < 0 || monthIndex > 11) return "";
  return `${Number(day)} ${months[monthIndex]} ${year}`;
}

type PanelEntry = {
  id: string;
  contestSlug: string;
  contestTitle: string;
  participantName: string;
  createdAt: string;
  isWinner: boolean;
  age: number | null;
  gender: string | null;
  prizeAddress: string;
  prizeCity: string;
  prizePincode: string;
  prizeState: string;
  participantCode: string;
  /** Rupees paid for this entry; 0 when it was free. */
  paidAmount: number;
  paymentRef: string;
  participantId: string;
  /** True when the framed photo is saved in the entry-photos bucket. */
  hasPhoto: boolean;
};

function textValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

function savedChildrenFromRows(rows: unknown): SavedChild[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.full_name !== "string") return [];
    if (record.gender !== "boy" && record.gender !== "girl") return [];
    if (typeof record.age !== "number") return [];
    return [
      {
        id: record.id,
        fullName: record.full_name,
        age: record.age,
        gender: record.gender,
        instagramUrl: typeof record.instagram_url === "string" ? record.instagram_url : "",
        city: typeof record.city === "string" ? record.city : undefined,
      },
    ];
  });
}

function panelEntriesFromRows(rows: unknown): PanelEntry[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.contest_title !== "string") return [];
    const child = record.participants;
    const related = Array.isArray(child) ? child[0] : child;
    const profile =
      related && typeof related === "object" ? (related as Record<string, unknown>) : null;
    return [
      {
        id: record.id,
        contestSlug: textValue(record.contest_slug),
        contestTitle: record.contest_title,
        participantName: textValue(record.participant_name) || textValue(profile?.full_name) || "Participant",
        createdAt: textValue(record.created_at),
        isWinner: record.is_winner === true,
        age: typeof profile?.age === "number" ? profile.age : null,
        gender: profile?.gender === "boy" || profile?.gender === "girl" ? profile.gender : null,
        prizeAddress: textValue(record.prize_address),
        prizeCity: textValue(record.prize_city),
        prizePincode: textValue(record.prize_pincode),
        prizeState: textValue(record.prize_state),
        participantCode: textValue(record.participant_code),
        paidAmount: 0,
        paymentRef: "",
        participantId: "",
        hasPhoto: false,
      },
    ];
  });
}

function announcedSlugs(rows: unknown) {
  if (!Array.isArray(rows)) return new Set<string>();
  return new Set(
    rows.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const record = row as Record<string, unknown>;
      return record.results_announced === true && typeof record.slug === "string" ? [record.slug] : [];
    }),
  );
}

function entrySlug(value: string | undefined) {
  if (!value || !/^[a-z0-9-]{1,80}$/i.test(value)) return null;
  return value;
}

export async function ParentPanel({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; enter?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const requestedSlug = entrySlug(params.enter);
  const view = params.view === "participated" && !requestedSlug ? "participated" : "live";

  if (!isSupabaseConfigured()) {
    return (
      <Notice
        title="Connect Supabase to open the parent panel"
        body="Add the project URL and anon key in .env.local, then run supabase/1-schema.sql. Live contests and saved entries will appear here."
      />
    );
  }

  const viewer = await getViewer("public");
  if (!viewer.signedIn || !viewer.id) {
    const next = requestedSlug
      ? parentEntryPath(requestedSlug)
      : view === "participated"
        ? `${parentPanelPath}?view=participated`
        : parentPanelPath;
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  const supabase = await createClient();
  const [profileResult, entryResult, childResult, announcedResult, images, contests] = await Promise.all([
    supabase
      .from("parents")
      .select("full_name, email, mobile")
      .eq("id", viewer.id)
      .maybeSingle(),
    supabase
      .from("entries")
      .select(
        "id, contest_slug, contest_title, participant_name, created_at, is_winner, prize_address, prize_city, prize_pincode, prize_state, participants(age, gender)",
      )
      .eq("user_id", viewer.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("participants")
      .select("id, full_name, age, gender, instagram_url, city")
      .eq("parent_id", viewer.id)
      .order("created_at", { ascending: true }),
    supabase.from("contests").select("slug, results_announced"),
    getSiteImages(),
    getContests(true),
  ]);

  let entries = panelEntriesFromRows(entryResult.data);
  let resultsReady = !entryResult.error;
  if (entryResult.error) {
    const basicEntries = await supabase
      .from("entries")
      .select("id, contest_slug, contest_title, participant_name, created_at")
      .eq("user_id", viewer.id)
      .order("created_at", { ascending: false });
    if (profileResult.error || basicEntries.error) {
      return (
        <Notice
          title="We could not load your parent panel"
          body="Check your connection and refresh this page. Your entries are still saved."
        />
      );
    }
    entries = panelEntriesFromRows(basicEntries.data);
    resultsReady = false;
  } else if (profileResult.error) {
    return (
      <Notice
        title="We could not load your parent panel"
        body="Check your connection and refresh this page. Your entries are still saved."
      />
    );
  }

  const profile = profileResult.data;
  if (!profile) {
    redirect("/login");
  }

  let childRows: unknown = childResult.data;
  if (childResult.error?.code === "42703") {
    // supabase/9-payments-and-city.sql has not been run yet: load children without city.
    const legacy = await supabase
      .from("participants")
      .select("id, full_name, age, gender, instagram_url")
      .eq("parent_id", viewer.id)
      .order("created_at", { ascending: true });
    childRows = legacy.error ? [] : legacy.data;
  } else if (childResult.error) {
    childRows = [];
  }
  const children = savedChildrenFromRows(childRows);

  // Codes (supabase/11 and 13) and payments (supabase/9) load separately, so the
  // panel still works on a database where those files have not been run.
  const [codeResult, paymentResult] = await Promise.all([
    supabase.from("entries").select("id, participant_code, payment_id, participant_id").eq("user_id", viewer.id),
    supabase
      .from("payments")
      .select("id, amount_paise, payment_id, contest_slug")
      .eq("user_id", viewer.id)
      .eq("status", "paid"),
  ]);
  if (!codeResult.error) {
    const paymentsById = new Map(
      (paymentResult.error ? [] : (paymentResult.data ?? [])).map((row) => [
        String(row.id),
        { amount: Number(row.amount_paise) / 100, ref: typeof row.payment_id === "string" ? row.payment_id : "" },
      ]),
    );
    const extras = new Map(
      (codeResult.data ?? []).map((row) => {
        const payment = typeof row.payment_id === "string" ? paymentsById.get(row.payment_id) : undefined;
        return [
          String(row.id),
          {
            participantCode: typeof row.participant_code === "string" ? row.participant_code : "",
            paidAmount: payment?.amount ?? 0,
            paymentRef: payment?.ref ?? "",
            participantId: typeof row.participant_id === "string" ? row.participant_id : "",
          },
        ];
      }),
    );
    entries = entries.map((entry) => ({ ...entry, ...extras.get(entry.id) }));
  }
  // Paid fees with no entry yet (for example the page closed after paying). The
  // contest page reuses them, so the parent finishes without paying again.
  const usedPaymentIds = new Set(
    (codeResult.error ? [] : (codeResult.data ?? [])).map((row) => String(row.payment_id ?? "")),
  );
  const unusedPayments = codeResult.error
    ? []
    : (paymentResult.error ? [] : (paymentResult.data ?? [])).filter((row) => !usedPaymentIds.has(String(row.id)));
  const announced = announcedResult.error ? new Set<string>() : announcedSlugs(announcedResult.data);
  const live = applyContestImages(contests, images).filter((contest) => contest.status !== "closed");
  const openSlugs = new Set(live.map((contest) => contest.slug));
  const opening = requestedSlug ? live.find((contest) => contest.slug === requestedSlug) : undefined;
  if (opening?.entryPage) redirect(opening.entryPage);
  const entryPageBySlug = new Map(live.map((contest) => [contest.slug, contest.entryPage ?? ""]));

  // Which entries already have their framed photo saved (supabase/14-entry-photos.sql).
  const photoSlugs = [...new Set(entries.map((entry) => entry.contestSlug))].filter((slug) => entryPageBySlug.get(slug));
  const savedPhotos = new Set<string>();
  await Promise.all(
    photoSlugs.map(async (slug) => {
      const { data } = await supabase.storage.from(entryPhotoBucket).list(`${viewer.id}/${slug}`, { limit: 1000 });
      for (const file of data ?? []) savedPhotos.add(`${slug}/${file.name}`);
    }),
  );
  entries = entries.map((entry) => ({
    ...entry,
    hasPhoto: Boolean(entry.participantId) && savedPhotos.has(`${entry.contestSlug}/${entry.participantId}.png`),
  }));
  const participated = new Map<string, PanelEntry[]>();
  for (const entry of entries) {
    const group = participated.get(entry.contestSlug) ?? [];
    group.push(entry);
    participated.set(entry.contestSlug, group);
  }
  const name = profile.full_name || viewer.name || "Parent";
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part: string) => part[0]?.toUpperCase() ?? "")
      .join("") || "P";
  const totalPaid = entries.reduce((sum, entry) => sum + entry.paidAmount, 0);
  const wins = entries.filter((entry) => entry.isWinner && resultsReady && announced.has(entry.contestSlug)).length;
  const contestBySlug = new Map(contests.map((contest) => [contest.slug, contest]));

  return (
    <div className="min-h-full bg-[color:var(--rs-cream)] text-[color:var(--rs-ink)]">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-5 px-4 pt-6 pb-12 sm:px-6 lg:px-8">
        {/* Header */}
        <section className="overflow-hidden rounded-[22px] bg-[linear-gradient(135deg,#1b2a5c_0%,#24376f_60%,#3a2b5c_100%)] p-4 text-white shadow-[0_18px_40px_-24px_rgba(27,42,92,.8)] sm:p-6">
          <div className="flex items-center gap-3 sm:gap-4">
            <div
              aria-hidden="true"
              className="grid h-12 w-12 flex-none place-items-center rounded-full bg-[color:var(--rs-gold)] text-lg font-bold sm:h-14 sm:w-14 sm:text-xl"
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold tracking-[0.14em] text-[#e3c27e] uppercase">Parent panel</p>
              <h1 className="truncate text-xl leading-tight font-extrabold sm:text-2xl">Hi, {name}</h1>
              <p className="truncate text-sm text-white/70">
                {profile.email}
                {profile.mobile ? ` · ${profile.mobile}` : ""}
              </p>
            </div>
            <LogoutButton className="flex-none rounded-full border border-white/30 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10 sm:px-4">
              Log out
            </LogoutButton>
          </div>
          <dl className="mt-4 grid grid-cols-4 gap-2 sm:mt-5 sm:gap-3">
            <Stat label="Children" value={String(children.length)} />
            <Stat label="Entries" value={String(entries.length)} />
            <Stat label="Paid" value={rupees(totalPaid)} />
            <Stat label="Wins" value={String(wins)} />
          </dl>
        </section>

        {unusedPayments.length > 0 ? (
          <section aria-label="Finish registration" className="flex flex-col gap-2">
            {unusedPayments.map((payment) => {
              const slug = String(payment.contest_slug);
              const contest = live.find((item) => item.slug === slug);
              const amount = rupees(Number(payment.amount_paise) / 100);
              return (
                <div
                  key={String(payment.id)}
                  className="flex flex-col gap-3 rounded-2xl border-2 border-[color:var(--rs-gold)] bg-[color:var(--rs-tint)] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-bold text-[color:var(--rs-ink)]">
                      Your {amount} payment{contest ? ` for ${contest.title}` : ""} is saved
                    </p>
                    <p className="text-sm text-[color:var(--rs-soft)]">
                      {contest
                        ? "Your child is not registered yet. Finish the registration — you will not be charged again."
                        : "This contest is closed. Please contact us with your payment ID and we will help you."}
                      {typeof payment.payment_id === "string" ? ` Payment ID ${payment.payment_id}.` : ""}
                    </p>
                  </div>
                  {contest ? (
                    <Link
                      href={contestEntryPath(contest.slug, contest.entryPage)}
                      className="rs-btn flex-none !w-auto px-5"
                    >
                      Finish registration
                    </Link>
                  ) : (
                    <Link href="/contact" className="rs-btn rs-btn-ghost flex-none !w-auto px-5">
                      Contact us
                    </Link>
                  )}
                </div>
              );
            })}
          </section>
        ) : null}

        {/* Tabs */}
        <nav
          aria-label="Parent panel"
          className="grid grid-cols-2 gap-1 rounded-full border-2 border-[color:var(--rs-line)] bg-white p-1 sm:w-fit sm:min-w-[420px]"
        >
          <PanelLink href={parentPanelPath} active={view === "live"}>
            Live contests <span className="opacity-70">({live.length})</span>
          </PanelLink>
          <PanelLink href={`${parentPanelPath}?view=participated`} active={view === "participated"}>
            My entries <span className="opacity-70">({entries.length})</span>
          </PanelLink>
        </nav>

        {view === "live" ? (
          live.length > 0 ? (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {live.map((contest) => {
                const enteredCount = participated.get(contest.slug)?.length ?? 0;
                const free = !(Number(contest.entryFee ?? 0) > 0);
                return (
                  <li
                    key={contest.slug}
                    className="flex gap-3 rounded-[18px] border-2 border-[color:var(--rs-line)] bg-white p-3 transition-shadow hover:shadow-[0_12px_30px_-18px_rgba(27,42,92,.5)]"
                  >
                    {contest.image ? (
                      <img
                        src={contest.image}
                        alt=""
                        className="h-[104px] w-[88px] flex-none rounded-xl object-cover sm:h-[120px] sm:w-[100px]"
                      />
                    ) : (
                      <div className="h-[104px] w-[88px] flex-none rounded-xl bg-[color:var(--rs-tint)] sm:h-[120px] sm:w-[100px]" />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <h2 className="line-clamp-2 text-base leading-snug font-bold">{contest.title}</h2>
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs font-semibold">
                        <span
                          className={`rounded-full px-2 py-0.5 ${free ? "bg-[#e6f4ea] text-[color:var(--rs-ok)]" : "bg-[color:var(--rs-maroon)] text-white"}`}
                        >
                          {free ? "Free" : contest.fee}
                        </span>
                        {contest.categoryLabel ? (
                          <span className="rounded-full bg-[color:var(--rs-tint)] px-2 py-0.5 text-[color:var(--rs-gold)]">
                            Age {contest.categoryLabel}
                          </span>
                        ) : null}
                        {enteredCount > 0 ? (
                          <span className="rounded-full bg-[color:var(--rs-ink)] px-2 py-0.5 text-white">
                            Entered ×{enteredCount}
                          </span>
                        ) : null}
                      </div>
                      {contest.deadline ? (
                        <p className="mt-1 text-xs text-[color:var(--rs-soft)]">Last date {contest.deadline}</p>
                      ) : null}
                      <Link
                        href={contestEntryPath(contest.slug, contest.entryPage)}
                        className="mt-auto inline-flex min-h-10 items-center justify-center rounded-full bg-[color:var(--rs-maroon)] px-4 text-sm font-bold text-white transition-opacity hover:opacity-90"
                      >
                        {enteredCount > 0 ? "Add another child" : "Participate now"}
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyCard text="No contests are open right now. New contests appear here as soon as they open." />
          )
        ) : entries.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[...participated.entries()].map(([slug, group]) => {
              const contest = contestBySlug.get(slug);
              const open = openSlugs.has(slug);
              const entryPage = entryPageBySlug.get(slug) ?? "";
              return (
                <section key={slug} className="rounded-[18px] border-2 border-[color:var(--rs-line)] bg-white p-3 sm:p-4">
                  <header className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base leading-snug font-bold sm:text-lg">{group[0]?.contestTitle}</h2>
                      <p className="text-xs text-[color:var(--rs-soft)]">
                        {group.length} {group.length === 1 ? "child" : "children"} entered
                        {contest?.deadline ? ` · Last date ${contest.deadline}` : ""}
                      </p>
                    </div>
                    {open ? (
                      <Link
                        href={contestEntryPath(slug, entryPage)}
                        className="flex-none rounded-full border-2 border-[color:var(--rs-ink)] px-3 py-1.5 text-xs font-bold whitespace-nowrap"
                      >
                        + Add child
                      </Link>
                    ) : null}
                  </header>
                  <ul className="mt-3 flex flex-col gap-2">
                    {group.map((entry) => {
                      const decided = resultsReady && announced.has(entry.contestSlug);
                      return (
                        <li key={entry.id} className="rounded-xl bg-[color:var(--rs-tint)] p-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate font-semibold">{entry.participantName}</p>
                              <p className="text-xs text-[color:var(--rs-soft)]">
                                {entry.age !== null ? `Age ${entry.age}` : "Entered"}
                                {entry.gender === "boy" ? " · Boy" : entry.gender === "girl" ? " · Girl" : ""}
                                {entry.createdAt ? ` · ${formatEntryDate(entry.createdAt)}` : ""}
                              </p>
                            </div>
                            {entry.participantCode ? (
                              <span className="flex-none rounded-lg bg-[color:var(--rs-ink)] px-2 py-1 font-mono text-xs font-bold tracking-wide text-white">
                                {entry.participantCode}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                            {entry.paidAmount > 0 ? (
                              <span
                                className="rounded-full bg-white px-2 py-0.5 text-[color:var(--rs-ok)]"
                                title={entry.paymentRef ? `Razorpay payment ${entry.paymentRef}` : undefined}
                              >
                                Paid {rupees(entry.paidAmount)} ✓
                              </span>
                            ) : (
                              <span className="rounded-full bg-white px-2 py-0.5 text-[color:var(--rs-soft)]">Free entry</span>
                            )}
                            {decided ? (
                              entry.isWinner ? (
                                <span className="rounded-full bg-[color:var(--rs-gold)] px-2 py-0.5 text-white">Winner 🏆</span>
                              ) : (
                                <span className="rounded-full bg-white px-2 py-0.5 text-[color:var(--rs-soft)]">
                                  Not selected this time
                                </span>
                              )
                            ) : (
                              <span className="rounded-full bg-white px-2 py-0.5 text-[color:var(--rs-gold)]">Results soon</span>
                            )}
                            {entryPage && !entry.hasPhoto && entry.participantId ? (
                              <Link
                                href={`${entryPage}?child=${entry.participantId}`}
                                className="ml-auto inline-flex items-center gap-1 rounded-full border border-[color:var(--rs-maroon)] bg-white px-2.5 py-0.5 font-semibold text-[color:var(--rs-maroon)]"
                              >
                                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 5v14" />
                                  <path d="M5 12h14" />
                                </svg>
                                Add photo
                              </Link>
                            ) : entryPage ? (
                              <a
                                href={`/api/entry-photo?entry=${entry.id}`}
                                className="ml-auto inline-flex items-center gap-1 rounded-full bg-[color:var(--rs-maroon)] px-2.5 py-0.5 font-semibold text-white"
                              >
                                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 3v12" />
                                  <path d="M7 10l5 5 5-5" />
                                  <path d="M5 21h14" />
                                </svg>
                                Download photo
                              </a>
                            ) : null}
                          </div>
                          {entry.paymentRef ? (
                            <p className="mt-1 truncate text-[11px] text-[color:var(--rs-soft)]">Payment ID {entry.paymentRef}</p>
                          ) : null}
                          {decided && entry.isWinner ? (
                            <details className="mt-2" open={!entry.prizeAddress}>
                              <summary className="cursor-pointer text-sm font-bold text-[color:var(--rs-maroon)]">
                                {entry.prizeAddress ? "Prize address saved · edit" : "Claim your prize"}
                              </summary>
                              <ClaimPrizeForm
                                entryId={entry.id}
                                address={entry.prizeAddress}
                                city={entry.prizeCity}
                                pincode={entry.prizePincode}
                                state={entry.prizeState}
                              />
                            </details>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        ) : (
          <EmptyCard text="You have not entered a contest yet. Open Live contests and choose Participate now." />
        )}
      </div>

      {opening ? (
        <OpenEntryForm
          contest={{
            slug: opening.slug,
            title: opening.title,
            categoryLabel: opening.categoryLabel,
            reward: opening.reward,
            fee: opening.fee,
            feeAmount: Math.max(0, Number(opening.entryFee ?? 0) || 0),
            deadline: opening.deadline,
            participationMessage: opening.participationMessage,
          }}
          savedChildren={children}
        />
      ) : null}
    </div>
  );
}

function rupees(amount: number) {
  return `₹${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/10 px-2 py-2 text-center sm:px-3 sm:py-3 sm:text-left">
      <dt className="text-[10px] font-semibold tracking-wider text-white/70 uppercase sm:text-xs">{label}</dt>
      <dd className="truncate text-lg font-extrabold sm:text-2xl">{value}</dd>
    </div>
  );
}

function EmptyCard({ text }: { text: string }) {
  return (
    <p className="rounded-[18px] border-2 border-dashed border-[color:var(--rs-line)] bg-white p-6 text-center text-[color:var(--rs-soft)]">
      {text}
    </p>
  );
}

function PanelLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center justify-center gap-1 rounded-full px-4 text-sm font-bold transition-colors ${
        active ? "bg-[color:var(--rs-ink)] text-white" : "text-[color:var(--rs-ink)] hover:bg-[color:var(--rs-tint)]"
      }`}
    >
      {children}
    </Link>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <section className="w-full bg-[color:var(--rs-cream)] py-space-xl">
      <div className="mx-auto max-w-xl px-margin-mobile md:px-margin">
        <div className="rs-panel">
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="text-[color:var(--rs-soft)]">{body}</p>
        </div>
      </div>
    </section>
  );
}
