import rateLimit, { type Options } from "express-rate-limit"
import { config } from "../config"
import { TooManyRequestsError } from "../lib/errors"

const base: Partial<Options> = {
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // Route the rejection through the normal error handler so the body shape is consistent.
  handler: (_req, _res, next) => next(new TooManyRequestsError()),
  // Tests would otherwise trip limits across cases in the same process.
  skip: () => config.isTest,
}

/** Global ceiling, applied to every route. */
export const globalRateLimit = rateLimit({ ...base, limit: config.RATE_LIMIT_MAX })

/**
 * Login and register are the endpoints worth brute-forcing, so they get a much
 * tighter budget, keyed on IP + the email being attempted.
 */
export const authRateLimit = rateLimit({
  ...base,
  limit: config.AUTH_RATE_LIMIT_MAX,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === "string" ? req.body.email.toLowerCase() : ""
    return `${req.ip}:${email}`
  },
  handler: (_req, _res, next) =>
    next(new TooManyRequestsError("Too many authentication attempts. Try again later.")),
})

/** Analysis costs real money per request, so it is limited per authenticated user. */
export const analysisRateLimit = rateLimit({
  ...base,
  limit: config.ANALYSIS_RATE_LIMIT_MAX,
  keyGenerator: (req) => req.user?._id.toString() ?? req.ip ?? "anonymous",
  handler: (_req, _res, next) => next(new TooManyRequestsError("Analysis quota exhausted for this window.")),
})
