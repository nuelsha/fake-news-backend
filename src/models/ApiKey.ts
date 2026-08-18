import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const API_SCOPES = ["read:articles", "read:verdicts", "write:articles", "read:sources"] as const
export type ApiScope = (typeof API_SCOPES)[number]

/**
 * Keys are stored as a SHA-256 hash; the plaintext is shown exactly once, at
 * creation. The prefix is kept so a user can tell their keys apart in a list.
 */
export interface IApiKey {
  _id: Types.ObjectId
  name: string
  owner: Types.ObjectId
  keyHash: string
  prefix: string
  scopes: ApiScope[]
  rateLimitPerHour: number
  lastUsedAt?: Date
  revokedAt?: Date
  expiresAt?: Date
  createdAt: Date
  updatedAt: Date
}

const ApiKeySchema = new Schema<IApiKey>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    keyHash: { type: String, required: true, unique: true },
    prefix: { type: String, required: true },
    scopes: { type: [String], enum: API_SCOPES, default: ["read:articles", "read:verdicts"] },
    rateLimitPerHour: { type: Number, default: 1000, min: 1 },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date },
    expiresAt: { type: Date },
  },
  { timestamps: true },
)

export const ApiKey = defineModel<IApiKey>("ApiKey", ApiKeySchema)
