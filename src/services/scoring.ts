import type { IManipulationFlag, VerdictLabel } from "../models"
import { NEUTRAL_CREDIBILITY } from "../models"

/**
 * How much each verdict label contributes to an article's credibility, on a 0-100
 * scale. "unverifiable" sits at the neutral prior rather than at zero: we failed to
 * find evidence, which is not the same as the claim being false.
 */
const LABEL_SCORE: Record<VerdictLabel, number> = {
  supported: 95,
  misleading: 35,
  refuted: 5,
  unverifiable: NEUTRAL_CREDIBILITY,
}

/** A confident verdict should move the score more than a hesitant one. */
const MIN_WEIGHT = 0.25

const SEVERITY_PENALTY = { low: 2, medium: 5, high: 10 } as const
const MAX_MANIPULATION_PENALTY = 25

/** Publisher history nudges the result but never decides it. */
const SOURCE_WEIGHT = 0.15

export interface ScoreInput {
  verdicts: Array<{ label: VerdictLabel; confidence: number }>
  manipulationFlags: Pick<IManipulationFlag, "severity">[]
  sourceCredibility?: number
}

/**
 * Combines claim verdicts, presentation flags and publisher history into one
 * 0-100 credibility score. Returns null when there is nothing to score, because a
 * default number would read as a judgement we have not actually made.
 */
export function scoreArticle({ verdicts, manipulationFlags, sourceCredibility }: ScoreInput): number | null {
  if (verdicts.length === 0 && manipulationFlags.length === 0) return null

  let base: number
  if (verdicts.length === 0) {
    base = sourceCredibility ?? NEUTRAL_CREDIBILITY
  } else {
    let weighted = 0
    let totalWeight = 0
    for (const verdict of verdicts) {
      const weight = Math.max(MIN_WEIGHT, verdict.confidence)
      weighted += LABEL_SCORE[verdict.label] * weight
      totalWeight += weight
    }
    base = weighted / totalWeight
  }

  const penalty = Math.min(
    MAX_MANIPULATION_PENALTY,
    manipulationFlags.reduce((total, flag) => total + SEVERITY_PENALTY[flag.severity], 0),
  )

  const blended =
    sourceCredibility === undefined ? base : base * (1 - SOURCE_WEIGHT) + sourceCredibility * SOURCE_WEIGHT

  return clamp(Math.round(blended - penalty))
}

/**
 * Moves a publisher's score toward the credibility observed in one article, slowly.
 * A single bad article should not condemn a domain, and a single good one should not
 * absolve it, so the step is small and the history does the work.
 */
export function nextSourceCredibility(current: number, observed: number, sampleSize: number): number {
  const learningRate = Math.min(0.2, 1 / Math.max(1, sampleSize))
  return clamp(Math.round(current + (observed - current) * learningRate))
}

export function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * A verdict is disputed when the community disagrees clearly and in enough volume
 * to be worth a human's time. Both thresholds matter: without the volume floor a
 * single motivated user could queue every verdict for review.
 */
export const DISPUTE_MIN_WEIGHT = 3
export const DISPUTE_RATIO = 0.6

export function isDisputed(agreeWeight: number, disagreeWeight: number): boolean {
  const total = agreeWeight + disagreeWeight
  if (total < DISPUTE_MIN_WEIGHT) return false
  return disagreeWeight / total >= DISPUTE_RATIO
}

/** Verdicts this uncertain go to a reviewer regardless of what the community says. */
export const LOW_CONFIDENCE_THRESHOLD = 0.6
