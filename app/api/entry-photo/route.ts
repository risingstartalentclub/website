import { entryPhotoBucket, entryPhotoFileName, entryPhotoPath } from "@/lib/entry-photos";
import { getContests } from "@/lib/get-contests";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(request: Request, path: string) {
  return Response.redirect(new URL(path, request.url), 303);
}

/** Downloads the framed photo saved for one of the signed-in parent's entries. */
export async function GET(request: Request) {
  const entryId = new URL(request.url).searchParams.get("entry") ?? "";
  if (!isSupabaseConfigured() || !idPattern.test(entryId)) return back(request, "/parent-panel?view=participated");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return back(request, "/login?next=%2Fparent-panel%3Fview%3Dparticipated");

  const { data: entry } = await supabase
    .from("entries")
    .select("participant_id, participant_name, contest_slug, user_id")
    .eq("id", entryId)
    .maybeSingle();
  if (!entry || entry.user_id !== user.id || !entry.participant_id) {
    return back(request, "/parent-panel?view=participated");
  }

  const { data: photo } = await supabase.storage
    .from(entryPhotoBucket)
    .download(entryPhotoPath(user.id, entry.contest_slug, entry.participant_id));
  if (photo) {
    const name = entryPhotoFileName(entry.participant_name);
    return new Response(photo, {
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  // No saved photo (entered before photos were stored): make it again on the contest's page.
  const contests = await getContests();
  const page = contests.find((contest) => contest.slug === entry.contest_slug)?.entryPage;
  return back(request, page ? `${page}?child=${entry.participant_id}` : "/parent-panel?view=participated");
}
