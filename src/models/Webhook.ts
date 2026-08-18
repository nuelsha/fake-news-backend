import { Schema, type Types } from "mongoose"
import { defineModel } from "./defineModel"

export const WEBHOOK_EVENTS = [
  "analysis.completed",
  "analysis.failed",
  "verdict.changed",
  "verdict.disputed",
] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export interface IWebhook {
  _id: Types.ObjectId
  owner: Types.ObjectId
  url: string
  events: WebhookEvent[]
  /** Used to sign each delivery so the receiver can verify it came from us. */
  secret: string
  active: boolean
  failureCount: number
  lastDeliveryAt?: Date
  lastError?: string
  createdAt: Date
  updatedAt: Date
}

const WebhookSchema = new Schema<IWebhook>(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    url: { type: String, required: true, maxlength: 2048 },
    events: { type: [String], enum: WEBHOOK_EVENTS, default: ["analysis.completed"] },
    secret: { type: String, required: true, select: false },
    active: { type: Boolean, default: true, index: true },
    failureCount: { type: Number, default: 0, min: 0 },
    lastDeliveryAt: { type: Date },
    lastError: { type: String, maxlength: 1000 },
  },
  { timestamps: true },
)

export const Webhook = defineModel<IWebhook>("Webhook", WebhookSchema)
