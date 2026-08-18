import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { logger } from "../lib/logger"
import { Webhook, type WebhookEvent } from "../models"

const DELIVERY_TIMEOUT_MS = 8_000
/** After this many consecutive failures a hook is parked rather than retried forever. */
const MAX_FAILURES = 10

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`
}

export function signPayload(secret: string, timestamp: number, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")
}

/** Exposed so consumers of this API can implement verification the same way we sign. */
export function verifySignature(secret: string, timestamp: number, body: string, signature: string): boolean {
  const expected = Buffer.from(signPayload(secret, timestamp, body), "hex")
  const received = Buffer.from(signature, "hex")
  return expected.length === received.length && timingSafeEqual(expected, received)
}

/**
 * Fans an event out to every subscribed hook. Delivery failures are recorded on the
 * hook and never propagate: a subscriber's broken endpoint is not an analysis failure.
 */
export async function emit(event: WebhookEvent, payload: Record<string, unknown>): Promise<void> {
  const hooks = await Webhook.find({ active: true, events: event }).select("+secret").lean()
  if (hooks.length === 0) return

  await Promise.all(
    hooks.map(async (hook) => {
      const timestamp = Math.floor(Date.now() / 1000)
      const body = JSON.stringify({ event, timestamp, data: payload })

      try {
        const response = await fetch(hook.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Webhook-Event": event,
            "X-Webhook-Timestamp": String(timestamp),
            "X-Webhook-Signature": signPayload(hook.secret, timestamp, body),
          },
          body,
          signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
        })

        if (!response.ok) throw new Error(`Endpoint responded ${response.status}`)

        await Webhook.updateOne(
          { _id: hook._id },
          { $set: { failureCount: 0, lastDeliveryAt: new Date() }, $unset: { lastError: "" } },
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown delivery error"
        const failures = hook.failureCount + 1
        await Webhook.updateOne(
          { _id: hook._id },
          {
            $set: {
              failureCount: failures,
              lastError: message,
              lastDeliveryAt: new Date(),
              ...(failures >= MAX_FAILURES && { active: false }),
            },
          },
        )
        logger.warn({ webhookId: String(hook._id), event, err: message }, "Webhook delivery failed")
      }
    }),
  )
}
