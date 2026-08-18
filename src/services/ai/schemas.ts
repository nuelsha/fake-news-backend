import { z } from "zod"

/**
 * Each analysis step has a zod schema (used to validate what comes back) and a
 * hand-written JSON Schema (sent to the API as `output_config.format`). They are
 * kept side by side so a change to one is an obvious prompt to change the other.
 */

export const ExtractedClaimsSchema = z.object({
  claims: z
    .array(
      z.object({
        text: z.string().min(3).max(2000),
        checkability: z.enum(["factual", "opinion", "prediction", "unclear"]),
        entities: z.array(z.string().max(120)).max(20).default([]),
        start: z.number().int().min(0).nullable().default(null),
        end: z.number().int().min(0).nullable().default(null),
      }),
    )
    .max(20),
})
export type ExtractedClaims = z.infer<typeof ExtractedClaimsSchema>

export const EXTRACTED_CLAIMS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["claims"],
  properties: {
    claims: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "checkability", "entities", "start", "end"],
        properties: {
          text: { type: "string", description: "The standalone claim" },
          checkability: { type: "string", enum: ["factual", "opinion", "prediction", "unclear"] },
          entities: { type: "array", items: { type: "string" } },
          start: { type: ["integer", "null"], description: "Character offset in the body, or null" },
          end: { type: ["integer", "null"], description: "End character offset in the body, or null" },
        },
      },
    },
  },
} as const

export const VerdictResultSchema = z.object({
  label: z.enum(["supported", "refuted", "misleading", "unverifiable"]),
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(10).max(8000),
  evidence: z
    .array(
      z.object({
        url: z.string().url(),
        title: z.string().max(400).nullable().default(null),
        snippet: z.string().min(1).max(4000),
        stance: z.enum(["supports", "refutes", "context"]),
      }),
    )
    .max(12)
    .default([]),
})
export type VerdictResult = z.infer<typeof VerdictResultSchema>

export const VERDICT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["label", "confidence", "rationale", "evidence"],
  properties: {
    label: { type: "string", enum: ["supported", "refuted", "misleading", "unverifiable"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    rationale: { type: "string", description: "Plain-language explanation for a general reader" },
    evidence: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["url", "title", "snippet", "stance"],
        properties: {
          url: { type: "string" },
          title: { type: ["string", "null"] },
          snippet: { type: "string", description: "The passage that carries the weight, quoted" },
          stance: { type: "string", enum: ["supports", "refutes", "context"] },
        },
      },
    },
  },
} as const

export const ManipulationResultSchema = z.object({
  flags: z
    .array(
      z.object({
        technique: z.string().min(2).max(80),
        severity: z.enum(["low", "medium", "high"]),
        explanation: z.string().min(5).max(1000),
        excerpt: z.string().max(600).nullable().default(null),
      }),
    )
    .max(15)
    .default([]),
})
export type ManipulationResult = z.infer<typeof ManipulationResultSchema>

export const MANIPULATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["flags"],
  properties: {
    flags: {
      type: "array",
      maxItems: 15,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["technique", "severity", "explanation", "excerpt"],
        properties: {
          technique: { type: "string" },
          severity: { type: "string", enum: ["low", "medium", "high"] },
          explanation: { type: "string" },
          excerpt: { type: ["string", "null"], description: "The passage demonstrating the technique" },
        },
      },
    },
  },
} as const
