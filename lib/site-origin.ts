const productionOrigins = [
  "https://www.risingstartalentclub.com",
  "https://risingstartalentclub.com",
];

function configuredOrigin() {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return url.origin;
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol === "http:" && local) return url.origin;
    return null;
  } catch {
    return null;
  }
}

/**
 * Origin placed in a password-reset email. Only known site hosts are accepted,
 * so a forged Host header cannot point the link at another domain.
 */
export function passwordResetOrigin(headerStore: Headers) {
  const configured = configuredOrigin();
  const host = (headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  const local = Boolean(host && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host));
  const candidate = host && !host.includes("/") && !host.includes("@")
    ? `${local ? "http" : "https"}://${host}`
    : "";

  const allowed = new Set(productionOrigins);
  if (configured) allowed.add(configured);
  if (candidate && (allowed.has(candidate) || local)) return candidate;
  return configured ?? productionOrigins[0];
}
