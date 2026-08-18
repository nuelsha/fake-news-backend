import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const STANCES = ["supports", "refutes", "context"] as const
export type Stance = (typeof STANCES)[number]

/**
 * A citation backing a verdict. Stored separately from the verdict so the same
 * source can be counted, scored and re-checked over time.
 */
export interface IEvidence {
  _id: Types.ObjectId
  claim: Types.ObjectId
  verdict: Types.ObjectId
  url: string
  domain: string
  title?: string
  snippet: string
  stance: Stance
  source?: Types.ObjectId
  retrievedAt: Date
  createdAt: Date
  updatedAt: Date
}

const EvidenceSchema = new Schema<IEvidence>(
  {
    claim: { type: Schema.Types.ObjectId, ref: "Claim", required: true, index: true },
    verdict: { type: Schema.Types.ObjectId, ref: "Verdict", required: true, index: true },
    url: { type: String, required: true, maxlength: 2048 },
    domain: { type: String, lowercase: true, index: true },
    title: { type: String, maxlength: 400 },
    snippet: { type: String, required: true, maxlength: 4000 },
    stance: { type: String, enum: STANCES, required: true },
    source: { type: Schema.Types.ObjectId, ref: "Source" },
    retrievedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
)

export const Evidence = defineModel<IEvidence>("Evidence", EvidenceSchema)
