import type { Types } from "mongoose"
import { ConflictError, NotFoundError } from "../lib/errors"
import { logger } from "../lib/logger"
import { canonicalizeUrl, contentHash, domainOf, truncate } from "../lib/text"
import { Article, Claim, Evidence, Verdict, type IArticle } from "../models"
import { enqueueAnalysis } from "../queue/analysisQueue"
import { extractFromUrl } from "./extractionService"
import { upsertSourceForUrl } from "./sourceService"

export interface SubmitResult {
  article: IArticle
  /** False when an identical article already existed and its analysis was reused. */
  created: boolean
}

/**
 * Submitting is deliberately cheap: fetch, store, queue, return. The caller gets an
 * id immediately and polls for the verdict, because the analysis itself takes far
 * longer than any reasonable HTTP timeout.
 */
export async function submitByUrl(rawUrl: string, submittedBy: Types.ObjectId): Promise<SubmitResult> {
  const canonical = canonicalizeUrl(rawUrl)

  const existing = await Article.findOne({ canonicalUrl: canonical })
  if (existing) return { article: existing, created: false }

  const extracted = await extractFromUrl(rawUrl)
  const hash = contentHash(extracted.title, extracted.body)

  const byContent = await Article.findOne({ contentHash: hash })
  if (byContent) return { article: byContent, created: false }

  const source = await upsertSourceForUrl(extracted.url)

  const article = await Article.create({
    url: extracted.url,
    canonicalUrl: extracted.canonicalUrl,
    title: extracted.title,
    body: extracted.body,
    excerpt: extracted.excerpt,
    author: extracted.author,
    language: extracted.language,
    publishedAt: extracted.publishedAt,
    domain: extracted.domain || domainOf(extracted.url),
    source: source?._id,
    submittedBy,
    contentHash: hash,
    status: "pending",
  })

  await enqueueAnalysis(String(article._id))
  logger.info({ articleId: String(article._id), domain: article.domain }, "Article submitted by URL")

  return { article, created: true }
}

/** For pasted text, screenshots transcribed by hand, and anything without a URL. */
export async function submitByText(
  input: { title: string; body: string; url?: string; publishedAt?: Date },
  submittedBy: Types.ObjectId,
): Promise<SubmitResult> {
  const hash = contentHash(input.title, input.body)

  const existing = await Article.findOne({ contentHash: hash })
  if (existing) return { article: existing, created: false }

  const source = input.url ? await upsertSourceForUrl(input.url) : null

  const article = await Article.create({
    title: input.title,
    body: input.body,
    excerpt: truncate(input.body, 500),
    url: input.url,
    canonicalUrl: input.url ? canonicalizeUrl(input.url) : undefined,
    domain: input.url ? domainOf(input.url) : undefined,
    source: source?._id,
    publishedAt: input.publishedAt,
    submittedBy,
    contentHash: hash,
    status: "pending",
  })

  await enqueueAnalysis(String(article._id))
  logger.info({ articleId: String(article._id) }, "Article submitted as text")

  return { article, created: true }
}

/** The full report: the article, every claim, its current verdict, and the evidence. */
export async function getArticleReport(articleId: string) {
  const article = await Article.findById(articleId)
    .populate("submittedBy", "username")
    .populate("source", "domain name credibilityScore bias")
    .lean()

  if (!article) throw new NotFoundError("Article")

  const claims = await Claim.find({ article: article._id }).sort({ createdAt: 1 }).lean()
  const verdictIds = claims.map((claim) => claim.currentVerdict).filter(Boolean) as Types.ObjectId[]

  const [verdicts, evidence] = await Promise.all([
    Verdict.find({ _id: { $in: verdictIds } }).lean(),
    Evidence.find({ verdict: { $in: verdictIds } }).lean(),
  ])

  const verdictById = new Map(verdicts.map((verdict) => [String(verdict._id), verdict]))
  const evidenceByVerdict = new Map<string, typeof evidence>()
  for (const item of evidence) {
    const key = String(item.verdict)
    evidenceByVerdict.set(key, [...(evidenceByVerdict.get(key) ?? []), item])
  }

  return {
    article,
    claims: claims.map((claim) => {
      const verdict = claim.currentVerdict ? verdictById.get(String(claim.currentVerdict)) : undefined
      return {
        ...claim,
        verdict: verdict ? { ...verdict, evidence: evidenceByVerdict.get(String(verdict._id)) ?? [] } : null,
      }
    }),
  }
}

/** Re-runs the pipeline, e.g. after a prompt change. Analysed articles are not free. */
export async function requestReanalysis(articleId: string): Promise<void> {
  const article = await Article.findById(articleId)
  if (!article) throw new NotFoundError("Article")
  if (article.status === "extracting" || article.status === "verifying") {
    throw new ConflictError("This article is already being analysed")
  }

  await Article.updateOne(
    { _id: article._id },
    { $set: { status: "pending" }, $unset: { "analysis.error": "" } },
  )
  await enqueueAnalysis(String(article._id))
}
