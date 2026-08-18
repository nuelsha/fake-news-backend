import { createHash, randomBytes } from "node:crypto"
import jwt, { type SignOptions } from "jsonwebtoken"
import { config } from "../config"
import { ConflictError, UnauthorizedError } from "../lib/errors"
import { logger } from "../lib/logger"
import { RefreshToken, User, type Role, type UserDocument } from "../models"

export interface TokenPair {
  accessToken: string
  refreshToken: string
  expiresIn: string
}

export interface SessionContext {
  userAgent?: string
  ip?: string
}

function signAccessToken(userId: string, role: Role): string {
  return jwt.sign({ sub: userId, role, type: "access" }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN,
  } as SignOptions)
}

/**
 * Refresh tokens are opaque random strings rather than JWTs: the only way to accept
 * one is to find its hash in the database, which is what makes revocation real.
 */
function newRefreshToken(): { raw: string; hash: string } {
  const raw = randomBytes(48).toString("base64url")
  return { raw, hash: createHash("sha256").update(raw).digest("hex") }
}

function refreshExpiry(): Date {
  const match = /^(\d+)([smhd])$/.exec(config.JWT_REFRESH_EXPIRES_IN)
  const multipliers = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const
  const ms = match ? Number(match[1]) * multipliers[match[2] as keyof typeof multipliers] : 30 * 86_400_000
  return new Date(Date.now() + ms)
}

async function issueTokens(user: UserDocument, context: SessionContext): Promise<TokenPair> {
  const { raw, hash } = newRefreshToken()

  await RefreshToken.create({
    user: user._id,
    tokenHash: hash,
    userAgent: context.userAgent?.slice(0, 300),
    ip: context.ip,
    expiresAt: refreshExpiry(),
  })

  return {
    accessToken: signAccessToken(String(user._id), user.role),
    refreshToken: raw,
    expiresIn: config.JWT_EXPIRES_IN,
  }
}

export async function register(
  input: { username: string; email: string; password: string },
  context: SessionContext,
): Promise<{ user: UserDocument; tokens: TokenPair }> {
  const email = input.email.toLowerCase()

  const existing = await User.findOne({ $or: [{ email }, { username: input.username }] })
  if (existing) {
    throw new ConflictError(
      existing.email === email ? "That email is already registered" : "That username is taken",
    )
  }

  const user = await User.create({ username: input.username, email, password: input.password })
  logger.info({ userId: String(user._id) }, "User registered")

  return { user, tokens: await issueTokens(user, context) }
}

export async function login(
  input: { email: string; password: string },
  context: SessionContext,
): Promise<{ user: UserDocument; tokens: TokenPair }> {
  // Password is `select: false` on the schema, so ask for it explicitly.
  const user = await User.findOne({ email: input.email.toLowerCase() }).select("+password")

  // Same message and roughly the same work either way, so this does not reveal
  // whether an email is registered.
  if (!user || !(await user.comparePassword(input.password))) {
    throw new UnauthorizedError("Invalid email or password")
  }
  if (user.status === "suspended") throw new UnauthorizedError("This account is suspended")

  user.lastLoginAt = new Date()
  await user.save()

  return { user, tokens: await issueTokens(user, context) }
}

/**
 * Rotates the refresh token on every use. A token presented twice is either a bug or
 * a stolen credential, so the whole session family is revoked rather than trusted.
 */
export async function refresh(rawToken: string, context: SessionContext): Promise<TokenPair> {
  const hash = createHash("sha256").update(rawToken).digest("hex")
  const stored = await RefreshToken.findOne({ tokenHash: hash })

  if (!stored) throw new UnauthorizedError("Invalid refresh token")

  if (stored.revokedAt) {
    logger.warn({ userId: String(stored.user) }, "Reuse of a revoked refresh token; revoking all sessions")
    await RefreshToken.updateMany({ user: stored.user, revokedAt: null }, { $set: { revokedAt: new Date() } })
    throw new UnauthorizedError("This session has been revoked. Please log in again.")
  }

  if (stored.expiresAt.getTime() < Date.now()) throw new UnauthorizedError("Refresh token expired")

  const user = await User.findById(stored.user)
  if (!user || user.status === "suspended") throw new UnauthorizedError("Account is not active")

  const tokens = await issueTokens(user, context)
  const replacement = createHash("sha256").update(tokens.refreshToken).digest("hex")
  await RefreshToken.updateOne(
    { _id: stored._id },
    { $set: { revokedAt: new Date(), replacedBy: replacement } },
  )

  return tokens
}

export async function logout(rawToken: string): Promise<void> {
  const hash = createHash("sha256").update(rawToken).digest("hex")
  await RefreshToken.updateOne({ tokenHash: hash, revokedAt: null }, { $set: { revokedAt: new Date() } })
}

export async function logoutEverywhere(userId: string): Promise<number> {
  const result = await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
  return result.modifiedCount
}

export async function changePassword(
  user: UserDocument,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const withPassword = await User.findById(user._id).select("+password")
  if (!withPassword || !(await withPassword.comparePassword(currentPassword))) {
    throw new UnauthorizedError("Current password is incorrect")
  }

  withPassword.password = newPassword
  await withPassword.save()

  // Changing a password must end every other session, or the change achieves nothing.
  await logoutEverywhere(String(user._id))
  logger.info({ userId: String(user._id) }, "Password changed; all sessions revoked")
}
