import type Anthropic from "@anthropic-ai/sdk"
import type { z } from "zod"
import { config } from "../../config"
import { logger } from "../../lib/logger"
import { truncate } from "../../lib/text"
import { EMPTY_USAGE, ModelRefusalError, anthropic, logAiCall, usageOf, type Usage } from "./client"
import {
  CLAIM_EXTRACTION_SYSTEM,
  MANIPULATION_SYSTEM,
  VERDICT_SYSTEM,
  claimExtractionPrompt,
  manipulationPrompt,
  verdictPrompt,
} from "./prompts"
import {
  EXTRACTED_CLAIMS_JSON_SCHEMA,
  ExtractedClaimsSchema,
  MANIPULATION_JSON_SCHEMA,
  ManipulationResultSchema,
  VERDICT_JSON_SCHEMA,
  VerdictResultSchema,
  type ExtractedClaims,
  type ManipulationResult,
  type VerdictResult,
} from "./schemas"

/** Bodies longer than this are truncated; extraction only needs the substance. */
const MAX_BODY_CHARS = 60_000

export interface AiResult<T> {
  data: T
  usage: Usage
  model: string
  promptVersion: string
}

function textOf(message: Anthropic.Messages.Message): string {
  return message.content
    .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim()
}

/**
 * Structured outputs make well-formed JSON the norm, but a tool-using turn can still
 * wrap it in prose. Falling back to the outermost JSON object costs nothing and turns
 * an occasional hard failure into a successful parse.
 */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    const start = raw.indexOf("{")
    const end = raw.lastIndexOf("}")
    if (start === -1 || end <= start) throw new Error("Model response contained no JSON object")
    return JSON.parse(raw.slice(start, end + 1))
  }
}

interface RunOptions {
  step: string
  system: string
  prompt: string
  jsonSchema: Record<string, unknown>
  tools?: Anthropic.Messages.ToolUnion[]
  maxTokens?: number
  effort?: typeof config.AI_EFFORT
}

/**
 * One call shape for every analysis step: cached system prompt, adaptive thinking,
 * schema-constrained output, and a server-side fallback so a policy refusal on one
 * model does not abort the pipeline.
 */
async function run<S extends z.ZodTypeAny>(options: RunOptions, schema: S): Promise<AiResult<z.infer<S>>> {
  const client = anthropic()
  const startedAt = Date.now()

  const message = (await client.beta.messages.create({
    model: config.AI_MODEL,
    max_tokens: options.maxTokens ?? 16_000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: {
      effort: options.effort ?? config.AI_EFFORT,
      format: { type: "json_schema", schema: options.jsonSchema },
    },
    system: [{ type: "text", text: options.system, cache_control: { type: "ephemeral" } }],
    ...(options.tools ? { tools: options.tools } : {}),
    messages: [{ role: "user", content: options.prompt }],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)) as Anthropic.Messages.Message

  const usage = usageOf(config.AI_MODEL, message.usage)
  logAiCall(options.step, config.AI_MODEL, usage, Date.now() - startedAt)

  if (message.stop_reason === "refusal") {
    throw new ModelRefusalError(
      (message as unknown as { stop_details?: { category?: string } }).stop_details?.category ?? null,
    )
  }

  const parsed = schema.parse(parseJson(textOf(message)))
  return { data: parsed, usage, model: config.AI_MODEL, promptVersion: config.AI_PROMPT_VERSION }
}

/** Step 1: pull the checkable assertions out of an article. */
export async function extractClaims(title: string, body: string): Promise<AiResult<ExtractedClaims>> {
  if (body.trim().length < 40) {
    return {
      data: { claims: [] },
      usage: EMPTY_USAGE,
      model: config.AI_MODEL,
      promptVersion: config.AI_PROMPT_VERSION,
    }
  }

  return run(
    {
      step: "extract_claims",
      system: CLAIM_EXTRACTION_SYSTEM,
      prompt: claimExtractionPrompt(title, truncate(body, MAX_BODY_CHARS)),
      jsonSchema: EXTRACTED_CLAIMS_JSON_SCHEMA as unknown as Record<string, unknown>,
      effort: "medium",
    },
    ExtractedClaimsSchema,
  )
}

/**
 * Step 2: verify one claim. Evidence retrieval happens inside the model turn via the
 * server-side web search tool, so there is no scraper or search API to maintain here.
 */
export async function verifyClaim(
  claim: string,
  context: { title?: string; domain?: string; publishedAt?: string } = {},
): Promise<AiResult<VerdictResult>> {
  return run(
    {
      step: "verify_claim",
      system: VERDICT_SYSTEM,
      prompt: verdictPrompt(claim, context),
      jsonSchema: VERDICT_JSON_SCHEMA as unknown as Record<string, unknown>,
      tools: [
        {
          type: "web_search_20260209",
          name: "web_search",
          max_uses: config.AI_MAX_WEB_SEARCHES,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any,
      ],
      maxTokens: 16_000,
    },
    VerdictResultSchema,
  )
}

/** Step 3: how the piece is written, judged separately from whether it is true. */
export async function detectManipulation(title: string, body: string): Promise<AiResult<ManipulationResult>> {
  return run(
    {
      step: "detect_manipulation",
      system: MANIPULATION_SYSTEM,
      prompt: manipulationPrompt(title, truncate(body, MAX_BODY_CHARS)),
      jsonSchema: MANIPULATION_JSON_SCHEMA as unknown as Record<string, unknown>,
      effort: "medium",
      maxTokens: 8_000,
    },
    ManipulationResultSchema,
  )
}

/** Manipulation detection is a nice-to-have; it must never sink a whole analysis. */
export async function detectManipulationSafe(
  title: string,
  body: string,
): Promise<AiResult<ManipulationResult> | null> {
  try {
    return await detectManipulation(title, body)
  } catch (error) {
    logger.warn({ err: error }, "Manipulation detection failed; continuing without flags")
    return null
  }
}
