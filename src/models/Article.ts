import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const ANALYSIS_STATUSES = ["pending", "extracting", "verifying", "analyzed", "failed"] as const
export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number]

export interface IManipulationFlag {
  technique: string
  severity: "low" | "medium" | "high"
  explanation: string
  excerpt?: string
}

export interface IArticleAnalysis {
  /** 0-100, aggregated from claim verdicts, source credibility and manipulation flags. */
  credibilityScore?: number
  summary?: string
  manipulationFlags: IManipulationFlag[]
  claimCount: number
  model?: string
  promptVersion?: string
  analyzedAt?: Date
  durationMs?: number
  inputTokens?: number
  outputTokens?: number
  estimatedCostUsd?: number
  error?: string
}

export interface IArticle {
  _id: Types.ObjectId
  url?: string
  canonicalUrl?: string
  title: string
  body: string
  excerpt?: string
  author?: string
  language: string
  publishedAt?: Date
  domain?: string
  source?: Types.ObjectId
  submittedBy: Types.ObjectId
  /** Identity of the content itself, so re-submitting the same text reuses the analysis. */
  contentHash: string
  status: AnalysisStatus
  analysis: IArticleAnalysis
  reportCount: number
  createdAt: Date
  updatedAt: Date
}

const ManipulationFlagSchema = new Schema<IManipulationFlag>(
  {
    technique: { type: String, required: true, maxlength: 80 },
    severity: { type: String, enum: ["low", "medium", "high"], default: "medium" },
    explanation: { type: String, required: true, maxlength: 1000 },
    excerpt: { type: String, maxlength: 600 },
  },
  { _id: false },
)

const ArticleSchema = new Schema<IArticle>(
  {
    url: { type: String, trim: true, maxlength: 2048 },
    canonicalUrl: { type: String, trim: true, maxlength: 2048, index: true },
    title: { type: String, required: [true, "Title is required"], trim: true, maxlength: 300 },
    body: { type: String, required: [true, "Body is required"], trim: true, maxlength: 200_000 },
    excerpt: { type: String, maxlength: 1000 },
    author: { type: String, trim: true, maxlength: 200 },
    language: { type: String, default: "en", maxlength: 12 },
    publishedAt: { type: Date },
    domain: { type: String, lowercase: true, trim: true, index: true },
    source: { type: Schema.Types.ObjectId, ref: "Source" },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    contentHash: { type: String, required: true, unique: true },
    status: { type: String, enum: ANALYSIS_STATUSES, default: "pending", index: true },
    analysis: {
      credibilityScore: { type: Number, min: 0, max: 100 },
      summary: { type: String, maxlength: 4000 },
      manipulationFlags: { type: [ManipulationFlagSchema], default: [] },
      claimCount: { type: Number, default: 0, min: 0 },
      model: { type: String },
      promptVersion: { type: String },
      analyzedAt: { type: Date },
      durationMs: { type: Number },
      inputTokens: { type: Number },
      outputTokens: { type: Number },
      estimatedCostUsd: { type: Number },
      error: { type: String, maxlength: 2000 },
    },
    reportCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
)

ArticleSchema.index({ title: "text", body: "text" }, { weights: { title: 5, body: 1 }, name: "article_text" })
ArticleSchema.index({ status: 1, createdAt: -1 })
ArticleSchema.index({ "analysis.credibilityScore": 1, createdAt: -1 })

export const Article = defineModel<IArticle>("Article", ArticleSchema)
