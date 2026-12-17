// Admin "Open account": while an admin looks at a parent's account, this cookie
// marks the session so the site can show a banner and switch off anything that
// would change the parent's data. It is a guard against accidents, not a lock:
// the cookie only ever removes abilities.
import { cookies } from "next/headers";

export const impersonationCookie = "rs-view-as";

export const impersonationBlockedMessage =
  "You are viewing this parent's account as an admin, so entries, payments and changes are switched off. Exit the admin view to make changes.";

/** The parent's name while an admin is viewing their account, otherwise null. */
export async function impersonatedName(): Promise<string | null> {
  const value = (await cookies()).get(impersonationCookie)?.value;
  if (!value) return null;
  try {
    return decodeURIComponent(value) || "this parent";
  } catch {
    return "this parent";
  }
}
