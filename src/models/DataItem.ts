import mongoose, { type Document, Schema } from "mongoose"

export interface IDataItem extends Document {
  title: string
  description: string
  content: string
  author: mongoose.Types.ObjectId
  upvotes: number
  downvotes: number
  totalVotes: number
  createdAt: Date
  updatedAt: Date
}

const DataItemSchema = new Schema<IDataItem>({
  title: {
    type: String,
    required: [true, "Title is required"],
    trim: true,
    maxlength: [100, "Title cannot exceed 100 characters"],
  },
  description: {
    type: String,
    required: [true, "Description is required"],
    trim: true,
    maxlength: [500, "Description cannot exceed 500 characters"],
  },
  content: {
    type: String,
    required: [true, "Content is required"],
    trim: true,
  },
  author: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: [true, "Author is required"],
  },
  upvotes: {
    type: Number,
    default: 0,
    min: 0,
  },
  downvotes: {
    type: Number,
    default: 0,
    min: 0,
  },
  totalVotes: {
    type: Number,
    default: 0,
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

// Update totalVotes before saving
DataItemSchema.pre("save", function (next) {
  this.totalVotes = this.upvotes + this.downvotes
  this.updatedAt = new Date()
  next()
})

// Index for better query performance
DataItemSchema.index({ author: 1, createdAt: -1 })
DataItemSchema.index({ totalVotes: -1, createdAt: -1 })

export const DataItem = mongoose.model<IDataItem>("DataItem", DataItemSchema)
