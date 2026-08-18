import { Router } from "express"
import { asyncHandler } from "../../lib/asyncHandler"
import { authenticate, requireRole } from "../../middleware/auth"
import { idParamSchema, validate } from "../../middleware/validate"
import { AuditLog } from "../../models"
import { paginationSchema, reviewDecisionSchema } from "../../schemas"
import * as moderation from "../../services/moderationService"

const router = Router()

// Everything below is reviewer-and-above; the role check is not per-route by accident.
router.use(authenticate, requireRole("reviewer"))

router.get(
  "/queue",
  validate({ query: paginationSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit } = req.query as unknown as { page: number; limit: number }
    res.json({ success: true, data: await moderation.reviewQueue({ page, limit }) })
  }),
)

router.get(
  "/queue/stats",
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await moderation.queueStats() })
  }),
)

/** Claims an item so two reviewers do not work the same verdict. */
router.post(
  "/queue/:id/claim",
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: { verdict: await moderation.claimQueueItem(req.params.id!, req.user!) } })
  }),
)

router.post(
  "/verdicts/:id/resolve",
  validate({ params: idParamSchema, body: reviewDecisionSchema }),
  asyncHandler(async (req, res) => {
    const verdict = await moderation.resolveVerdict(req.params.id!, req.user!, req.body)
    res.json({ success: true, data: { verdict } })
  }),
)

router.get(
  "/audit",
  requireRole("moderator"),
  validate({ query: paginationSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit } = req.query as unknown as { page: number; limit: number }
    const entries = await AuditLog.find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("actor", "username role")
      .lean()
    res.json({ success: true, data: { entries } })
  }),
)

export default router
