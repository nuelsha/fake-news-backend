import type { Types } from "mongoose"
import { NotFoundError } from "../lib/errors"
import { logger } from "../lib/logger"
import { paginate, type PaginationInput } from "../lib/pagination"
import {
  Article,
  AuditLog,
  Claim,
  Evidence,
  Verdict,
  type IVerdict,
  type UserDocument,
  type VerdictLabel,
} from "../models"
import { settleVerdictReview } from "./reputationService"
import { LOW_CONFIDENCE_THRESHOLD, scoreArticle } from "./scoring"
import { emit } from "./webhookService"

/**
 * The review queue is everything the pipeline is not confident about, plus everything
 * the community pushed back on. Ordering puts disputed items first, then the least
 * confident, because those are where a reviewer's time is worth the most.
 */
export async function reviewQueue(pagination: PaginationInput) {
  return paginate<IVerdict>(
    Verdict,
    { isCurrent: true, reviewStatus: { $in: ["queued", "in_review"] } },
    pagination,
    { sort: { disputed: -1, confidence: 1, createdAt: 1 } },
  )
}

export async function claimQueueItem(verdictId: string, reviewer: UserDocument) {
  const verdict = await Verdict.findOneAndUpdate(
    { _id: verdictId, reviewStatus: "queued" },
    { $set: { reviewStatus: "in_review", reviewedBy: reviewer._id } },
    { new: true },
  )
  if (!verdict) throw new NotFoundError("Queued verdict")
  return verdict
}

export interface ReviewDecision {
  label: VerdictLabel
  confidence: number
  rationale: string
  evidence?: Array<{
    url: string
    snippet: string
    stance: "supports" | "refutes" | "context"
    title?: string
  }>
}

/**
 * A reviewer never edits an AI verdict. They publish a new one that supersedes it, so
 * the original judgement, the override, and who made it all remain in the record.
 */
export async function resolveVerdict(
  verdictId: string,
  reviewer: UserDocument,
  decision: ReviewDecision,
): Promise<IVerdict> {
  const original = await Verdict.findById(verdictId)
  if (!original) throw new NotFoundError("Verdict")

  const unchanged =
    original.label === decision.label &&
    original.authorType === "human" &&
    original.confidence === decision.confidence

  if (unchanged) {
    original.reviewStatus = "resolved"
    original.reviewedBy = reviewer._id
    original.reviewedAt = new Date()
    await original.save()
    return original
  }

  // The unique partial index allows only one current verdict per claim, so the old
  // one must step down before the replacement is written.
  original.isCurrent = false
  original.reviewStatus = "resolved"
  original.reviewedBy = reviewer._id
  original.reviewedAt = new Date()
  await original.save()

  const replacement = await Verdict.create({
    claim: original.claim,
    article: original.article,
    label: decision.label,
    confidence: decision.confidence,
    rationale: decision.rationale,
    authorType: "human",
    createdBy: reviewer._id,
    isCurrent: true,
    supersedes: original._id,
    evidenceCount: decision.evidence?.length ?? 0,
    reviewStatus: "resolved",
    reviewedBy: reviewer._id,
    reviewedAt: new Date(),
  })

  if (decision.evidence?.length) {
    await Evidence.insertMany(
      decision.evidence.map((item) => ({
        claim: original.claim,
        verdict: replacement._id,
        url: item.url,
        domain: hostOf(item.url),
        title: item.title,
        snippet: item.snippet,
        stance: item.stance,
        retrievedAt: new Date(),
      })),
    )
  }

  await Claim.updateOne({ _id: original.claim }, { $set: { currentVerdict: replacement._id } })
  await settleVerdictReview(original._id, original.label, decision.label)
  await recomputeArticleScore(original.article)

  await AuditLog.create({
    actor: reviewer._id,
    action: "verdict.resolved",
    targetType: "Verdict",
    target: original._id,
    metadata: { from: original.label, to: decision.label, replacementId: String(replacement._id) },
  })

  await emit("verdict.changed", {
    verdictId: String(replacement._id),
    supersededId: String(original._id),
    claimId: String(original.claim),
    articleId: String(original.article),
    from: original.label,
    to: decision.label,
  })

  logger.info(
    {
      verdictId: String(original._id),
      from: original.label,
      to: decision.label,
      reviewer: String(reviewer._id),
    },
    "Verdict resolved by reviewer",
  )

  return replacement
}

/** A changed verdict changes the article's score; recompute rather than let it drift. */
export async function recomputeArticleScore(articleId: Types.ObjectId): Promise<number | null> {
  const article = await Article.findById(articleId)
  if (!article) return null

  const verdicts = await Verdict.find({ article: articleId, isCurrent: true })
    .select("label confidence")
    .lean()

  const score = scoreArticle({
    verdicts: verdicts.map((verdict) => ({ label: verdict.label, confidence: verdict.confidence })),
    manipulationFlags: article.analysis.manipulationFlags,
  })

  await Article.updateOne({ _id: articleId }, { $set: { "analysis.credibilityScore": score ?? undefined } })
  return score
}

/** Puts a verdict back in the queue, e.g. after a report is accepted. */
export async function queueForReview(verdictId: Types.ObjectId, reason: string): Promise<void> {
  await Verdict.updateOne(
    { _id: verdictId, reviewStatus: { $in: ["not_required", "resolved"] } },
    { $set: { reviewStatus: "queued" } },
  )
  logger.info({ verdictId: String(verdictId), reason }, "Verdict queued for review")
}

export async function queueStats() {
  const [queued, inReview, disputed, lowConfidence] = await Promise.all([
    Verdict.countDocuments({ reviewStatus: "queued" }),
    Verdict.countDocuments({ reviewStatus: "in_review" }),
    Verdict.countDocuments({ disputed: true, isCurrent: true }),
    Verdict.countDocuments({ isCurrent: true, confidence: { $lt: LOW_CONFIDENCE_THRESHOLD } }),
  ])
  return { queued, inReview, disputed, lowConfidence }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase()
  } catch {
    return ""
  }
}
