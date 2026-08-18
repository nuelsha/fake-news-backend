import { Router } from "express"
import { z } from "zod"
import { asyncHandler } from "../../lib/asyncHandler"
import { authenticate, authenticateAny, requireRole } from "../../middleware/auth"
import { validate } from "../../middleware/validate"
import * as analytics from "../../services/analyticsService"

const router = Router()

router.get(
  "/overview",
  authenticateAny("read:articles"),
  asyncHandler(async (_req, res) => {
    const [overview, distribution] = await Promise.all([
      analytics.overview(),
      analytics.verdictDistribution(),
    ])
    res.json({ success: true, data: { overview, verdictDistribution: distribution } })
  }),
)

router.get(
  "/sources/worst",
  authenticateAny("read:sources"),
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: { sources: await analytics.worstSources() } })
  }),
)

router.get(
  "/evidence/domains",
  authenticateAny("read:verdicts"),
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: { domains: await analytics.topEvidenceDomains() } })
  }),
)

/**
 * How often reviewers overturn the pipeline. Operators should watch this number more
 * closely than any of the volume metrics.
 */
router.get(
  "/quality",
  authenticate,
  requireRole("moderator"),
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await analytics.humanOverrideRate() })
  }),
)

router.get(
  "/cost",
  authenticate,
  requireRole("admin"),
  validate({ query: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) }),
  asyncHandler(async (req, res) => {
    const { days } = req.query as unknown as { days: number }
    res.json({ success: true, data: await analytics.analysisCost(days) })
  }),
)

export default router
