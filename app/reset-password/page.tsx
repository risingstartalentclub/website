import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordGate } from "@/components/reset-password-gate";
import { SiteFrame } from "@/components/site-frame";

export const metadata: Metadata = { title: "New password" };

export default function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <SiteFrame>
      <Suspense fallback={null}>
        <ResetLoader searchParams={searchParams} />
      </Suspense>
    </SiteFrame>
  );
}

async function ResetLoader({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <ResetPasswordGate error={error} />;
}
