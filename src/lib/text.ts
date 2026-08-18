import { createHash } from "node:crypto"

export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim()
}

/** Stable identity for a piece of content, so identical submissions reuse one analysis. */
export function contentHash(...parts: string[]): string {
  return createHash("sha256").update(parts.map(normalizeWhitespace).join(" ")).digest("hex")
}

/**
 * Normalized claim identity used for deduplication: lowercased, punctuation stripped,
 * so "The vaccine causes autism." and "the vaccine causes autism" collapse to one claim.
 */
export function claimFingerprint(text: string): string {
  const normalized = normalizeWhitespace(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
  return createHash("sha256").update(normalized).digest("hex")
}

/** Escapes a user string so it is a literal inside a RegExp, preventing ReDoS via $regex. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 3)}...`
}

/** Host portion of a URL, used as the Source key. Returns "" for unparseable input. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase()
  } catch {
    return ""
  }
}

/**
 * Strips tracking parameters and fragments so the same article shared from two places
 * resolves to one canonical URL (and therefore one analysis).
 */
const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_[ce]id$|igshid$|ref$|ref_src$|s$)/i

export function canonicalizeUrl(raw: string): string {
  const url = new URL(raw)
  url.hash = ""
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "")
  }
  return url.toString()
}
