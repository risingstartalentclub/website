import type { Metadata } from "next";
import { AuthCard } from "@/components/auth-card";
import { SiteFrame } from "@/components/site-frame";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <SiteFrame>
      <AuthCard mode="forgot" />
    </SiteFrame>
  );
}
