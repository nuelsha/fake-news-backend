import type { Types } from "mongoose"
import { config } from "../config"
import { logger } from "../lib/logger"
import { claimFingerprint } from "../lib/text"
import {
  Article,
  Claim,
  Evidence,
  Verdict,
  type IArticle,
  type IManipulationFlag,
  type VerdictLabel,
} from "../models"
import { ModelRefusalError, EMPTY_USAGE, addUsage, type Usage } from "./ai/client"
import { detectManipulationSafe, extractClaims, verifyClaim } from "./ai/analyzer"
import { LOW_CONFIDENCE_THRESHOLD, scoreArticle } from "./scoring"
import { recordArticleOutcome, upsertSourceForUrl } from "./sourceService"
import { emit } from "./webhookService"

/**
 * A cached verdict older than this is re-checked. Facts change, and a verdict from
 * six months ago about an unfolding story is not evidence of anything today.
 */
const VERDICT_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** Only checkable assertions are worth spending a verification call on. */
const VERIFIABLE = new Set(["factual"])

export interface AnalysisOutcome {
  articleId: string
  status: IArticle["status"]
  claimCount: number
  credibilityScore: number | null
  usage: Usage
}

/**
 * Runs the full pipeline for one article: extract claims, verify each one against
 * retrieved evidence, flag manipulation, then score the whole.
 *
 * Every step writes its result as it completes, so a failure halfway through leaves
 * the claims and verdicts already produced rather than discarding the work.
 */
export async function analyzeArticle(articleId: string): Promise<AnalysisOutcome> {
  const startedAt = Date.now()
  const article = await Article.findById(articleId)
  if (!article) throw new Error(`Article ${articleId} not found`)

  let usage = EMPTY_USAGE

  try {
    await Article.updateOne({ _id: article._id }, { $set: { status: "extracting" } })

    const extraction = await extractClaims(article.title, article.body)
    usage = addUsage(usage, extraction.usage)

    const claimIds = await persistClaims(article._id, extraction.data.claims)
    await Article.updateOne(
      { _id: article._id },
      { $set: { status: "verifying", "analysis.claimCount": claimIds.length } },
    )

    const verdicts: Array<{ label: VerdictLabel; confidence: number }> = []

    // Sequential on purpose: each verdict runs several web searches, and firing them
    // all at once is the fastest way to hit a rate limit mid-analysis.
    for (const { id, text, checkable } of claimIds) {
      if (!checkable) continue
      const result = await verifyOneClaim(article, id, text)
      if (result) {
        verdicts.push({ label: result.label, confidence: result.confidence })
        usage = addUsage(usage, result.usage)
      }
    }

    const manipulation = await detectManipulationSafe(article.title, article.body)
    if (manipulation) usage = addUsage(usage, manipulation.usage)

    const flags: IManipulationFlag[] = (manipulation?.data.flags ?? []).map((flag) => ({
      technique: flag.technique,
      severity: flag.severity,
      explanation: flag.explanation,
      ...(flag.excerpt ? { excerpt: flag.excerpt } : {}),
    }))

    const source = article.source ? await upsertSourceForUrl(article.url ?? "") : null
    const credibilityScore = scoreArticle({
      verdicts,
      manipulationFlags: flags,
      sourceCredibility: source?.credibilityScore,
    })

    await Article.updateOne(
      { _id: article._id },
      {
        $set: {
          status: "analyzed",
          "analysis.credibilityScore": credibilityScore ?? undefined,
          "analysis.summary": summarize(verdicts, flags.length),
          "analysis.manipulationFlags": flags,
          "analysis.claimCount": claimIds.length,
          "analysis.model": config.AI_MODEL,
          "analysis.promptVersion": config.AI_PROMPT_VERSION,
          "analysis.analyzedAt": new Date(),
          "analysis.durationMs": Date.now() - startedAt,
          "analysis.inputTokens": usage.inputTokens,
          "analysis.outputTokens": usage.outputTokens,
          "analysis.estimatedCostUsd": usage.estimatedCostUsd,
        },
        $unset: { "analysis.error": "" },
      },
    )

    if (article.source) {
      await recordArticleOutcome(
        article.source,
        verdicts.map((verdict) => verdict.label),
        credibilityScore,
      )
    }

    await emit("analysis.completed", {
      articleId: String(article._id),
      credibilityScore,
      claimCount: claimIds.length,
      manipulationFlags: flags.length,
    })

    logger.info(
      {
        articleId: String(article._id),
        claims: claimIds.length,
        credibilityScore,
        durationMs: Date.now() - startedAt,
      },
      "Analysis completed",
    )

    return {
      articleId: String(article._id),
      status: "analyzed",
      claimCount: claimIds.length,
      credibilityScore,
      usage,
    }
  } catch (error) {
    const message =
      error instanceof ModelRefusalError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Unknown analysis error"

    await Article.updateOne(
      { _id: article._id },
      {
        $set: { status: "failed", "analysis.error": message, "analysis.durationMs": Date.now() - startedAt },
      },
    )
    await emit("analysis.failed", { articleId: String(article._id), error: message })
    logger.error({ articleId: String(article._id), err: error }, "Analysis failed")
    throw error
  }
}

interface PersistedClaim {
  id: Types.ObjectId
  text: string
  checkable: boolean
}

async function persistClaims(
  articleId: Types.ObjectId,
  claims: Array<{
    text: string
    checkability: string
    entities: string[]
    start: number | null
    end: number | null
  }>,
): Promise<PersistedClaim[]> {
  const persisted: PersistedClaim[] = []
  const seen = new Set<string>()

  for (const claim of claims) {
    const fingerprint = claimFingerprint(claim.text)
    if (seen.has(fingerprint)) continue
    seen.add(fingerprint)

    const doc = await Claim.findOneAndUpdate(
      { article: articleId, fingerprint },
      {
        $set: {
          text: claim.text,
          checkability: claim.checkability,
          entities: claim.entities,
          ...(claim.start !== null && claim.end !== null && claim.end > claim.start
            ? { span: { start: claim.start, end: claim.end } }
            : {}),
        },
        $setOnInsert: { article: articleId, fingerprint },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    )

    persisted.push({ id: doc._id, text: doc.text, checkable: VERIFIABLE.has(doc.checkability) })
  }

  return persisted
}

interface VerifyOutcome {
  label: VerdictLabel
  confidence: number
  usage: Usage
}

/**
 * Verifies a single claim, reusing a recent verdict for the same claim text if one
 * exists. Claim-level caching is the single biggest cost lever in this pipeline:
 * the same false claim circulates across many articles.
 */
async function verifyOneClaim(
  article: IArticle,
  claimId: Types.ObjectId,
  text: string,
): Promise<VerifyOutcome | null> {
  const cached = await findReusableVerdict(text, claimId)
  if (cached) {
    const copy = await copyVerdict(cached, claimId, article._id)
    logger.debug({ claimId: String(claimId) }, "Reused an existing verdict for a duplicate claim")
    return { label: copy.label, confidence: copy.confidence, usage: EMPTY_USAGE }
  }

  const result = await verifyClaim(text, {
    title: article.title,
    domain: article.domain,
    publishedAt: article.publishedAt?.toISOString().slice(0, 10),
  })

  const verdict = await Verdict.create({
    claim: claimId,
    article: article._id,
    label: result.data.label,
    confidence: result.data.confidence,
    rationale: result.data.rationale,
    authorType: "ai",
    model: result.model,
    promptVersion: result.promptVersion,
    isCurrent: true,
    evidenceCount: result.data.evidence.length,
    // An uncertain machine verdict is exactly what a human reviewer is for.
    reviewStatus: result.data.confidence < LOW_CONFIDENCE_THRESHOLD ? "queued" : "not_required",
  })

  if (result.data.evidence.length > 0) {
    await Evidence.insertMany(
      result.data.evidence.map((item) => ({
        claim: claimId,
        verdict: verdict._id,
        url: item.url,
        domain: safeDomain(item.url),
        title: item.title ?? undefined,
        snippet: item.snippet,
        stance: item.stance,
        retrievedAt: new Date(),
      })),
    )
  }

  await Claim.updateOne({ _id: claimId }, { $set: { currentVerdict: verdict._id } })

  return { label: verdict.label, confidence: verdict.confidence, usage: result.usage }
}

async function findReusableVerdict(text: string, excludeClaimId: Types.ObjectId) {
  const fingerprint = claimFingerprint(text)
  const twin = await Claim.findOne({
    fingerprint,
    _id: { $ne: excludeClaimId },
    currentVerdict: { $exists: true },
  })
    .sort({ createdAt: -1 })
    .lean()

  if (!twin?.currentVerdict) return null

  return Verdict.findOne({
    _id: twin.currentVerdict,
    isCurrent: true,
    promptVersion: config.AI_PROMPT_VERSION,
    createdAt: { $gte: new Date(Date.now() - VERDICT_TTL_MS) },
  })
}

/** Copies a reused verdict onto the new claim, along with the evidence behind it. */
async function copyVerdict(
  original: NonNullable<Awaited<ReturnType<typeof findReusableVerdict>>>,
  claimId: Types.ObjectId,
  articleId: Types.ObjectId,
) {
  const copy = await Verdict.create({
    claim: claimId,
    article: articleId,
    label: original.label,
    confidence: original.confidence,
    rationale: original.rationale,
    authorType: original.authorType,
    createdBy: original.createdBy,
    model: original.model,
    promptVersion: original.promptVersion,
    isCurrent: true,
    evidenceCount: original.evidenceCount,
    reviewStatus: original.reviewStatus,
  })

  const evidence = await Evidence.find({ verdict: original._id }).lean()
  if (evidence.length > 0) {
    await Evidence.insertMany(
      evidence.map((item) => ({
        claim: claimId,
        verdict: copy._id,
        url: item.url,
        domain: item.domain,
        title: item.title,
        snippet: item.snippet,
        stance: item.stance,
        retrievedAt: item.retrievedAt,
      })),
    )
  }

  await Claim.updateOne({ _id: claimId }, { $set: { currentVerdict: copy._id } })
  return copy
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase()
  } catch {
    return ""
  }
}

function summarize(verdicts: Array<{ label: VerdictLabel }>, flagCount: number): string {
  if (verdicts.length === 0) {
    return flagCount > 0
      ? `No checkable factual claims were found, but ${flagCount} presentation issue(s) were flagged.`
      : "No checkable factual claims were found in this article."
  }

  const counts = verdicts.reduce<Record<string, number>>((totals, verdict) => {
    totals[verdict.label] = (totals[verdict.label] ?? 0) + 1
    return totals
  }, {})

  const parts = (["refuted", "misleading", "supported", "unverifiable"] as const)
    .filter((label) => counts[label])
    .map((label) => `${counts[label]} ${label}`)

  const flagNote = flagCount > 0 ? `, with ${flagCount} manipulation flag(s)` : ""
  return `Of ${verdicts.length} checked claim(s): ${parts.join(", ")}${flagNote}.`
}
