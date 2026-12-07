export const parentPanelPath = "/parent-panel";

export function parentEntryPath(slug: string) {
  return `${parentPanelPath}?enter=${encodeURIComponent(slug)}`;
}

/** Contests marked "Photo frame entry" in the admin desk open this page. */
export const myCulturePath = "/my-culture-my-pride";

export function participateHref(slug: string, signedIn: boolean, photoFrame = false) {
  const next = photoFrame ? myCulturePath : parentEntryPath(slug);
  return signedIn ? next : `/login?next=${encodeURIComponent(next)}`;
}
