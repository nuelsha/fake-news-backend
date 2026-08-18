import type { NextFunction, Request, RequestHandler, Response } from "express"
import { ZodError, type ZodTypeAny, z } from "zod"
import { ValidationError } from "../lib/errors"

export interface RequestSchemas {
  body?: ZodTypeAny
  query?: ZodTypeAny
  params?: ZodTypeAny
}

function formatIssues(error: ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
    code: issue.code,
  }))
}

/**
 * Parses and *replaces* the request parts with their validated output, so handlers
 * receive coerced types (numbers as numbers, defaults applied) instead of raw strings.
 */
export const validate =
  (schemas: RequestSchemas): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.params) req.params = schemas.params.parse(req.params)
      if (schemas.query) {
        // req.query has only a getter on Express 5 and is writable on 4; assign safely.
        Object.defineProperty(req, "query", { value: schemas.query.parse(req.query), writable: true })
      }
      if (schemas.body) req.body = schemas.body.parse(req.body)
      next()
    } catch (error) {
      if (error instanceof ZodError) {
        next(new ValidationError("Request validation failed", formatIssues(error)))
        return
      }
      next(error)
    }
  }

/** Shared shapes reused across route modules. */
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Must be a 24-character hex id")

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const idParamSchema = z.object({ id: objectIdSchema })
