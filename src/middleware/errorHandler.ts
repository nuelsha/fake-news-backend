import type { ErrorRequestHandler, RequestHandler } from "express"
import mongoose from "mongoose"
import { ZodError } from "zod"
import { config } from "../config"
import { AppError, NotFoundError } from "../lib/errors"
import { logger } from "../lib/logger"

interface NormalizedError {
  statusCode: number
  code: string
  message: string
  details?: unknown
}

/** Maps framework and driver errors onto our own shape without leaking internals. */
function normalize(error: unknown): NormalizedError {
  if (error instanceof AppError) {
    return { statusCode: error.statusCode, code: error.code, message: error.message, details: error.details }
  }

  if (error instanceof ZodError) {
    return {
      statusCode: 422,
      code: "validation_failed",
      message: "Request validation failed",
      details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    }
  }

  if (error instanceof mongoose.Error.ValidationError) {
    return {
      statusCode: 422,
      code: "validation_failed",
      message: "Validation failed",
      details: Object.values(error.errors).map((issue) => ({ path: issue.path, message: issue.message })),
    }
  }

  if (error instanceof mongoose.Error.CastError) {
    return { statusCode: 400, code: "invalid_id", message: `Invalid value for ${error.path}` }
  }

  if (typeof error === "object" && error !== null && (error as { code?: number }).code === 11000) {
    const keys = Object.keys((error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {})
    return {
      statusCode: 409,
      code: "conflict",
      message: keys.length > 0 ? `A record with this ${keys.join(" + ")} already exists` : "Duplicate value",
    }
  }

  return { statusCode: 500, code: "internal_error", message: "Internal server error" }
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl}`))
}

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const normalized = normalize(error)

  // Only unexpected failures deserve a stack trace; a 404 does not.
  const log = { requestId: req.id, method: req.method, url: req.originalUrl, code: normalized.code }
  if (normalized.statusCode >= 500) {
    logger.error({ ...log, err: error }, "Unhandled request error")
  } else {
    logger.warn({ ...log, message: normalized.message }, "Request failed")
  }

  res.status(normalized.statusCode).json({
    success: false,
    error: {
      code: normalized.code,
      message: normalized.message,
      ...(normalized.details !== undefined && { details: normalized.details }),
      requestId: req.id,
      // Stacks are for local debugging only and never appear in production responses.
      ...(!config.isProduction && normalized.statusCode >= 500 && { stack: (error as Error)?.stack }),
    },
  })
}
