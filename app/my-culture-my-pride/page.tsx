import type { Metadata } from "next";
import { Playfair_Display, Poppins } from "next/font/google";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { MyCultureFrame, type FrameChild } from "@/components/my-culture-frame";
import { SiteFrame } from "@/components/site-frame";
import { impersonatedName } from "@/lib/impersonation";
import { getContests } from "@/lib/get-contests";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["800"],
  style: ["italic"],
  display: "swap",
});

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/** This page's link. A contest uses it when contests.entry_page is set to this value. */
const pagePath = "/my-culture-my-pride";

export const metadata: Metadata = {
  title: "My Culture, My Pride",
  description:
    "Put your child's traditional dress photo in the My Culture, My Pride frame, download it and share it on your Instagram story.",
};

export default function MyCulturePage({ searchParams }: { searchParams: Promise<{ child?: string | string[] }> }) {
  return (
    <SiteFrame>
      <div className={`${poppins.className} min-h-full bg-[color:var(--rs-cream)] text-[color:var(--rs-ink)]`}>
        <header className="flex flex-col items-center px-4 pt-6 pb-2 text-center">
          <img src="/my-culture/logo.png" alt="Rising Star Talent Club" width={118} height={84} className="h-[72px] w-auto sm:h-[84px]" />
          <h1
            className={`${playfair.className} mt-2 text-[clamp(30px,5vw,44px)] leading-[1.05] font-extrabold text-balance italic`}
          >
            My Culture, <span className="text-[color:var(--rs-gold)]">My Pride</span>
          </h1>
          <p className="mt-1.5 max-w-xl text-base text-[color:var(--rs-soft)]">
            Put your child&apos;s photo in the frame, download it and share it on your Instagram story.
          </p>
        </header>
        <Suspense fallback={<p className="px-4 py-10 text-center text-[color:var(--rs-soft)]">Loading the photo frame...</p>}>
          <FrameLoader
            fonts={{ title: playfair.style.fontFamily, body: poppins.style.fontFamily }}
            searchParams={searchParams}
          />
        </Suspense>
      </div>
    </SiteFrame>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto max-w-xl px-4 pt-4 pb-12">
      <div className="rs-panel text-center">
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="text-[color:var(--rs-soft)]">{body}</p>
      </div>
    </div>
  );
}

function childrenFromRows(rows: unknown): FrameChild[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.full_name !== "string") return [];
    if (typeof record.age !== "number") return [];
    return [
      {
        id: record.id,
        fullName: record.full_name,
        age: record.age,
        gender: record.gender === "girl" ? ("girl" as const) : ("boy" as const),
        city: typeof record.city === "string" ? record.city : "",
      },
    ];
  });
}

async function FrameLoader({
  fonts,
  searchParams,
}: {
  fonts: { title: string; body: string };
  searchParams: Promise<{ child?: string | string[] }>;
}) {
  await connection();
  const { child: childParam } = await searchParams;
  const startChildId = typeof childParam === "string" ? childParam : "";
  const adminView = Boolean(await impersonatedName());
  if (!isSupabaseConfigured()) {
    return (
      <Notice
        title="Registration is not connected yet"
        body="Add the Supabase keys in .env.local and run the SQL files in the supabase folder."
      />
    );
  }

  const viewer = await getViewer("public");
  if (!viewer.signedIn || !viewer.id) {
    redirect(`/login?next=${encodeURIComponent(pagePath)}`);
  }

  const contests = await getContests(false);
  // Only the contest whose entry page is this page. One page belongs to one contest.
  const contest = contests.find((item) => item.entryPage === pagePath);
  if (!contest || contest.status === "closed") {
    return (
      <Notice
        title="Registration is closed"
        body="My Culture, My Pride is not open for entries right now. Please check the live contests for other competitions."
      />
    );
  }

  const supabase = await createClient();
  let childResult = await supabase
    .from("participants")
    .select("id, full_name, age, gender, city")
    .eq("parent_id", viewer.id)
    .order("created_at", { ascending: true });
  if (childResult.error?.code === "42703") {
    // supabase/9-payments-and-city.sql has not been run yet.
    childResult = (await supabase
      .from("participants")
      .select("id, full_name, age, gender")
      .eq("parent_id", viewer.id)
      .order("created_at", { ascending: true })) as typeof childResult;
  }
  let entered = await supabase
    .from("entries")
    .select("participant_id, participant_code")
    .eq("user_id", viewer.id)
    .eq("contest_slug", contest.slug);
  if (entered.error?.code === "42703") {
    // supabase/11-participant-code.sql has not been run yet.
    entered = (await supabase
      .from("entries")
      .select("participant_id")
      .eq("user_id", viewer.id)
      .eq("contest_slug", contest.slug)) as typeof entered;
  }

  const registered = (entered.data ?? []).flatMap((row: Record<string, unknown>) =>
    typeof row.participant_id === "string"
      ? [
          {
            participantId: row.participant_id,
            code: typeof row.participant_code === "string" ? row.participant_code : "",
          },
        ]
      : [],
  );

  return (
    <MyCultureFrame
      startChildId={startChildId}
      adminView={adminView}
      contest={{
        slug: contest.slug,
        title: contest.title,
        feeAmount: Math.max(0, Number(contest.entryFee ?? 0) || 0),
        deadline: contest.deadline,
        participationMessage: contest.participationMessage ?? "",
      }}
      savedChildren={childResult.error ? [] : childrenFromRows(childResult.data)}
      registered={registered}
      fonts={fonts}
    />
  );
}
