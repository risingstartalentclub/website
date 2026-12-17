import { impersonatedName } from "@/lib/impersonation";

/** Shown on every public page while an admin is viewing a parent's account. */
export async function ImpersonationBanner() {
  const name = await impersonatedName();
  if (!name) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-3 z-[70] mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-[#1B2A5C] px-4 py-3 text-sm text-white shadow-[0_10px_30px_-8px_rgba(0,0,0,.5)] ring-2 ring-[#B07A16]"
    >
      <p className="min-w-0 flex-1 leading-snug">
        <b className="block text-[#F5D590]">Admin view</b>
        You are viewing <b className="break-words">{name}</b>&apos;s account. Entries, payments and saved posters are
        switched off.
      </p>
      <form method="post" action="/api/admin/impersonate/exit" className="flex-none">
        <button type="submit" className="rounded-full bg-white px-4 py-2 font-bold whitespace-nowrap text-[#1B2A5C]">
          Exit
        </button>
      </form>
    </div>
  );
}
