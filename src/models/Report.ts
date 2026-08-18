import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const REPORT_REASONS = [
  "missed_claim",
  "wrong_verdict",
  "spam",
  "not_news",
  "duplicate",
  "other",
] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/** A user flagging something the pipeline got wrong or missed entirely. */
export interface IReport {
  _id: Types.ObjectId
  article: Types.ObjectId
  claim?: Types.ObjectId
  reporter: Types.ObjectId
  reason: ReportReason
  description?: string
  status: "open" | "accepted" | "rejected"
  resolvedBy?: Types.ObjectId
  resolvedAt?: Date
  resolutionNote?: string
  createdAt: Date
  updatedAt: Date
}

const ReportSchema = new Schema<IReport>(
  {
    article: { type: Schema.Types.ObjectId, ref: "Article", required: true, index: true },
    claim: { type: Schema.Types.ObjectId, ref: "Claim" },
    reporter: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    description: { type: String, maxlength: 2000 },
    status: { type: String, enum: ["open", "accepted", "rejected"], default: "open", index: true },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    resolvedAt: { type: Date },
    resolutionNote: { type: String, maxlength: 2000 },
  },
  { timestamps: true },
)

// One open report per user per article; re-reporting the same thing adds nothing.
ReportSchema.index({ article: 1, reporter: 1 }, { unique: true })

export const Report = defineModel<IReport>("Report", ReportSchema)
