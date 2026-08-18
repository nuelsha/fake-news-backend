import { Article, Claim, Evidence, Source, User, Verdict, Vote } from "../models"

/** Platform-wide totals for a dashboard. */
export async function overview() {
  const [users, articles, claims, verdicts, votes, sources, analyzed, failed] = await Promise.all([
    User.countDocuments(),
    Article.countDocuments(),
    Claim.countDocuments(),
    Verdict.countDocuments({ isCurrent: true }),
    Vote.countDocuments(),
    Source.countDocuments(),
    Article.countDocuments({ status: "analyzed" }),
    Article.countDocuments({ status: "failed" }),
  ])

  return { users, articles, claims, verdicts, votes, sources, analyzed, failed }
}

export async function verdictDistribution() {
  const rows = await Verdict.aggregate<{ _id: string; count: number; avgConfidence: number }>([
    { $match: { isCurrent: true } },
    { $group: { _id: "$label", count: { $sum: 1 }, avgConfidence: { $avg: "$confidence" } } },
    { $sort: { count: -1 } },
  ])

  return rows.map((row) => ({
    label: row._id,
    count: row.count,
    averageConfidence: Number(row.avgConfidence.toFixed(3)),
  }))
}

/** Where AI verdicts and human reviewers diverge; the honest measure of pipeline quality. */
export async function humanOverrideRate() {
  const [reviewed, overridden] = await Promise.all([
    Verdict.countDocuments({ reviewStatus: "resolved" }),
    Verdict.countDocuments({ authorType: "human", supersedes: { $exists: true } }),
  ])

  return {
    reviewed,
    overridden,
    overrideRate: reviewed === 0 ? 0 : Number((overridden / reviewed).toFixed(3)),
  }
}

export async function worstSources(limit = 10) {
  return Source.find({ "stats.articles": { $gte: 2 } })
    .sort({ credibilityScore: 1 })
    .limit(Math.min(limit, 50))
    .select("domain name credibilityScore stats bias")
    .lean()
}

/** What it has cost to run the pipeline, which is the number that decides scale. */
export async function analysisCost(sinceDays = 30) {
  const since = new Date(Date.now() - sinceDays * 86_400_000)
  const [row] = await Article.aggregate<{
    articles: number
    inputTokens: number
    outputTokens: number
    costUsd: number
    avgDurationMs: number
  }>([
    { $match: { status: "analyzed", "analysis.analyzedAt": { $gte: since } } },
    {
      $group: {
        _id: null,
        articles: { $sum: 1 },
        inputTokens: { $sum: "$analysis.inputTokens" },
        outputTokens: { $sum: "$analysis.outputTokens" },
        costUsd: { $sum: "$analysis.estimatedCostUsd" },
        avgDurationMs: { $avg: "$analysis.durationMs" },
      },
    },
  ])

  if (!row)
    return { sinceDays, articles: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, avgCostPerArticle: 0 }

  return {
    sinceDays,
    articles: row.articles,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    costUsd: Number(row.costUsd.toFixed(4)),
    avgCostPerArticle: Number((row.costUsd / row.articles).toFixed(4)),
    avgDurationMs: Math.round(row.avgDurationMs),
  }
}

/** Which domains the evidence keeps coming back to. */
export async function topEvidenceDomains(limit = 15) {
  return Evidence.aggregate<{ _id: string; count: number }>([
    { $match: { domain: { $ne: "" } } },
    { $group: { _id: "$domain", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: Math.min(limit, 50) },
  ])
}
