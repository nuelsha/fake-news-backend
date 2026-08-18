import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

/**
 * Refresh tokens are stored hashed and one row per session, which is what makes
 * logout and "revoke all my sessions" possible. Access tokens stay stateless.
 */
export interface IRefreshToken {
  _id: Types.ObjectId
  user: Types.ObjectId
  tokenHash: string
  userAgent?: string
  ip?: string
  expiresAt: Date
  revokedAt?: Date
  /** Set when this token was rotated, so replay of an old token is detectable. */
  replacedBy?: string
  createdAt: Date
  updatedAt: Date
}

const RefreshTokenSchema = new Schema<IRefreshToken>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 60 },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
    replacedBy: { type: String },
  },
  { timestamps: true },
)

// Mongo removes expired sessions on its own; no cleanup job to forget about.
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const RefreshToken = defineModel<IRefreshToken>("RefreshToken", RefreshTokenSchema)
