import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const CHECKABILITY = ["factual", "opinion", "prediction", "unclear"] as const
export type Checkability = (typeof CHECKABILITY)[number]

/**
 * One checkable assertion lifted out of an article. Articles are not fact-checked;
 * their individual claims are, which is why this exists as its own collection.
 */
export interface IClaim {
  _id: Types.ObjectId
  article: Types.ObjectId
  text: string
  /** Character offsets into the article body, for highlighting in a client. */
  span?: { start: number; end: number }
  checkability: Checkability
  entities: string[]
  /** Hash of the normalized text; identical claims across articles share one fingerprint. */
  fingerprint: string
  /** Points at the claim this one duplicates, when a prior analysis already covered it. */
  duplicateOf?: Types.ObjectId
  currentVerdict?: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const ClaimSchema = new Schema<IClaim>(
  {
    article: { type: Schema.Types.ObjectId, ref: "Article", required: true, index: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    span: {
      start: { type: Number, min: 0 },
      end: { type: Number, min: 0 },
    },
    checkability: { type: String, enum: CHECKABILITY, default: "factual", index: true },
    entities: { type: [String], default: [] },
    fingerprint: { type: String, required: true, index: true },
    duplicateOf: { type: Schema.Types.ObjectId, ref: "Claim" },
    currentVerdict: { type: Schema.Types.ObjectId, ref: "Verdict" },
  },
  { timestamps: true },
)

// One claim row per article, even if the same sentence appears twice in the text.
ClaimSchema.index({ article: 1, fingerprint: 1 }, { unique: true })
ClaimSchema.index({ fingerprint: 1, createdAt: -1 })
ClaimSchema.index({ text: "text" }, { name: "claim_text" })

export const Claim = defineModel<IClaim>("Claim", ClaimSchema)
