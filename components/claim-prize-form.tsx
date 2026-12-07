"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { claimPrize, type ResultState } from "@/app/actions/results";
import { indianStates } from "@/lib/states";

const fieldClass = "rs-input";

export function ClaimPrizeForm({
  entryId,
  address,
  city,
  pincode,
  state,
}: {
  entryId: string;
  address: string;
  city: string;
  pincode: string;
  state: string;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState<ResultState, FormData>(claimPrize, null);
  const claimed = Boolean(address && city && pincode && state);

  useEffect(() => {
    if (result?.message) router.refresh();
  }, [result?.message, router]);

  return (
    <form action={action} className="rs-panel mt-space-sm gap-3 p-4 sm:p-6">
      <input type="hidden" name="entryId" value={entryId} />
      <p className="rs-step-title mb-0">Claim your prize</p>
      <label className="block">
        <span className="rs-label">Address</span>
        <input name="address" required defaultValue={address} maxLength={240} className={fieldClass} />
      </label>
      <div className="rs-row max-[380px]:grid-cols-1">
        <label className="block">
          <span className="rs-label">City</span>
          <input name="city" required defaultValue={city} maxLength={80} className={fieldClass} />
        </label>
        <label className="block">
          <span className="rs-label">PIN code</span>
          <input name="pincode" required defaultValue={pincode} inputMode="numeric" maxLength={6} className={fieldClass} />
        </label>
      </div>
      <label className="block">
        <span className="rs-label">State</span>
        <select name="state" required defaultValue={state} className={fieldClass}>
          <option value="">Choose a state</option>
          {indianStates.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      {result?.error ? <p className="rs-error">{result.error}</p> : null}
      {result?.message ? <p className="rs-success">{result.message}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="rs-btn"
      >
        {pending ? "Saving..." : claimed ? "Update prize details" : "Claim your prize"}
      </button>
    </form>
  );
}
