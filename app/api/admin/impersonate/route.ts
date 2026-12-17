import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { impersonationCookie } from "@/lib/impersonation";
import { isSupabaseConfigured, supabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service";
import { authCookieName } from "@/lib/supabase/session-cookie";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(message: string, status: number) {
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open account</title>
<body style="font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;line-height:1.5">
<h1 style="font-size:20px">Could not open the account</h1><p>${message}</p><p><a href="/admin?section=users">Back to the Parent List</a></p></body>`;
  return new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/**
 * Admin only. Signs the admin in as one parent (in the parent's cookie, leaving the admin
 * login untouched), records it, and marks the session so the site shows the admin banner.
 */
export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) {
    return page("SUPABASE_SERVICE_ROLE_KEY is not set on this server.", 503);
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return page("This request came from another site.", 403);

  // 1. The caller must be a signed-in admin.
  const adminClient = await createClient("admin");
  const {
    data: { user: admin },
  } = await adminClient.auth.getUser();
  if (!admin) return page("Log in with an admin account first.", 401);
  const { data: adminRow } = await adminClient.from("admins").select("id").eq("id", admin.id).maybeSingle();
  if (!adminRow) return page("Only an admin can open a parent account.", 403);

  // 2. The target must be a parent, never another admin.
  const parentId = String((await request.formData()).get("parent") ?? "");
  if (!uuidPattern.test(parentId)) return page("Choose a parent from the list.", 400);
  const service = createServiceClient();
  const [{ data: parent, error: parentError }, { data: isStaff }] = await Promise.all([
    service.from("parents").select("id, email, full_name").eq("id", parentId).maybeSingle(),
    service.from("admins").select("id").eq("id", parentId).maybeSingle(),
  ]);
  if (parentError) {
    console.error("Open account: could not read parent", parentError.code, parentError.message);
    return page("Run supabase/16-admin-impersonation-log.sql in the Supabase SQL editor first.", 500);
  }
  if (!parent || typeof parent.email !== "string" || isStaff) return page("That is not a parent account.", 404);

  // 3. Record it first. If the record cannot be saved, nothing is opened.
  const { error: logError } = await service.from("admin_impersonation_log").insert({
    admin_id: admin.id,
    admin_email: admin.email ?? null,
    parent_id: parent.id,
    parent_email: parent.email,
  });
  if (logError) {
    console.error("Open account: could not write the log", logError.code, logError.message);
    return page("The access log could not be saved. Run supabase/16-admin-impersonation-log.sql in the Supabase SQL editor first.", 500);
  }

  // 4. A one-time sign-in token for that parent. No email is sent and no password is needed.
  const { data: link, error: linkError } = await service.auth.admin.generateLink({
    type: "magiclink",
    email: parent.email,
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error("Open account: generateLink failed", linkError?.message);
    return page("Could not create a sign-in for this parent.", 500);
  }

  // 5. Sign in as the parent, writing the session straight into this response's cookies.
  const response = NextResponse.redirect(new URL("/parent-panel", request.url), 303);
  const { url, key } = supabaseEnv();
  const name = authCookieName("public");
  const parentClient = createServerClient(url, key, {
    cookieOptions: name ? { name } : undefined,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name: cookieName, value, options }) => response.cookies.set(cookieName, value, options));
      },
    },
  });
  const { error: verifyError } = await parentClient.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (verifyError) {
    console.error("Open account: verifyOtp failed", verifyError.message);
    return page("Could not sign in as this parent.", 500);
  }

  response.cookies.set(impersonationCookie, encodeURIComponent(parent.full_name || parent.email), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 2 * 60 * 60,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
