import mongoose, { type Document, Schema } from "mongoose"

export interface IVote extends Document {
  user: mongoose.Types.ObjectId
  dataItem: mongoose.Types.ObjectId
  voteType: "upvote" | "downvote"
  createdAt: Date
  updatedAt: Date
}

const VoteSchema = new Schema<IVote>({
  user: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: [true, "User is required"],
  },
  dataItem: {
    type: Schema.Types.ObjectId,
    ref: "DataItem",
    required: [true, "Data item is required"],
  },
  voteType: {
    type: String,
    enum: ["upvote", "downvote"],
    required: [true, "Vote type is required"],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
})

// Ensure one vote per user per data item
VoteSchema.index({ user: 1, dataItem: 1 }, { unique: true })

// Update timestamp before saving
VoteSchema.pre("save", function (next) {
  this.updatedAt = new Date()
  next()
})

export const Vote = mongoose.model<IVote>("Vote", VoteSchema)
