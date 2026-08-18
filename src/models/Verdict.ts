import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const VERDICT_LABELS = ["supported", "refuted", "misleading", "unverifiable"] as const
export type VerdictLabel = (typeof VERDICT_LABELS)[number]

export const VERDICT_AUTHORS = ["ai", "human"] as const
export type VerdictAuthor = (typeof VERDICT_AUTHORS)[number]

/**
 * A judgement on a claim, always carrying its reasoning. A label with no rationale
 * and no citations is not publishable output, so both are required fields here.
 *
 * Verdicts are append-only: a human override supersedes an AI verdict rather than
 * editing it, which keeps the audit trail intact.
 */
export interface IVerdict {
  _id: Types.ObjectId
  claim: Types.ObjectId
  article: Types.ObjectId
  label: VerdictLabel
  /** 0-1 as reported by the analyser or the reviewer. */
  confidence: number
  rationale: string
  authorType: VerdictAuthor
  createdBy?: Types.ObjectId
  model?: string
  promptVersion?: string
  /** Exactly one verdict per claim is current; the rest are history. */
  isCurrent: boolean
  supersedes?: Types.ObjectId
  evidenceCount: number
  community: {
    agreeWeight: number
    disagreeWeight: number
    agreeCount: number
    disagreeCount: number
  }
  /** Set when the community materially disagrees, which routes it to review. */
  disputed: boolean
  reviewStatus: "not_required" | "queued" | "in_review" | "resolved"
  reviewedBy?: Types.ObjectId
  reviewedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const VerdictSchema = new Schema<IVerdict>(
  {
    claim: { type: Schema.Types.ObjectId, ref: "Claim", required: true, index: true },
    article: { type: Schema.Types.ObjectId, ref: "Article", required: true, index: true },
    label: { type: String, enum: VERDICT_LABELS, required: true, index: true },
    confidence: { type: Number, required: true, min: 0, max: 1 },
    rationale: { type: String, required: true, maxlength: 8000 },
    authorType: { type: String, enum: VERDICT_AUTHORS, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    model: { type: String },
    promptVersion: { type: String },
    isCurrent: { type: Boolean, default: true, index: true },
    supersedes: { type: Schema.Types.ObjectId, ref: "Verdict" },
    evidenceCount: { type: Number, default: 0, min: 0 },
    community: {
      agreeWeight: { type: Number, default: 0 },
      disagreeWeight: { type: Number, default: 0 },
      agreeCount: { type: Number, default: 0, min: 0 },
      disagreeCount: { type: Number, default: 0, min: 0 },
    },
    disputed: { type: Boolean, default: false, index: true },
    reviewStatus: {
      type: String,
      enum: ["not_required", "queued", "in_review", "resolved"],
      default: "not_required",
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
  },
  { timestamps: true },
)

// Enforces the "one current verdict per claim" rule at the database level.
VerdictSchema.index(
  { claim: 1, isCurrent: 1 },
  { unique: true, partialFilterExpression: { isCurrent: true } },
)
VerdictSchema.index({ reviewStatus: 1, confidence: 1 })
VerdictSchema.index({ createdAt: -1 })

export const Verdict = defineModel<IVerdict>("Verdict", VerdictSchema)
