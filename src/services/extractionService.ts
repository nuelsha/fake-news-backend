import * as cheerio from "cheerio"
import { BadRequestError } from "../lib/errors"
import { canonicalizeUrl, domainOf, normalizeWhitespace, truncate } from "../lib/text"

const FETCH_TIMEOUT_MS = 15_000
const MAX_BYTES = 5 * 1024 * 1024
const USER_AGENT = "fake-news-backend/2.0 (+article-analysis)"

export interface ExtractedArticle {
  url: string
  canonicalUrl: string
  domain: string
  title: string
  body: string
  excerpt: string
  author?: string
  publishedAt?: Date
  language: string
}

/**
 * Blocks requests to private address space. Without this, submitting a URL is a
 * server-side request forgery primitive pointed at anything on the host's network.
 */
function assertPublicUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BadRequestError("That is not a valid URL")
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BadRequestError("Only http and https URLs can be analysed")
  }

  const host = url.hostname.toLowerCase()
  const isPrivate =
    host === "localhost" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "[::1]" ||
    host.startsWith("[fc") ||
    host.startsWith("[fd")

  if (isPrivate) throw new BadRequestError("That URL points at a private network address")

  return url
}

/** Fetches a page and pulls out the readable article. */
export async function extractFromUrl(rawUrl: string): Promise<ExtractedArticle> {
  const url = assertPublicUrl(rawUrl)

  let response: Response
  try {
    response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch (error) {
    throw new BadRequestError(
      `Could not fetch that URL: ${error instanceof Error ? error.message : "request failed"}`,
    )
  }

  if (!response.ok) throw new BadRequestError(`The page responded with HTTP ${response.status}`)

  const contentType = response.headers.get("content-type") ?? ""
  if (!contentType.includes("html")) {
    throw new BadRequestError(`Expected an HTML page but got ${contentType || "an unknown content type"}`)
  }

  const html = truncate(await response.text(), MAX_BYTES)
  return parseHtml(html, response.url || url.toString())
}

/** Separated from the fetch so it can be unit-tested without a network. */
export function parseHtml(html: string, sourceUrl: string): ExtractedArticle {
  const $ = cheerio.load(html)

  $("script, style, noscript, iframe, nav, header, footer, aside, form").remove()

  const meta = (selector: string) => $(selector).attr("content")?.trim() || undefined

  const title =
    meta('meta[property="og:title"]') ||
    meta('meta[name="twitter:title"]') ||
    normalizeWhitespace($("h1").first().text()) ||
    normalizeWhitespace($("title").first().text()) ||
    "Untitled"

  // Prefer semantic containers; fall back to the whole body for pages without them.
  const container = ["article", '[itemprop="articleBody"]', "main", ".post-content", "#content"]
    .map((selector) => $(selector).first())
    .find((element) => element.length > 0 && element.text().trim().length > 200)

  const paragraphs = (container ?? $("body"))
    .find("p")
    .map((_index, element) => normalizeWhitespace($(element).text()))
    .get()
    .filter((text) => text.length > 40)

  const body = paragraphs.join("\n\n") || normalizeWhitespace((container ?? $("body")).text())

  if (body.trim().length < 100) {
    throw new BadRequestError(
      "Could not find readable article text at that URL. Submit the text directly instead.",
    )
  }

  const publishedRaw =
    meta('meta[property="article:published_time"]') ||
    meta('meta[name="pubdate"]') ||
    $("time[datetime]").first().attr("datetime")
  const publishedAt = publishedRaw ? new Date(publishedRaw) : undefined

  const canonical = $('link[rel="canonical"]').attr("href") || sourceUrl

  return {
    url: sourceUrl,
    canonicalUrl: safeCanonical(canonical, sourceUrl),
    domain: domainOf(sourceUrl),
    title: truncate(title, 300),
    body: truncate(body, 200_000),
    excerpt: truncate(meta('meta[name="description"]') || body, 500),
    author:
      meta('meta[name="author"]') || normalizeWhitespace($('[rel="author"]').first().text()) || undefined,
    publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : undefined,
    language: ($("html").attr("lang") || "en").slice(0, 12),
  }
}

function safeCanonical(candidate: string, fallback: string): string {
  try {
    return canonicalizeUrl(new URL(candidate, fallback).toString())
  } catch {
    return fallback
  }
}
