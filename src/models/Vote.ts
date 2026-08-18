import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const VOTE_TARGETS = ["Verdict", "Article"] as const
export type VoteTarget = (typeof VOTE_TARGETS)[number]

export const VOTE_TYPES = ["agree", "disagree"] as const
export type VoteType = (typeof VOTE_TYPES)[number]

/**
 * Community signal. Votes are weighted by the voter's reputation at the time of
 * casting, so the weight is stored on the vote rather than recomputed later.
 */
export interface IVote {
  _id: Types.ObjectId
  user: Types.ObjectId
  targetType: VoteTarget
  target: Types.ObjectId
  voteType: VoteType
  weight: number
  createdAt: Date
  updatedAt: Date
}

const VoteSchema = new Schema<IVote>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    targetType: { type: String, enum: VOTE_TARGETS, required: true },
    target: { type: Schema.Types.ObjectId, required: true },
    voteType: { type: String, enum: VOTE_TYPES, required: true },
    weight: { type: Number, required: true, min: 0, max: 5 },
  },
  { timestamps: true },
)

// One vote per user per target, enforced by the database rather than by a read-then-write.
VoteSchema.index({ user: 1, targetType: 1, target: 1 }, { unique: true })
VoteSchema.index({ targetType: 1, target: 1 })

export const Vote = defineModel<IVote>("Vote", VoteSchema)
