import dotenv from "dotenv"
import { z } from "zod"

dotenv.config()

const csv = (value: string) =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)

/**
 * The whole environment surface, validated once at boot.
 *
 * Secrets have no defaults on purpose: a fallback JWT secret is indistinguishable
 * from having no authentication at all, so a missing one must stop the process.
 */
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

    MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),

    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
    JWT_EXPIRES_IN: z.string().default("15m"),
    JWT_REFRESH_EXPIRES_IN: z.string().default("30d"),

    CORS_ORIGINS: z.string().default(""),

    ANTHROPIC_API_KEY: z.string().optional(),
    AI_MODEL: z.string().default("claude-opus-5"),
    AI_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
    AI_MAX_WEB_SEARCHES: z.coerce.number().int().min(1).max(20).default(6),
    AI_PROMPT_VERSION: z.string().default("2026-08-18"),

    REDIS_URL: z.string().optional(),
    ANALYSIS_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),

    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    ANALYSIS_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return

    if (env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_REFRESH_SECRET"],
        message: "must differ from JWT_SECRET in production",
      })
    }
    if (env.CORS_ORIGINS.trim() === "" || csv(env.CORS_ORIGINS).includes("*")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CORS_ORIGINS"],
        message: "must be an explicit allowlist in production",
      })
    }
  })

const parsed = EnvSchema.safeParse(process.env)

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n")
  // The logger depends on this module, so this one case writes straight to stderr.
  console.error(`Invalid environment configuration:\n${details}\n\nSee .env.example for the full list.`)
  process.exit(1)
}

const env = parsed.data

export const config = {
  ...env,
  corsOrigins: csv(env.CORS_ORIGINS),
  isProduction: env.NODE_ENV === "production",
  isTest: env.NODE_ENV === "test",
  isDevelopment: env.NODE_ENV === "development",
  aiEnabled: Boolean(env.ANTHROPIC_API_KEY),
  queueEnabled: Boolean(env.REDIS_URL),
} as const

export type Config = typeof config
