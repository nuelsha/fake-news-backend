import Anthropic from "@anthropic-ai/sdk"
import { config } from "../../config"
import { ServiceUnavailableError } from "../../lib/errors"
import { logger } from "../../lib/logger"

let client: Anthropic | null = null

export function anthropic(): Anthropic {
  if (!config.aiEnabled) {
    throw new ServiceUnavailableError(
      "AI analysis is not configured on this server. Set ANTHROPIC_API_KEY to enable it.",
    )
  }
  client ??= new Anthropic({ apiKey: config.ANTHROPIC_API_KEY, maxRetries: 3, timeout: 10 * 60 * 1000 })
  return client
}

export interface Usage {
  inputTokens: number
  outputTokens: number
  estimatedCostUsd: number
}

/** Published Claude Opus 5 rates, in USD per million tokens. */
const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
}

export function usageOf(model: string, usage: { input_tokens: number; output_tokens: number }): Usage {
  const price = PRICE_PER_MTOK[model] ?? PRICE_PER_MTOK["claude-opus-5"]!
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    estimatedCostUsd:
      (usage.input_tokens / 1_000_000) * price.input + (usage.output_tokens / 1_000_000) * price.output,
  }
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    estimatedCostUsd: a.estimatedCostUsd + b.estimatedCostUsd,
  }
}

export const EMPTY_USAGE: Usage = { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 }

/** Raised when the model declines the request; the caller records it rather than retrying blindly. */
export class ModelRefusalError extends Error {
  constructor(readonly category: string | null) {
    super(`The model declined to analyse this content (${category ?? "unspecified"})`)
    this.name = "ModelRefusalError"
  }
}

export function logAiCall(step: string, model: string, usage: Usage, durationMs: number): void {
  logger.info(
    {
      step,
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: Number(usage.estimatedCostUsd.toFixed(5)),
      durationMs,
    },
    "AI call completed",
  )
}
