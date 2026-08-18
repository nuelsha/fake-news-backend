import { Router } from "express"
import { config } from "../../config"
import { isDatabaseHealthy } from "../../db/connection"
import { asyncHandler } from "../../lib/asyncHandler"
import { queueDepth } from "../../queue/analysisQueue"

const router = Router()

/** Liveness: is the process up. Deliberately dependency-free. */
router.get("/live", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() })
})

/**
 * Readiness: can this instance actually serve traffic. The old health check returned
 * OK with the database down, which made it useless to a load balancer.
 */
router.get(
  "/ready",
  asyncHandler(async (_req, res) => {
    const database = isDatabaseHealthy()
    const queue = config.queueEnabled ? await queueDepth().catch(() => null) : null

    const ready = database
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      checks: {
        database: database ? "up" : "down",
        queue: config.queueEnabled ? (queue ? "up" : "down") : "inline",
        ai: config.aiEnabled ? "configured" : "not_configured",
      },
      ...(queue && { queueDepth: queue }),
    })
  }),
)

export default router
