import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

/**
 * Append-only record of every consequential human action. Without this, a moderator
 * overriding an AI verdict is indistinguishable from the AI having said it.
 */
export interface IAuditLog {
  _id: Types.ObjectId
  actor: Types.ObjectId
  action: string
  targetType: string
  target?: Types.ObjectId
  metadata?: Record<string, unknown>
  createdAt: Date
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true },
    target: { type: Schema.Types.ObjectId },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

AuditLogSchema.index({ targetType: 1, target: 1, createdAt: -1 })

export const AuditLog = defineModel<IAuditLog>("AuditLog", AuditLogSchema)
