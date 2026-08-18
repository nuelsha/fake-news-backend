import { randomUUID } from "node:crypto"
import type { RequestHandler } from "express"
import pinoHttp from "pino-http"
import { logger } from "../lib/logger"

/** Accepts an upstream correlation id when a proxy supplies one, otherwise mints one. */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.headers["x-request-id"]
  req.id = (typeof incoming === "string" && incoming.slice(0, 100)) || randomUUID()
  res.setHeader("X-Request-Id", req.id)
  next()
}

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as { id?: string }).id ?? randomUUID(),
  // Request bodies are deliberately absent here: they carry passwords.
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return "error"
    if (res.statusCode >= 400) return "warn"
    return "info"
  },
  autoLogging: {
    ignore: (req) => req.url === "/health" || req.url === "/api/v1/health/live",
  },
})
