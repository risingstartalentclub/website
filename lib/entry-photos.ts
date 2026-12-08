/** Private Supabase Storage bucket from supabase/14-entry-photos.sql. */
export const entryPhotoBucket = "entry-photos";

/** Where an entry's framed photo is stored. The first folder must be the parent's user id. */
export function entryPhotoPath(userId: string, contestSlug: string, participantId: string) {
  return `${userId}/${contestSlug}/${participantId}.png`;
}

export function entryPhotoFileName(childName: string) {
  const slug = childName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `rising-star-${slug || "entry"}.png`;
}
