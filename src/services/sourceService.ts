import type { Types } from "mongoose"
import { domainOf } from "../lib/text"
import { NEUTRAL_CREDIBILITY, Source, type ISource, type VerdictLabel } from "../models"
import { nextSourceCredibility } from "./scoring"

/** Finds or creates the publisher record for a URL. Unknown domains start neutral. */
export async function upsertSourceForUrl(url: string): Promise<ISource | null> {
  const domain = domainOf(url)
  if (!domain) return null

  return Source.findOneAndUpdate(
    { domain },
    {
      $setOnInsert: {
        domain,
        name: domain,
        credibilityScore: NEUTRAL_CREDIBILITY,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  )
}

const LABEL_FIELD: Record<VerdictLabel, keyof ISource["stats"]> = {
  supported: "supported",
  refuted: "refuted",
  misleading: "misleading",
  unverifiable: "unverifiable",
}

/**
 * Folds one analysed article into its publisher's track record. This is the part of
 * the system that compounds: the more articles a domain publishes, the more its score
 * reflects evidence rather than the neutral prior.
 */
export async function recordArticleOutcome(
  sourceId: Types.ObjectId,
  labels: VerdictLabel[],
  articleScore: number | null,
): Promise<void> {
  const source = await Source.findById(sourceId)
  if (!source) return

  const increments: Record<string, number> = { "stats.articles": 1, "stats.claims": labels.length }
  for (const label of labels) {
    increments[`stats.${LABEL_FIELD[label]}`] = (increments[`stats.${LABEL_FIELD[label]}`] ?? 0) + 1
  }

  const update: Record<string, unknown> = { $inc: increments, $set: { lastEvaluatedAt: new Date() } }

  if (articleScore !== null) {
    ;(update.$set as Record<string, unknown>).credibilityScore = nextSourceCredibility(
      source.credibilityScore,
      articleScore,
      source.stats.articles + 1,
    )
  }

  await Source.updateOne({ _id: sourceId }, update)
}

export async function listSources(options: { minArticles?: number; limit?: number } = {}) {
  const { minArticles = 1, limit = 50 } = options
  return Source.find({ "stats.articles": { $gte: minArticles } })
    .sort({ credibilityScore: 1, "stats.articles": -1 })
    .limit(Math.min(limit, 200))
    .lean()
}
