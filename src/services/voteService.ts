import type { ClientSession, Types } from "mongoose"
import { withTransaction } from "../db/connection"
import { ForbiddenError, NotFoundError } from "../lib/errors"
import { Article, Verdict, Vote, type UserDocument, type VoteTarget, type VoteType } from "../models"
import { isDisputed } from "./scoring"
import { emit } from "./webhookService"

export type VoteAction = "added" | "changed" | "removed"

export interface VoteOutcome {
  action: VoteAction
  userVote: VoteType | null
  tally: { agreeWeight: number; disagreeWeight: number; agreeCount: number; disagreeCount: number }
  disputed: boolean
}

/**
 * Casting the same vote twice removes it, casting the opposite one changes it.
 * Counters are adjusted with `$inc` inside the same transaction as the vote row, so
 * the tally cannot drift away from the votes that produced it.
 */
export async function castVote(
  user: UserDocument,
  targetType: VoteTarget,
  targetId: string,
  voteType: VoteType,
): Promise<VoteOutcome> {
  const weight = user.voteWeight()
  await assertVotable(user, targetType, targetId)

  const action = await withTransaction(async (session) => {
    const existing = await Vote.findOne({ user: user._id, targetType, target: targetId }).session(
      session ?? null,
    )

    if (!existing) {
      await Vote.create([{ user: user._id, targetType, target: targetId, voteType, weight }], {
        session,
        ordered: true,
      })
      await applyDelta(targetType, targetId, voteType, weight, 1, session)
      return "added" as const
    }

    if (existing.voteType === voteType) {
      await Vote.deleteOne({ _id: existing._id }, { session })
      await applyDelta(targetType, targetId, existing.voteType, existing.weight, -1, session)
      return "removed" as const
    }

    await applyDelta(targetType, targetId, existing.voteType, existing.weight, -1, session)
    existing.voteType = voteType
    existing.weight = weight
    await existing.save({ session })
    await applyDelta(targetType, targetId, voteType, weight, 1, session)
    return "changed" as const
  })

  return finalizeVote(targetType, targetId, action, action === "removed" ? null : voteType)
}

async function assertVotable(user: UserDocument, targetType: VoteTarget, targetId: string): Promise<void> {
  if (targetType === "Article") {
    const article = await Article.findById(targetId).select("submittedBy").lean()
    if (!article) throw new NotFoundError("Article")
    if (String(article.submittedBy) === String(user._id)) {
      throw new ForbiddenError("You cannot vote on an article you submitted")
    }
    return
  }

  const verdict = await Verdict.findById(targetId).select("_id isCurrent").lean()
  if (!verdict) throw new NotFoundError("Verdict")
  if (!verdict.isCurrent)
    throw new ForbiddenError("This verdict has been superseded and can no longer be voted on")
}

/** Verdicts carry the weighted tally; articles only need the raw counts. */
async function applyDelta(
  targetType: VoteTarget,
  targetId: string,
  voteType: VoteType,
  weight: number,
  direction: 1 | -1,
  session?: ClientSession,
): Promise<void> {
  if (targetType !== "Verdict") return

  const field = voteType === "agree" ? "agree" : "disagree"
  await Verdict.updateOne(
    { _id: targetId },
    {
      $inc: {
        [`community.${field}Weight`]: weight * direction,
        [`community.${field}Count`]: direction,
      },
    },
    { session },
  )
}

/** Recomputes the dispute flag and queues newly-disputed verdicts for human review. */
async function finalizeVote(
  targetType: VoteTarget,
  targetId: string,
  action: VoteAction,
  userVote: VoteType | null,
): Promise<VoteOutcome> {
  const empty = { agreeWeight: 0, disagreeWeight: 0, agreeCount: 0, disagreeCount: 0 }
  if (targetType !== "Verdict") return { action, userVote, tally: empty, disputed: false }

  const verdict = await Verdict.findById(targetId)
  if (!verdict) throw new NotFoundError("Verdict")

  const disputed = isDisputed(verdict.community.agreeWeight, verdict.community.disagreeWeight)

  if (disputed !== verdict.disputed) {
    verdict.disputed = disputed
    if (disputed && verdict.reviewStatus === "not_required") verdict.reviewStatus = "queued"
    await verdict.save()

    if (disputed) {
      await emit("verdict.disputed", {
        verdictId: String(verdict._id),
        claimId: String(verdict.claim),
        articleId: String(verdict.article),
        label: verdict.label,
      })
    }
  }

  return { action, userVote, tally: verdict.community, disputed }
}

export async function getUserVote(userId: Types.ObjectId, targetType: VoteTarget, targetId: string) {
  const vote = await Vote.findOne({ user: userId, targetType, target: targetId }).lean()
  return { userVote: vote?.voteType ?? null, hasVoted: Boolean(vote) }
}
