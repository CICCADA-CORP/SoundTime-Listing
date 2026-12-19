export const MAX_NODE_COUNTER = 1_000_000_000;

const IPV4_HOST_PATTERN =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]?\d)$/;

export const API_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function safeCounter(value, fallback = 0) {
  if (typeof value === "string" && !/^(0|[1-9]\d*)$/.test(value)) return fallback;
  if (typeof value !== "number" && typeof value !== "string") return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 && number <= MAX_NODE_COUNTER
    ? number
    : fallback;
}

/** Return a JSON API response with the common API headers. */
export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...API_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

/**
 * Read a request or response body as text, returning null if it exceeds maxBytes.
 * The stream is always measured rather than trusting the Content-Length header.
 */
export async function readBodyLimited(request, maxBytes) {
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // The oversized result is still rejected if stream cancellation fails.
        }
        return null;
      }

      text += decoder.decode(value, { stream: true });
    }

    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

/** Keep the same domain cleanup as the original Express service. */
export function cleanDomain(domain) {
  return domain.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** Split a hostname/IPv4 domain on its last colon, preserving an optional port. */
export function splitDomainPort(domain) {
  const separator = domain.lastIndexOf(":");
  if (separator === -1) return { host: domain, port: null };

  return {
    host: domain.slice(0, separator),
    port: domain.slice(separator + 1),
  };
}

/** Map an IPv4 literal to sslip.io for outbound fetches, preserving its port. */
export function fetchHost(domain) {
  const { host, port } = splitDomainPort(domain);
  if (!IPV4_HOST_PATTERN.test(host)) return domain;

  const mappedHost = `${host.split(".").join("-")}.sslip.io`;
  return port === null ? mappedHost : `${mappedHost}:${port}`;
}

/** Validate a DNS hostname (or numeric IPv4 hostname) with an optional port. */
export function isValidDomain(domain) {
  if (typeof domain !== "string" || domain.length === 0 || domain !== domain.trim()) {
    return false;
  }

  const { host, port } = splitDomainPort(domain);
  if (host.length === 0 || host.length > 253) return false;

  if (port !== null) {
    if (!/^\d{1,5}$/.test(port)) return false;
    const portNumber = Number(port);
    if (String(portNumber) !== port || portNumber < 1 || portNumber > 65535) return false;
  }

  // A four-octet numeric host is an IPv4 literal, so every octet must be valid.
  if (/^\d+(?:\.\d+){3}$/.test(host) && !IPV4_HOST_PATTERN.test(host)) return false;

  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
    host,
  );
}

/** Truncate text at the API boundary instead of rejecting oversized values. */
export function truncate(value, maxLength) {
  return typeof value === "string" ? value.slice(0, maxLength) : value;
}

/** Generate a 32-byte random token encoded as 64 lowercase hex characters. */
export function generateToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
