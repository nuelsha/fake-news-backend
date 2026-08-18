import { randomBytes } from "node:crypto"
import type { Types } from "mongoose"
import { NotFoundError } from "../lib/errors"
import { hashApiKey } from "../middleware/auth"
import { ApiKey, type ApiScope } from "../models"

const KEY_BYTES = 24
const PREFIX = "fnk"

export interface IssuedKey {
  id: string
  name: string
  scopes: ApiScope[]
  /** Shown once, at creation. Only the hash is stored. */
  key: string
  createdAt: Date
}

export async function issueKey(
  owner: Types.ObjectId,
  input: { name: string; scopes?: ApiScope[]; expiresAt?: Date },
): Promise<IssuedKey> {
  const secret = randomBytes(KEY_BYTES).toString("base64url")
  const raw = `${PREFIX}_${secret}`

  const record = await ApiKey.create({
    name: input.name,
    owner,
    keyHash: hashApiKey(raw),
    // Enough of the key to recognise it in a list, not enough to use it.
    prefix: raw.slice(0, PREFIX.length + 7),
    ...(input.scopes ? { scopes: input.scopes } : {}),
    expiresAt: input.expiresAt,
  })

  return {
    id: String(record._id),
    name: record.name,
    scopes: record.scopes,
    key: raw,
    createdAt: record.createdAt,
  }
}

export async function listKeys(owner: Types.ObjectId) {
  return ApiKey.find({ owner })
    .sort({ createdAt: -1 })
    .select("name prefix scopes rateLimitPerHour lastUsedAt revokedAt expiresAt createdAt")
    .lean()
}

export async function revokeKey(owner: Types.ObjectId, keyId: string): Promise<void> {
  const result = await ApiKey.updateOne(
    { _id: keyId, owner, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  )
  if (result.matchedCount === 0) throw new NotFoundError("Active API key")
}
