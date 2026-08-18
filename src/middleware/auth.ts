import { createHash, timingSafeEqual } from "node:crypto"
import type { NextFunction, Request, RequestHandler, Response } from "express"
import jwt from "jsonwebtoken"
import { config } from "../config"
import { ForbiddenError, UnauthorizedError } from "../lib/errors"
import { ApiKey, ROLE_RANK, User, type ApiScope, type Role } from "../models"

export interface AccessTokenPayload {
  sub: string
  role: Role
  type: "access"
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization
  if (!header?.startsWith("Bearer ")) return null
  const token = header.slice(7).trim()
  return token.length > 0 ? token : null
}

async function resolveUser(token: string) {
  let payload: AccessTokenPayload
  try {
    payload = jwt.verify(token, config.JWT_SECRET) as AccessTokenPayload
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError("Access token expired. Use your refresh token to get a new one.")
    }
    throw new UnauthorizedError("Invalid access token")
  }

  if (payload.type !== "access") throw new UnauthorizedError("Invalid access token")

  const user = await User.findById(payload.sub)
  if (!user) throw new UnauthorizedError("Account no longer exists")
  if (user.status === "suspended") throw new ForbiddenError("This account is suspended")

  return user
}

/** Requires a valid access token. */
export const authenticate: RequestHandler = (req, _res, next) => {
  const token = bearerToken(req)
  if (!token) {
    next(new UnauthorizedError("Access token required. Send an Authorization: Bearer <token> header."))
    return
  }
  resolveUser(token)
    .then((user) => {
      req.user = user
      next()
    })
    .catch(next)
}

/** Attaches the user when a valid token is present, and never rejects when it isn't. */
export const optionalAuth: RequestHandler = (req, _res, next) => {
  const token = bearerToken(req)
  if (!token) {
    next()
    return
  }
  resolveUser(token)
    .then((user) => {
      req.user = user
    })
    .catch(() => undefined)
    .finally(next)
}

/**
 * Role gate. Unlike the previous stub, this actually rejects: it compares against
 * the role hierarchy so `requireRole("moderator")` also admits admins.
 */
export const requireRole =
  (minimum: Role): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new UnauthorizedError())
      return
    }
    if (ROLE_RANK[req.user.role] < ROLE_RANK[minimum]) {
      next(new ForbiddenError(`This action requires the ${minimum} role or above`))
      return
    }
    next()
  }

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex")
}

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex")
  const right = Buffer.from(b, "hex")
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * Authenticates a machine caller via `X-API-Key` and resolves the key's owner,
 * so downstream handlers can treat it like any other authenticated request.
 */
export const apiKeyAuth =
  (...requiredScopes: ApiScope[]): RequestHandler =>
  (req, _res, next) => {
    const header = req.headers["x-api-key"]
    if (typeof header !== "string" || header.length === 0) {
      next(new UnauthorizedError("API key required. Send an X-API-Key header."))
      return
    }

    const keyHash = hashApiKey(header)
    ApiKey.findOne({ keyHash })
      .then(async (apiKey) => {
        if (!apiKey || !safeEqualHex(apiKey.keyHash, keyHash)) throw new UnauthorizedError("Invalid API key")
        if (apiKey.revokedAt) throw new UnauthorizedError("This API key has been revoked")
        if (apiKey.expiresAt && apiKey.expiresAt.getTime() < Date.now()) {
          throw new UnauthorizedError("This API key has expired")
        }
        const missing = requiredScopes.filter((scope) => !apiKey.scopes.includes(scope))
        if (missing.length > 0) throw new ForbiddenError(`API key is missing scope: ${missing.join(", ")}`)

        const owner = await User.findById(apiKey.owner)
        if (!owner || owner.status === "suspended")
          throw new ForbiddenError("The key owner's account is not active")

        req.apiKey = apiKey
        req.user = owner
        // Fire-and-forget: last-used tracking must never fail the request.
        void ApiKey.updateOne({ _id: apiKey._id }, { $set: { lastUsedAt: new Date() } }).catch(
          () => undefined,
        )
        next()
      })
      .catch(next)
  }

/** Accepts either a bearer token or an API key, whichever the caller supplied. */
export const authenticateAny =
  (...scopes: ApiScope[]): RequestHandler =>
  (req, res, next) => {
    if (typeof req.headers["x-api-key"] === "string") {
      apiKeyAuth(...scopes)(req, res, next)
      return
    }
    authenticate(req, res, next)
  }
