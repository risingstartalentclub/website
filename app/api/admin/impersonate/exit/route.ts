import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { impersonationCookie } from "@/lib/impersonation";
import { isSupabaseConfigured, supabaseEnv } from "@/lib/supabase/env";
import { authCookieName } from "@/lib/supabase/session-cookie";

/**
 * Ends the admin's view of a parent account. It signs out this browser only
 * (scope "local"), so the parent's own phone and other devices stay logged in.
 */
export async function POST(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/admin?section=users", request.url), 303);
  response.headers.set("Cache-Control", "no-store");

  if (isSupabaseConfigured()) {
    const { url, key } = supabaseEnv();
    const name = authCookieName("public");
    const supabase = createServerClient(url, key, {
      cookieOptions: name ? { name } : undefined,
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name: cookieName, value, options }) => response.cookies.set(cookieName, value, options));
        },
      },
    });
    await supabase.auth.signOut({ scope: "local" });
  }
  response.cookies.set(impersonationCookie, "", { path: "/", maxAge: 0 });
  return response;
}
