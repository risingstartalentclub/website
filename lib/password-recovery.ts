import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, supabaseEnv } from "@/lib/supabase/env";
import { authCookieName } from "@/lib/supabase/session-cookie";

export async function completePasswordRecovery(request: NextRequest) {
  function redirectTo(error?: "invalid" | "account") {
    const url = request.nextUrl.clone();
    url.pathname = "/reset-password";
    url.search = "";
    if (error) url.searchParams.set("error", error);
    return url;
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(redirectTo("invalid"));
  }

  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (!code && !(tokenHash && type === "recovery")) {
    return NextResponse.redirect(redirectTo("invalid"));
  }

  let location = redirectTo();
  let response = NextResponse.redirect(location);
  const { url, key } = supabaseEnv();
  const cookieName = authCookieName("public");
  const supabase = createServerClient(url, key, {
    cookieOptions: cookieName ? { name: cookieName } : undefined,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.redirect(location);
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  async function fail(error: "invalid" | "account", signOut: boolean) {
    location = redirectTo(error);
    if (signOut) {
      await supabase.auth.signOut();
      return response;
    }
    return NextResponse.redirect(location);
  }

  let userId: string | null = null;
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) return fail("invalid", false);
    const redirectType = (data as { redirectType?: string | null }).redirectType;
    if (redirectType !== "recovery") return fail("invalid", true);
    userId = data.user.id;
  } else {
    const verified = await supabase.auth.verifyOtp({
      type: "recovery",
      token_hash: tokenHash ?? "",
    });
    if (verified.error || !verified.data.user) return fail("invalid", false);
    userId = verified.data.user.id;
  }

  const { data: parent } = await supabase.from("parents").select("id").eq("id", userId).maybeSingle();
  if (!parent) return fail("account", true);
  return response;
}
