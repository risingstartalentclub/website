// Custom contest entry pages built in this app. An admin links a contest to one
// of these in the admin desk; the link is stored in contests.entry_page.
// When you build a new contest page, add it here so admins can choose it.

export type EntryPage = { path: string; label: string };

export const entryPages: EntryPage[] = [
  { path: "/my-culture-my-pride", label: "My Culture, My Pride (photo frame + download)" },
];

export function isEntryPage(path: string) {
  return entryPages.some((page) => page.path === path);
}
