import { AuthCard } from "@/components/auth-card";
import { isSupabaseConfigured, supabaseSetupMessage } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const expiredMessage =
  "This reset link is invalid or has expired. Request a new one and open it in this browser.";

const accountMessage = "This email is not a parent account.";

async function resetNotice(error?: string) {
  if (error === "account") return accountMessage;
  if (!isSupabaseConfigured()) return supabaseSetupMessage;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return expiredMessage;

  const { data: parent } = await supabase.from("parents").select("id").eq("id", user.id).maybeSingle();
  if (!parent) return accountMessage;
  return null;
}

export async function ResetPasswordGate({ error }: { error?: string }) {
  const notice = await resetNotice(error);
  return <AuthCard mode="reset" notice={notice ?? undefined} />;
}
