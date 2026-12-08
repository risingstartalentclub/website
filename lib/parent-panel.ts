export const parentPanelPath = "/parent-panel";

export function parentEntryPath(slug: string) {
  return `${parentPanelPath}?enter=${encodeURIComponent(slug)}`;
}

/** Where Participate goes: the contest's own entry page, or the standard entry form. */
export function contestEntryPath(slug: string, entryPage?: string) {
  return entryPage ? entryPage : parentEntryPath(slug);
}

export function participateHref(slug: string, signedIn: boolean, entryPage?: string) {
  const next = contestEntryPath(slug, entryPage);
  return signedIn ? next : `/login?next=${encodeURIComponent(next)}`;
}
