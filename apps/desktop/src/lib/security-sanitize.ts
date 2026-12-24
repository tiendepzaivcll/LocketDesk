const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_RGB_COLOR_RE =
  /^rgba?\(\s*(?:\d{1,3})\s*,\s*(?:\d{1,3})\s*,\s*(?:\d{1,3})(?:\s*,\s*(?:0|1(?:\.0+)?|0?\.\d+))?\s*\)$/;

const TRUSTED_MEDIA_EXACT_HOSTS = new Set([
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
  "locketcamera.com",
  "www.locketcamera.com",
  "api.locketcamera.com",
  "lh3.googleusercontent.com",
  "i.scdn.co",
]);

/**
 * Validates a CSS color string from untrusted remote overlay data.
 * Rejects CSS `url(...)`, `var(...)`, semicolons, and any non-color syntax to prevent
 * CSS tracking pixels and style injection.
 */
export function sanitizeSafeCssColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 48) return null;
  if (SAFE_HEX_COLOR_RE.test(trimmed) || SAFE_RGB_COLOR_RE.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Validates that a media URL is a safe HTTPS URL on trusted Locket/Firebase/Google/Music CDNs
 * (or a local `blob:` URL when explicitly permitted), preventing IP-leaking tracking pixels,
 * mixed-content HTTP, and dangerous URI schemes (`javascript:`, `file:`, `data:`).
 */
export function sanitizeTrustedMediaUrl(
  raw: unknown,
  options: { allowBlob?: boolean } = {},
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (options.allowBlob && trimmed.startsWith("blob:")) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;

  const host = parsed.hostname.toLowerCase();
  const trusted =
    TRUSTED_MEDIA_EXACT_HOSTS.has(host) ||
    host.endsWith(".googleusercontent.com") ||
    host.endsWith(".locketcamera.com") ||
    host.endsWith(".mzstatic.com");

  return trusted ? parsed.toString() : null;
}
