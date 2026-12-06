const productionOrigins = [
  "https://www.risingstartalentclub.com",
  "https://risingstartalentclub.com",
] as const;

function isLocalHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function originFromUrl(raw: string | null | undefined) {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    if (url.username || url.password) return null;
    const local = isLocalHost(url.hostname);
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && local) return url.origin;
    return null;
  } catch {
    return null;
  }
}

function requestOrigin(headerStore: Headers) {
  const host = (headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (!host || host.includes("/") || host.includes("@")) return null;

  const hostname = host.replace(/:\d+$/, "");
  const local = isLocalHost(hostname);
  const protoHeader = headerStore.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const protocol = local ? "http" : protoHeader === "http" ? "http" : "https";
  return `${protocol}://${host}`;
}

/**
 * Origin placed in a password-reset email. Only known site hosts and local
 * development are accepted, so a forged Host header cannot point the link at
 * another domain. A localhost env value never overrides a live request.
 */
export function passwordResetOrigin(headerStore: Headers) {
  const request = requestOrigin(headerStore);
  const requestLocal = Boolean(request && isLocalHost(new URL(request).hostname));
  const allowed = new Set<string>(productionOrigins);
  const configured = originFromUrl(process.env.SITE_URL);
  if (configured) allowed.add(configured);

  if (request && (allowed.has(request) || requestLocal)) return request;

  if (configured) {
    const configuredLocal = isLocalHost(new URL(configured).hostname);
    if (!configuredLocal || requestLocal) return configured;
  }

  return productionOrigins[0];
}
