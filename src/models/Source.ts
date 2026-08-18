import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const BIAS_RATINGS = ["left", "center-left", "center", "center-right", "right", "unknown"] as const
export type BiasRating = (typeof BIAS_RATINGS)[number]

/**
 * A publisher and its track record. This is the part of the system that compounds:
 * every resolved verdict nudges the score of the domain that published the claim.
 */
export interface ISource {
  _id: Types.ObjectId
  domain: string
  name: string
  bias: BiasRating
  /** 0-100. Starts at the neutral prior and moves with observed verdicts. */
  credibilityScore: number
  stats: {
    articles: number
    claims: number
    supported: number
    refuted: number
    misleading: number
    unverifiable: number
  }
  notes?: string
  lastEvaluatedAt?: Date
  createdAt: Date
  updatedAt: Date
}

/** Where an unseen domain starts: neither trusted nor condemned. */
export const NEUTRAL_CREDIBILITY = 50

const SourceSchema = new Schema<ISource>(
  {
    domain: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    bias: { type: String, enum: BIAS_RATINGS, default: "unknown" },
    credibilityScore: { type: Number, default: NEUTRAL_CREDIBILITY, min: 0, max: 100 },
    stats: {
      articles: { type: Number, default: 0, min: 0 },
      claims: { type: Number, default: 0, min: 0 },
      supported: { type: Number, default: 0, min: 0 },
      refuted: { type: Number, default: 0, min: 0 },
      misleading: { type: Number, default: 0, min: 0 },
      unverifiable: { type: Number, default: 0, min: 0 },
    },
    notes: { type: String, maxlength: 2000 },
    lastEvaluatedAt: { type: Date },
  },
  { timestamps: true },
)

SourceSchema.index({ credibilityScore: 1 })

export const Source = defineModel<ISource>("Source", SourceSchema)
