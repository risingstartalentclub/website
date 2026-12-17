"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { saveChild, submitEntry } from "@/app/actions/entries";
import { entryPhotoBucket, entryPhotoFileName, entryPhotoPath } from "@/lib/entry-photos";
import { payEntryFee } from "@/lib/razorpay-checkout";
import { createClient } from "@/lib/supabase/client";
import { ageError, cityError, genderError, instagramError } from "@/lib/validation";

export type FrameChild = {
  id: string;
  fullName: string;
  age: number;
  gender: "boy" | "girl";
  city: string;
};

type FrameContest = {
  slug: string;
  title: string;
  feeAmount: number;
  deadline: string;
  participationMessage: string;
};

type Message = { text: string; kind: "" | "ok" | "err" };

type Success = {
  childName: string;
  code: string;
  /** Rupees paid in this visit; 0 when free or already registered. */
  paidAmount: number;
  alreadyRegistered: boolean;
  url: string;
  file: File;
};

const W = 1080;
const H = 1920;
const BOX = { x: 120, y: 520, w: 840, h: 980, r: 44 };
const C = { bg: "#FAF0E6", ink: "#1B2A5C", gold: "#B07A16", line: "#D9A441", red: "#8E1B1B", soft: "#4A5375" };

function rupees(amount: number) {
  return `₹${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

/** Saves the framed photo so the parent panel can download it again. Failures are ignored. */
async function storePhoto(file: File, contestSlug: string, participantId: string) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.storage
      .from(entryPhotoBucket)
      .upload(entryPhotoPath(user.id, contestSlug, participantId), file, { upsert: true, contentType: "image/png" });
  } catch {
    // The photo is already downloaded; storing it is only a convenience.
  }
}

function canShareFile(file: File) {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function MyCultureFrame({
  contest,
  savedChildren,
  registered: registeredList,
  fonts,
  startChildId = "",
  adminView = false,
}: {
  contest: FrameContest;
  savedChildren: FrameChild[];
  /** Children already entered in this contest, with their participant code ("" if none yet). */
  registered: { participantId: string; code: string }[];
  fonts: { title: string; body: string };
  /** Opened from the parent panel for an entry with no saved photo: start with this child picked. */
  startChildId?: string;
  /** An admin is viewing this parent's account: never overwrite the parent's saved poster. */
  adminView?: boolean;
}) {
  const startChild = savedChildren.find((child) => child.id === startChildId);
  const [children, setChildren] = useState(savedChildren);
  const [registered, setRegistered] = useState(
    () => new Map(registeredList.map((item) => [item.participantId, item.code])),
  );
  const [mode, setMode] = useState<"saved" | "new">(savedChildren.length > 0 ? "saved" : "new");
  const [pickedId, setPickedId] = useState(startChild?.id ?? savedChildren[0]?.id ?? "");
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState<"" | "boy" | "girl">("");
  const [city, setCity] = useState(startChild?.city ?? savedChildren[0]?.city ?? "");
  const [instagram, setInstagram] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<"" | "child" | "paying" | "saving">("");
  const [message, setMessage] = useState<Message>(() =>
    startChild
      ? {
          text: `Add ${startChild.fullName}'s photo below to make the poster. Your entry is already registered — tap Download and the poster is also saved to your parent panel.`,
          kind: "",
        }
      : { text: "", kind: "" },
  );
  const [finished, setFinished] = useState(false);
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  // Phones: the page scrolls over the preview until the parent taps "Move photo".
  const [adjusting, setAdjusting] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLImageElement | null>(null);
  const offset = useRef({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const zoomRef = useRef(1);

  const picked = mode === "saved" ? children.find((child) => child.id === pickedId) : undefined;
  const frameName = (picked ? picked.fullName : name).trim();
  const frameAge = picked ? String(picked.age) : age;
  const alreadyIn = Boolean(picked && registered.has(picked.id));
  const frameCode = picked ? (registered.get(picked.id) ?? "") : "";
  // The code drawn on the image. A ref, so a download right after saving uses the new code.
  const codeRef = useRef(frameCode);
  const paid = contest.feeAmount > 0;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const titleFont = fonts.title;
    const bodyFont = fonts.body;

    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };
    const corner = (x: number, y: number, sx: number, sy: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sx, sy);
      ctx.strokeStyle = "rgba(176,122,22,.35)";
      ctx.lineWidth = 3;
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, i * 38, 0, Math.PI / 2);
        ctx.stroke();
      }
      ctx.restore();
    };
    const fit = (text: string, weight: number, size: number, max: number) => {
      let s = size;
      ctx.font = `${weight} ${s}px ${bodyFont}`;
      while (ctx.measureText(text).width > max && s > 24) {
        s -= 2;
        ctx.font = `${weight} ${s}px ${bodyFont}`;
      }
      return s;
    };

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    corner(0, 0, 1, 1);
    corner(W, 0, -1, 1);
    corner(0, H - 30, 1, -1);
    corner(W, H - 30, -1, -1);

    const logo = logoRef.current;
    if (logo?.complete && logo.naturalWidth) {
      const lh = 190;
      const lw = (logo.naturalWidth * lh) / logo.naturalHeight;
      ctx.drawImage(logo, (W - lw) / 2, 60, lw, lh);
    }

    ctx.textBaseline = "alphabetic";
    ctx.font = `italic 800 92px ${titleFont}`;
    const a = "My Culture, ";
    const b = "My Pride";
    const wa = ctx.measureText(a).width;
    const wb = ctx.measureText(b).width;
    const sx = (W - wa - wb) / 2;
    ctx.textAlign = "left";
    ctx.fillStyle = C.ink;
    ctx.fillText(a, sx, 370);
    ctx.fillStyle = C.gold;
    ctx.fillText(b, sx + wa, 370);

    ctx.textAlign = "center";
    ctx.fillStyle = C.soft;
    ctx.font = `600 34px ${bodyFont}`;
    ctx.fillText("TRADITIONAL DRESS COMPETITION", W / 2, 440);

    ctx.save();
    rr(BOX.x - 14, BOX.y - 14, BOX.w + 28, BOX.h + 28, BOX.r + 12);
    ctx.fillStyle = C.line;
    ctx.fill();
    rr(BOX.x - 6, BOX.y - 6, BOX.w + 12, BOX.h + 12, BOX.r + 4);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.restore();

    ctx.save();
    rr(BOX.x, BOX.y, BOX.w, BOX.h, BOX.r);
    ctx.clip();
    if (photo) {
      const s = Math.max(BOX.w / photo.width, BOX.h / photo.height) * zoomRef.current;
      const dw = photo.width * s;
      const dh = photo.height * s;
      const maxX = (dw - BOX.w) / 2;
      const maxY = (dh - BOX.h) / 2;
      offset.current.x = Math.max(-maxX, Math.min(maxX, offset.current.x));
      offset.current.y = Math.max(-maxY, Math.min(maxY, offset.current.y));
      ctx.drawImage(
        photo,
        BOX.x + (BOX.w - dw) / 2 + offset.current.x,
        BOX.y + (BOX.h - dh) / 2 + offset.current.y,
        dw,
        dh,
      );
    } else {
      ctx.fillStyle = "#F3E6D2";
      ctx.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);
      ctx.fillStyle = C.soft;
      ctx.font = `500 40px ${bodyFont}`;
      ctx.fillText("Your child's photo", W / 2, BOX.y + BOX.h / 2 - 10);
      ctx.fillText("will appear here", W / 2, BOX.y + BOX.h / 2 + 46);
    }
    ctx.restore();

    const label = (frameName || "Your Child").slice(0, 24);
    const ns = fit(label, 700, 60, 700);
    const nw = Math.min(860, ctx.measureText(label).width + 120);
    rr((W - nw) / 2, BOX.y + BOX.h - 44, nw, 104, 52);
    ctx.fillStyle = C.red;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = C.line;
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${ns}px ${bodyFont}`;
    ctx.fillText(label, W / 2, BOX.y + BOX.h + 8 + ns * 0.35);

    const ageNumber = parseInt(frameAge, 10);
    const ageText = Number.isFinite(ageNumber) && frameAge !== "" ? `${ageNumber} ${ageNumber === 1 ? "Year" : "Years"}` : "";
    const meta = [ageText, city.trim().slice(0, 18)].filter(Boolean).join("  ·  ");
    const code = codeRef.current;
    if (code) {
      ctx.fillStyle = C.red;
      ctx.font = `700 44px ${bodyFont}`;
      ctx.fillText(`Participant Code: ${code}`, W / 2, 1630);
    } else {
      ctx.fillStyle = "rgba(74,83,117,.55)";
      ctx.font = `500 32px ${bodyFont}`;
      ctx.fillText("Participant code is given after registration", W / 2, 1626);
    }
    if (meta) {
      ctx.fillStyle = C.ink;
      ctx.font = `600 38px ${bodyFont}`;
      ctx.fillText(meta, W / 2, 1692);
    }
    ctx.fillStyle = C.soft;
    ctx.font = `500 30px ${bodyFont}`;
    ctx.fillText("Proud participant of Rising Star Talent Club", W / 2, 1748);
    ctx.fillStyle = C.ink;
    ctx.font = `700 44px ${bodyFont}`;
    ctx.fillText("@risingstartalentclub", W / 2, 1812);
    ctx.fillStyle = C.gold;
    ctx.font = `600 30px ${bodyFont}`;
    ctx.fillText("www.risingstartalentclub.com", W / 2, 1860);
    ["#F08A24", "#FFFFFF", "#138A36"].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, H - 30 + i * 10, W, 10);
    });
  }, [city, fonts.body, fonts.title, frameAge, frameName, photo]);

  const drawRef = useRef(draw);

  // Redraw whenever anything on the frame changes.
  useEffect(() => {
    codeRef.current = frameCode;
    drawRef.current = draw;
    draw();
  }, [draw, frameCode]);

  // Logo and web fonts arrive after the first paint; redraw when they do.
  useEffect(() => {
    const logo = new Image();
    logo.onload = () => drawRef.current();
    logo.src = "/my-culture/logo.png";
    logoRef.current = logo;
    if (document.fonts?.load) {
      Promise.all([
        document.fonts.load(`italic 800 92px ${fonts.title}`),
        document.fonts.load(`700 46px ${fonts.body}`),
        document.fonts.load(`600 34px ${fonts.body}`),
        document.fonts.load(`500 34px ${fonts.body}`),
      ])
        .then(() => drawRef.current())
        .catch(() => {});
    }
  }, [fonts.body, fonts.title]);

  // Mouse wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      // Let the page scroll; zoom only in Move mode or with a trackpad pinch (ctrlKey).
      if (!photo || (!adjusting && !event.ctrlKey)) return;
      event.preventDefault();
      const next = Math.max(1, Math.min(3, zoomRef.current - event.deltaY * 0.0015));
      zoomRef.current = next;
      setZoom(next);
      draw();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [adjusting, draw, photo]);

  // Free the framed image when the congratulations screen goes away.
  useEffect(() => {
    if (!success) return;
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    return () => URL.revokeObjectURL(success.url);
  }, [success]);

  function say(text: string, kind: Message["kind"] = "") {
    setMessage({ text, kind });
  }

  function loadPhoto(file: File | undefined) {
    if (!file || !file.type.startsWith("image/")) {
      say("Please choose a photo (JPG or PNG).", "err");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      offset.current = { x: 0, y: 0 };
      zoomRef.current = 1;
      setZoom(1);
      setPhoto(img);
      setShareFile(null);
      say("");
    };
    img.onerror = () => say("This photo could not be opened. Please try another photo.", "err");
    img.src = url;
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setOver(false);
    loadPhoto(event.dataTransfer.files[0]);
  }

  function pickChild(child: FrameChild) {
    setPickedId(child.id);
    setCity(child.city);
    setErrors({});
    setFinished(false);
    say("");
  }

  function validate() {
    const next: Record<string, string | undefined> =
      mode === "new"
        ? {
            name: name.trim().length < 2 ? "Enter your child's full name." : undefined,
            age: ageError(age) ?? undefined,
            gender: genderError(gender) ?? undefined,
            city: cityError(city, true) ?? undefined,
            instagram: instagramError(instagram) ?? undefined,
          }
        : {
            child: picked ? undefined : "Choose a child.",
            city: cityError(city, true) ?? undefined,
          };
    setErrors(next);
    return !Object.values(next).some(Boolean);
  }

  function saveFile(file: File, url: string) {
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /** Renders the framed PNG, downloads it, and returns it for the congratulations screen. */
  async function downloadPng(childName: string) {
    draw();
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) {
      say("The download did not work. Please try again.", "err");
      return null;
    }
    const file = new File([blob], entryPhotoFileName(childName), { type: "image/png" });
    const url = URL.createObjectURL(file);
    try {
      saveFile(file, url);
    } catch {
      // Some phones block a download that does not follow a tap; "Download again" still works.
    }
    setShareFile(canShareFile(file) ? file : null);
    return { file, url };
  }

  async function onDownload() {
    if (!photo) {
      say("Please upload a photo first.", "err");
      return;
    }
    if (!validate()) {
      say("Please check the details above.", "err");
      return;
    }

    if (alreadyIn && picked) {
      const png = await downloadPng(picked.fullName);
      if (png) {
        if (!adminView) void storePhoto(png.file, contest.slug, picked.id);
        say("");
        setAdjusting(false);
        setSuccess({
          childName: picked.fullName,
          code: registered.get(picked.id) ?? "",
          paidAmount: 0,
          alreadyRegistered: true,
          ...png,
        });
      }
      return;
    }

    // Save a new child first, so a problem with the details shows up before any payment.
    let target = picked ? { id: picked.id, fullName: picked.fullName } : null;
    if (!target) {
      setBusy("child");
      say("");
      const childForm = new FormData();
      childForm.set("fullName", name.trim());
      childForm.set("age", age.trim());
      childForm.set("gender", gender);
      childForm.set("instagramUrl", instagram.trim());
      childForm.set("city", city.trim());
      let saved: Awaited<ReturnType<typeof saveChild>> | null = null;
      try {
        saved = await saveChild(childForm);
      } catch {
        saved = null;
      }
      setBusy("");
      if (!saved || !saved.ok) {
        say(saved && !saved.ok ? saved.message : "The child could not be saved. Check your connection and try again.", "err");
        return;
      }
      const savedChild: FrameChild = {
        id: saved.participantId,
        fullName: saved.fullName,
        age: Number(age),
        gender: gender === "girl" ? "girl" : "boy",
        city: city.trim(),
      };
      setChildren((current) =>
        current.some((child) => child.id === savedChild.id) ? current : [...current, savedChild],
      );
      setPickedId(savedChild.id);
      setMode("saved");
      target = { id: savedChild.id, fullName: savedChild.fullName };
      if (registered.has(savedChild.id)) {
        say(`${savedChild.fullName} is already registered. Tap the button to download the photo.`, "err");
        return;
      }
    }

    let orderId = "";
    if (paid) {
      setBusy("paying");
      say("");
      const result = await payEntryFee({
        contestSlug: contest.slug,
        participantId: target.id,
        description: `${contest.title} entry fee`,
      });
      if (result.status !== "paid") {
        setBusy("");
        say(
          result.status === "cancelled" ? "Payment cancelled. The entry is not complete yet." : result.message,
          "err",
        );
        return;
      }
      orderId = result.orderId;
    }

    setBusy("saving");
    const form = new FormData();
    form.set("contestSlug", contest.slug);
    form.set("city", city.trim());
    if (orderId) form.set("paymentOrderId", orderId);
    form.set("participantId", target.id);

    let result: Awaited<ReturnType<typeof submitEntry>> = null;
    for (let attempt = 0; attempt < 2 && !result; attempt += 1) {
      try {
        result = await submitEntry(null, form);
      } catch {
        // Network drop, or the site was updated while this page was open. Try once more.
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    }
    if (!result) {
      setBusy("");
      say(
        orderId
          ? "Your payment is safe, but the entry was not saved yet. Reload this page and tap the button again — you will not be charged twice."
          : "The entry could not be saved. Reload this page and try again.",
        "err",
      );
      return;
    }
    setBusy("");

    const savedId = result?.participantId;
    const savedCode = result?.participantCode ?? "";
    const duplicate = !result?.ok && Boolean(savedId);
    if (!result?.ok && !duplicate) {
      say(result?.message ?? "The entry could not be saved. Please try again.", "err");
      return;
    }

    const childName = target.fullName;
    if (savedId) {
      setRegistered((current) => new Map(current).set(savedId, savedCode));
      codeRef.current = savedCode;
      setChildren((current) =>
        current.map((child) => (child.id === savedId ? { ...child, city: city.trim() } : child)),
      );
    }
    setFinished(true);
    const png = await downloadPng(childName);
    if (png) {
      if (savedId && !adminView) void storePhoto(png.file, contest.slug, savedId);
      say("");
      setAdjusting(false);
      setSuccess({
        childName,
        code: savedCode,
        paidAmount: duplicate ? 0 : orderId ? contest.feeAmount : 0,
        alreadyRegistered: duplicate,
        ...png,
      });
    } else {
      say(`${childName} is registered ✓ but the photo did not download. Tap the button to try again.`, "err");
    }
  }

  function anotherChild() {
    setSuccess(null);
    startAgain();
    setMode("new");
    setCity("");
  }

  async function onShare() {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile], title: "My Culture, My Pride" });
    } catch {
      // The parent closed the share sheet.
    }
  }

  function startAgain() {
    setSuccess(null);
    setAdjusting(false);
    setPhoto(null);
    if (fileRef.current) fileRef.current.value = "";
    offset.current = { x: 0, y: 0 };
    zoomRef.current = 1;
    setZoom(1);
    setName("");
    setAge("");
    setGender("");
    setInstagram("");
    setCity(children[0]?.city ?? "");
    setPickedId(children[0]?.id ?? "");
    setMode(children.length > 0 ? "saved" : "new");
    setErrors({});
    setFinished(false);
    setShareFile(null);
    say("");
  }

  const buttonLabel =
    busy === "child"
      ? "Saving child..."
      : busy === "paying"
      ? "Opening payment..."
      : busy === "saving"
        ? "Saving entry..."
        : alreadyIn
          ? "Download framed photo"
          : paid
            ? `Pay ${rupees(contest.feeAmount)} & download`
            : "Register & download";

  return (
    <div ref={topRef} className="scroll-mt-20">
    {success ? (
      <Congratulations
        success={success}
        contest={contest}
        titleFont={fonts.title}
        canShare={Boolean(shareFile)}
        onDownloadAgain={() => saveFile(success.file, success.url)}
        onShare={onShare}
        onChangePhoto={() => setSuccess(null)}
        onAnotherChild={anotherChild}
      />
    ) : null}
    <div
      hidden={Boolean(success)}
      className="mx-auto grid max-w-[1180px] grid-cols-1 gap-5 px-4 pt-4 pb-12 sm:px-[max(4vw,16px)] min-[860px]:grid-cols-[minmax(0,420px)_minmax(0,1fr)] min-[860px]:gap-x-7 min-[860px]:gap-y-0"
    >
      {/* Steps 1 and 2 */}
      <section
        className="rs-panel min-[860px]:col-start-1 min-[860px]:row-start-1 min-[860px]:rounded-b-none min-[860px]:border-b-0 min-[860px]:pb-2"
        aria-label="Child details and photo"
      >
        <div>
          <h2 className="rs-step-title">
            <span className="rs-num">1</span>Child details
          </h2>

          {mode === "saved" && children.length > 0 ? (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="rs-label !mt-0">Choose your child</legend>
                {children.map((child) => {
                  const selected = child.id === pickedId;
                  return (
                    <label key={child.id} className="rs-choice !flex-col !items-start !gap-0 text-left" data-selected={selected}>
                      <input
                        type="radio"
                        name="frame-child"
                        value={child.id}
                        checked={selected}
                        onChange={() => pickChild(child)}
                        className="sr-only"
                      />
                      <span>{child.fullName}</span>
                      <span className="text-xs font-medium opacity-80">
                        {registered.has(child.id)
                          ? `Registered ✓${registered.get(child.id) ? ` · ${registered.get(child.id)}` : ""}`
                          : `Age ${child.age}`}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              {errors.child ? <p className="rs-error">{errors.child}</p> : null}
              <label className="rs-label" htmlFor="mc-city">
                City
              </label>
              <input
                id="mc-city"
                type="text"
                className="rs-input"
                maxLength={60}
                placeholder="Bangalore"
                autoComplete="address-level2"
                value={city}
                aria-invalid={errors.city ? true : undefined}
                onChange={(event) => setCity(event.target.value)}
              />
              {errors.city ? <p className="rs-error">{errors.city}</p> : null}
              <button
                type="button"
                className="rs-btn rs-btn-ghost mt-3"
                onClick={() => {
                  setMode("new");
                  setCity("");
                  setErrors({});
                  setFinished(false);
                  say("");
                }}
              >
                Add a new child
              </button>
            </>
          ) : (
            <>
              <label className="rs-label" htmlFor="mc-name">
                Child&apos;s name
              </label>
              <input
                id="mc-name"
                type="text"
                className="rs-input"
                maxLength={120}
                placeholder="e.g. Aarav"
                autoComplete="off"
                value={name}
                aria-invalid={errors.name ? true : undefined}
                onChange={(event) => setName(event.target.value)}
              />
              {errors.name ? <p className="rs-error">{errors.name}</p> : null}
              <div className="rs-row">
                <div>
                  <label className="rs-label" htmlFor="mc-age">
                    Age
                  </label>
                  <input
                    id="mc-age"
                    type="number"
                    className="rs-input"
                    min={0}
                    max={21}
                    inputMode="numeric"
                    placeholder="6"
                    value={age}
                    aria-invalid={errors.age ? true : undefined}
                    onChange={(event) => setAge(event.target.value)}
                  />
                  {errors.age ? <p className="rs-error">{errors.age}</p> : null}
                </div>
                <div>
                  <label className="rs-label" htmlFor="mc-city">
                    City
                  </label>
                  <input
                    id="mc-city"
                    type="text"
                    className="rs-input"
                    maxLength={60}
                    placeholder="Bangalore"
                    autoComplete="address-level2"
                    value={city}
                    aria-invalid={errors.city ? true : undefined}
                    onChange={(event) => setCity(event.target.value)}
                  />
                  {errors.city ? <p className="rs-error">{errors.city}</p> : null}
                </div>
              </div>
              <fieldset>
                <legend className="rs-label">Boy or girl</legend>
                <div className="rs-row">
                  {(["boy", "girl"] as const).map((value) => (
                    <label key={value} className="rs-choice" data-selected={gender === value}>
                      <input
                        type="radio"
                        name="mc-gender"
                        value={value}
                        checked={gender === value}
                        onChange={() => setGender(value)}
                        className="sr-only"
                      />
                      {value === "boy" ? "Boy" : "Girl"}
                    </label>
                  ))}
                </div>
                {errors.gender ? <p className="rs-error">{errors.gender}</p> : null}
              </fieldset>
              <label className="rs-label" htmlFor="mc-instagram">
                Instagram profile link <span className="font-normal opacity-70">(optional)</span>
              </label>
              <input
                id="mc-instagram"
                type="url"
                className="rs-input"
                maxLength={300}
                placeholder="https://instagram.com/name"
                autoComplete="url"
                value={instagram}
                aria-invalid={errors.instagram ? true : undefined}
                onChange={(event) => setInstagram(event.target.value)}
              />
              {errors.instagram ? <p className="rs-error">{errors.instagram}</p> : null}
              {children.length > 0 ? (
                <button
                  type="button"
                  className="rs-btn rs-btn-ghost mt-3"
                  onClick={() => {
                    setMode("saved");
                    const first = children.find((child) => child.id === pickedId) ?? children[0];
                    if (first) pickChild(first);
                  }}
                >
                  Choose a saved child
                </button>
              ) : null}
            </>
          )}
        </div>

        <div>
          <h2 className="rs-step-title">
            <span className="rs-num">2</span>Upload photo
          </h2>
          <label
            className="rs-drop"
            data-over={over}
            htmlFor="mc-file"
            onDragEnter={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#B07A16" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 16V4" />
              <path d="M7 9l5-5 5 5" />
              <path d="M4 20h16" />
            </svg>
            <span>{photo ? "Photo added ✓ Tap to change" : "Tap to choose your child's photo"}</span>
            <small className="font-normal text-[color:var(--rs-soft)]">
              Traditional dress photo · JPG or PNG · an older photo is fine too
            </small>
            <input
              ref={fileRef}
              id="mc-file"
              type="file"
              accept="image/*"
              onChange={(event) => loadPhoto(event.target.files?.[0])}
            />
          </label>
          <div className="mt-2 flex items-center gap-3 text-sm text-[color:var(--rs-soft)]">
            <span>Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              disabled={!photo}
              aria-label="Zoom photo"
              className="h-11 flex-1 accent-[color:var(--rs-gold)]"
              onChange={(event) => {
                const next = parseFloat(event.target.value);
                zoomRef.current = next;
                setZoom(next);
                draw();
              }}
            />
          </div>
          <p className="rs-hint">
            To position the photo, tap <b>Move photo</b> under the preview and drag it. On a computer you can drag it
            straight away.
          </p>
        </div>
      </section>

      {/* Live preview */}
      <section
        className="flex flex-col items-center gap-2.5 min-[860px]:sticky min-[860px]:top-20 min-[860px]:col-start-2 min-[860px]:row-span-2 min-[860px]:row-start-1 min-[860px]:self-start"
        aria-label="Preview"
      >
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          role="img"
          aria-label="Framed photo preview"
          className={`aspect-[9/16] h-auto w-[min(100%,440px,calc(72dvh*9/16))] rounded-[18px] bg-[color:var(--rs-cream)] shadow-[0_18px_40px_-18px_rgba(27,42,92,.45)] transition-shadow ${
            adjusting ? "touch-none outline-4 outline-offset-4 outline-[color:var(--rs-gold)] outline-dashed" : "touch-pan-y"
          } ${photo ? "cursor-grab active:cursor-grabbing" : ""}`}
          onPointerDown={(event) => {
            if (!photo) return;
            // A finger scrolls the page unless the parent turned on Move photo.
            if (event.pointerType === "touch" && !adjusting) return;
            drag.current = { x: event.clientX, y: event.clientY };
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Some browsers refuse capture for synthetic or ended pointers; dragging still works.
            }
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const k = W / event.currentTarget.getBoundingClientRect().width;
            offset.current.x += (event.clientX - drag.current.x) * k;
            offset.current.y += (event.clientY - drag.current.y) * k;
            drag.current = { x: event.clientX, y: event.clientY };
            draw();
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        />
        {photo ? (
          <button
            type="button"
            className={`rs-btn rs-btn-ghost !min-h-11 w-auto px-6 !text-[15px] ${adjusting ? "!border-[color:var(--rs-gold)] !bg-[color:var(--rs-gold)] !text-white" : ""}`}
            aria-pressed={adjusting}
            onClick={() => setAdjusting((value) => !value)}
          >
            {adjusting ? "Done moving" : "Move photo"}
          </button>
        ) : null}
        <p className="m-0 text-center text-[13px] text-[color:var(--rs-soft)]">
          {adjusting ? "Drag the photo to position it, then tap Done moving." : "Instagram story size (1080 × 1920)"}
        </p>
      </section>

      {/* Step 3 */}
      <section
        className="rs-panel min-[860px]:col-start-1 min-[860px]:row-start-2 min-[860px]:rounded-t-none min-[860px]:border-t-0 min-[860px]:pt-2"
        aria-label="Register and download"
      >
        <div>
          <h2 className="rs-step-title">
            <span className="rs-num">3</span>
            {alreadyIn ? "Download" : paid ? "Pay & download" : "Register & download"}
          </h2>
          {paid && !alreadyIn ? (
            <p className="rs-hint !mt-0 mb-3">
              Entry fee {rupees(contest.feeAmount)} per child · UPI, cards, net banking via Razorpay.
            </p>
          ) : null}
          <button className="rs-btn" type="button" disabled={!photo || busy !== ""} onClick={onDownload}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12" />
              <path d="M7 10l5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
            {buttonLabel}
          </button>
          <p className={message.kind === "ok" ? "rs-success min-h-5" : message.kind === "err" ? "rs-error min-h-5" : "rs-hint min-h-5"} role="status">
            {message.text}
          </p>
          {shareFile ? (
            <button className="rs-btn rs-btn-ghost mt-1 mb-3" type="button" onClick={onShare}>
              Share to Instagram story
            </button>
          ) : null}
          <button className="rs-btn rs-btn-ghost" type="button" onClick={startAgain} disabled={busy !== ""}>
            Start again
          </button>
        </div>

        <div className="rs-note">
          <b>Next:</b> post the photo on your Instagram story, tag <b>@risingstartalentclub</b> and follow us.
          Your entry is complete only after you do this.
          {finished && contest.participationMessage ? (
            <p className="mt-2 whitespace-pre-wrap">{contest.participationMessage}</p>
          ) : null}
          {contest.deadline ? <p className="mt-2">Last date: <b>{contest.deadline}</b></p> : null}
        </div>
      </section>
    </div>
    </div>
  );
}

function Congratulations({
  success,
  contest,
  titleFont,
  canShare,
  onDownloadAgain,
  onShare,
  onChangePhoto,
  onAnotherChild,
}: {
  success: Success;
  contest: FrameContest;
  titleFont: string;
  canShare: boolean;
  onDownloadAgain: () => void;
  onShare: () => void;
  onChangePhoto: () => void;
  onAnotherChild: () => void;
}) {
  return (
    <section
      className="mx-auto grid max-w-[980px] grid-cols-1 items-start gap-5 px-4 pt-2 pb-12 sm:px-[max(4vw,16px)] md:grid-cols-[minmax(0,1fr)_minmax(0,340px)] md:gap-x-8"
      aria-labelledby="mc-congrats-title"
    >
      <div className="text-center md:col-span-2">
        <p className="text-4xl" aria-hidden="true">
          🎉
        </p>
        <h2
          id="mc-congrats-title"
          className="mt-1 text-[clamp(30px,5vw,44px)] leading-tight font-extrabold italic"
          style={{ fontFamily: titleFont }}
        >
          {success.alreadyRegistered ? "Your photo is ready!" : "Congratulations!"}
        </h2>
        <p className="mt-1 text-[color:var(--rs-soft)]">
          <b className="text-[color:var(--rs-ink)]">{success.childName}</b>
          {success.alreadyRegistered ? " is registered for " : " is now registered for "}
          <b className="text-[color:var(--rs-ink)]">{contest.title}</b>.
        </p>
      </div>

      <div className="rs-panel order-2 md:order-1">

        <div className="grid grid-cols-2 gap-3">
          {success.code ? (
            <div className="rounded-2xl bg-[color:var(--rs-ink)] px-4 py-3 text-white">
              <p className="text-xs tracking-wider uppercase opacity-75">Participant code</p>
              <p className="text-base font-bold whitespace-nowrap sm:text-xl">{success.code}</p>
            </div>
          ) : null}
          <div className="rounded-2xl bg-[color:var(--rs-tint)] px-4 py-3">
            <p className="text-xs tracking-wider text-[color:var(--rs-soft)] uppercase">
              {success.paidAmount > 0 ? "Payment received" : "Entry"}
            </p>
            <p className="text-lg font-bold text-[color:var(--rs-ink)] sm:text-2xl">
              {success.paidAmount > 0 ? `${rupees(success.paidAmount)} ✓` : success.alreadyRegistered ? "Registered ✓" : "Free ✓"}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <button type="button" className="rs-btn" onClick={onDownloadAgain}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12" />
              <path d="M7 10l5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
            Download again
          </button>
          {canShare ? (
            <button type="button" className="rs-btn rs-btn-ghost" onClick={onShare}>
              Share to Instagram story
            </button>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button type="button" className="rs-btn rs-btn-ghost" onClick={onChangePhoto}>
              Change photo
            </button>
            <button type="button" className="rs-btn rs-btn-ghost" onClick={onAnotherChild}>
              Add another child
            </button>
          </div>
          <a href="/parent-panel?view=participated" className="text-center text-sm font-semibold text-[color:var(--rs-gold)] underline underline-offset-4">
            See all my entries
          </a>
        </div>

        <div className="rs-note">
          <b>Next:</b> post the photo on your Instagram story, tag <b>@risingstartalentclub</b> and follow us. Your entry is
          complete only after you do this.
          {contest.participationMessage ? <p className="mt-2 whitespace-pre-wrap">{contest.participationMessage}</p> : null}
        </div>
      </div>

      <figure className="order-1 m-0 flex flex-col items-center gap-2 md:order-2">
        <img
          src={success.url}
          alt={`Framed photo of ${success.childName}`}
          className="aspect-[9/16] w-[min(52vw,240px)] rounded-[18px] shadow-[0_18px_40px_-18px_rgba(27,42,92,.45)] md:w-full"
        />
        <figcaption className="text-center text-[13px] text-[color:var(--rs-soft)]">Saved to your downloads</figcaption>
      </figure>
    </section>
  );
}
