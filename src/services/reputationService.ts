import type { Types } from "mongoose"
import { logger } from "../lib/logger"
import { User, Verdict, Vote, type VerdictLabel } from "../models"

/**
 * Reputation is settled, not awarded on the spot: a user gains standing when a human
 * reviewer resolves a verdict they had already voted on, and their vote turned out to
 * match the outcome. Rewarding votes immediately would just reward voting.
 */
const AGREEMENT_REWARD = 5
const DISAGREEMENT_PENALTY = 2

export interface ReputationSettlement {
  rewarded: number
  penalized: number
}

export async function settleVerdictReview(
  verdictId: Types.ObjectId,
  originalLabel: VerdictLabel,
  finalLabel: VerdictLabel,
): Promise<ReputationSettlement> {
  const votes = await Vote.find({ targetType: "Verdict", target: verdictId }).lean()
  if (votes.length === 0) return { rewarded: 0, penalized: 0 }

  // The community was right if the reviewer changed the label; wrong if it stood.
  const communityWasRight = originalLabel !== finalLabel
  const correctVote = communityWasRight ? "disagree" : "agree"

  const winners = votes.filter((vote) => vote.voteType === correctVote).map((vote) => vote.user)
  const losers = votes.filter((vote) => vote.voteType !== correctVote).map((vote) => vote.user)

  await Promise.all([
    winners.length > 0
      ? User.updateMany({ _id: { $in: winners } }, { $inc: { reputation: AGREEMENT_REWARD } })
      : Promise.resolve(),
    losers.length > 0
      ? User.updateMany({ _id: { $in: losers } }, [
          {
            $set: {
              // Reputation floors at zero; a wrong call should not create a debt.
              reputation: { $max: [0, { $subtract: ["$reputation", DISAGREEMENT_PENALTY] }] },
            },
          },
        ])
      : Promise.resolve(),
  ])

  logger.info(
    { verdictId: String(verdictId), rewarded: winners.length, penalized: losers.length },
    "Reputation settled after review",
  )

  return { rewarded: winners.length, penalized: losers.length }
}

export async function leaderboard(limit = 20) {
  return User.find({ status: "active", reputation: { $gt: 0 } })
    .sort({ reputation: -1 })
    .limit(Math.min(limit, 100))
    .select("username reputation role createdAt")
    .lean()
}

/** How many verdicts this user has voted on, and how their standing was earned. */
export async function userStats(userId: Types.ObjectId) {
  const [votes, reviewedVerdicts] = await Promise.all([
    Vote.countDocuments({ user: userId }),
    Verdict.countDocuments({ reviewedBy: userId }),
  ])
  const user = await User.findById(userId).select("reputation role").lean()

  return {
    reputation: user?.reputation ?? 0,
    role: user?.role ?? "user",
    votesCast: votes,
    verdictsReviewed: reviewedVerdicts,
  }
}
