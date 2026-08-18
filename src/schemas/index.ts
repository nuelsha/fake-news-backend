import { z } from "zod"
import { API_SCOPES, REPORT_REASONS, ROLES, STANCES, VERDICT_LABELS, WEBHOOK_EVENTS } from "../models"
import { objectIdSchema, paginationSchema } from "../middleware/validate"

/** Every request shape in one place, so the OpenAPI document and the routes cannot drift. */

const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters long")
  .max(128, "Password cannot exceed 128 characters")
  // Length beats composition rules, but a single repeated character is not a password.
  .refine((value) => new Set(value).size >= 5, "Password is too repetitive")

export const registerSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters long")
    .max(30, "Username cannot exceed 30 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain letters, numbers, underscores, and hyphens"),
  email: z.string().email("Enter a valid email address").max(254),
  password: passwordSchema,
})

export const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
})

export const refreshSchema = z.object({ refreshToken: z.string().min(20) })

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
})

export const submitUrlSchema = z.object({
  url: z.string().url("Enter a valid http or https URL").max(2048),
})

export const submitTextSchema = z.object({
  title: z.string().min(3).max(300),
  body: z.string().min(100, "Provide at least 100 characters of article text").max(200_000),
  url: z.string().url().max(2048).optional(),
  publishedAt: z.coerce.date().optional(),
})

export const listArticlesSchema = paginationSchema.extend({
  status: z.enum(["pending", "extracting", "verifying", "analyzed", "failed"]).optional(),
  domain: z.string().max(255).optional(),
  search: z.string().max(200).optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  maxScore: z.coerce.number().min(0).max(100).optional(),
  sort: z.enum(["recent", "score_asc", "score_desc"]).default("recent"),
})

export const voteSchema = z.object({
  targetType: z.enum(["Verdict", "Article"]),
  targetId: objectIdSchema,
  voteType: z.enum(["agree", "disagree"]),
})

export const reviewDecisionSchema = z.object({
  label: z.enum(VERDICT_LABELS),
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(20, "Explain the decision in at least 20 characters").max(8000),
  evidence: z
    .array(
      z.object({
        url: z.string().url(),
        title: z.string().max(400).optional(),
        snippet: z.string().min(1).max(4000),
        stance: z.enum(STANCES),
      }),
    )
    .max(12)
    .optional(),
})

export const reportSchema = z.object({
  articleId: objectIdSchema,
  claimId: objectIdSchema.optional(),
  reason: z.enum(REPORT_REASONS),
  description: z.string().max(2000).optional(),
})

export const resolveReportSchema = z.object({
  status: z.enum(["accepted", "rejected"]),
  resolutionNote: z.string().max(2000).optional(),
})

export const createApiKeySchema = z.object({
  name: z.string().min(1).max(80),
  scopes: z.array(z.enum(API_SCOPES)).min(1).optional(),
  expiresAt: z.coerce.date().optional(),
})

export const createWebhookSchema = z.object({
  url: z.string().url().max(2048),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
})

export const updateWebhookSchema = z.object({
  url: z.string().url().max(2048).optional(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional(),
  active: z.boolean().optional(),
})

export const updateRoleSchema = z.object({ role: z.enum(ROLES) })

export const updateSourceSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  bias: z.enum(["left", "center-left", "center", "center-right", "right", "unknown"]).optional(),
  notes: z.string().max(2000).optional(),
})

export const trendingSchema = z.object({
  hours: z.coerce.number().int().min(1).max(720).default(24),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  label: z.enum(VERDICT_LABELS).optional(),
})

export const searchSchema = paginationSchema.extend({
  q: z.string().min(2, "Search for at least 2 characters").max(200),
})

export { paginationSchema, objectIdSchema }
