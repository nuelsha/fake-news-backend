import { Claim } from "../models"

export interface TrendingClaim {
  fingerprint: string
  text: string
  occurrences: number
  articles: string[]
  domains: string[]
  label: string | null
  confidence: number | null
  firstSeen: Date
  lastSeen: Date
}

/**
 * Claims that keep reappearing across articles in a time window. Grouping on the
 * fingerprint is what makes this work: the same assertion reworded still lands in one
 * cluster, so "this specific false claim is spreading" becomes visible.
 */
export async function trendingClaims(options: { hours?: number; limit?: number; label?: string } = {}) {
  const { hours = 24, limit = 20, label } = options
  const since = new Date(Date.now() - hours * 3_600_000)

  return Claim.aggregate<TrendingClaim>([
    { $match: { createdAt: { $gte: since }, checkability: "factual" } },
    {
      $lookup: {
        from: "verdicts",
        localField: "currentVerdict",
        foreignField: "_id",
        as: "verdict",
      },
    },
    { $unwind: { path: "$verdict", preserveNullAndEmptyArrays: true } },
    ...(label ? [{ $match: { "verdict.label": label } }] : []),
    {
      $lookup: {
        from: "articles",
        localField: "article",
        foreignField: "_id",
        as: "articleDoc",
      },
    },
    { $unwind: { path: "$articleDoc", preserveNullAndEmptyArrays: true } },
    {
      $group: {
        _id: "$fingerprint",
        // The first-seen wording represents the cluster.
        text: { $first: "$text" },
        occurrences: { $sum: 1 },
        articles: { $addToSet: { $toString: "$article" } },
        domains: { $addToSet: "$articleDoc.domain" },
        label: { $first: "$verdict.label" },
        confidence: { $first: "$verdict.confidence" },
        firstSeen: { $min: "$createdAt" },
        lastSeen: { $max: "$createdAt" },
      },
    },
    // A claim appearing once is not a trend.
    { $match: { occurrences: { $gte: 2 } } },
    { $sort: { occurrences: -1, lastSeen: -1 } },
    { $limit: Math.min(limit, 100) },
    {
      $project: {
        _id: 0,
        fingerprint: "$_id",
        text: 1,
        occurrences: 1,
        articles: 1,
        domains: { $filter: { input: "$domains", cond: { $ne: ["$$this", null] } } },
        label: { $ifNull: ["$label", null] },
        confidence: { $ifNull: ["$confidence", null] },
        firstSeen: 1,
        lastSeen: 1,
      },
    },
  ])
}

/** Every appearance of one claim across the corpus, newest first. */
export async function claimHistory(fingerprint: string, limit = 50) {
  return Claim.find({ fingerprint })
    .sort({ createdAt: -1 })
    .limit(Math.min(limit, 200))
    .populate("article", "title url domain publishedAt analysis.credibilityScore")
    .populate("currentVerdict", "label confidence rationale authorType")
    .lean()
}
