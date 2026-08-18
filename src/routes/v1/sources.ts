import { Router } from "express"
import { z } from "zod"
import { asyncHandler } from "../../lib/asyncHandler"
import { NotFoundError } from "../../lib/errors"
import { authenticate, authenticateAny, requireRole } from "../../middleware/auth"
import { validate } from "../../middleware/validate"
import { Article, Source } from "../../models"
import { updateSourceSchema } from "../../schemas"
import { listSources } from "../../services/sourceService"

const router = Router()

const domainParam = z.object({ domain: z.string().min(3).max(255) })

router.get(
  "/",
  authenticateAny("read:sources"),
  validate({
    query: z.object({
      minArticles: z.coerce.number().int().min(0).default(1),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { minArticles, limit } = req.query as unknown as { minArticles: number; limit: number }
    res.json({ success: true, data: { sources: await listSources({ minArticles, limit }) } })
  }),
)

router.get(
  "/:domain",
  authenticateAny("read:sources"),
  validate({ params: domainParam }),
  asyncHandler(async (req, res) => {
    const domain = req.params.domain!.toLowerCase().replace(/^www\./, "")
    const source = await Source.findOne({ domain }).lean()
    if (!source) throw new NotFoundError("Source")

    const recentArticles = await Article.find({ source: source._id })
      .sort({ createdAt: -1 })
      .limit(10)
      .select("title url publishedAt analysis.credibilityScore status")
      .lean()

    res.json({ success: true, data: { source, recentArticles } })
  }),
)

/** Editorial metadata is a human judgement; the credibility score is not editable. */
router.patch(
  "/:domain",
  authenticate,
  requireRole("moderator"),
  validate({ params: domainParam, body: updateSourceSchema }),
  asyncHandler(async (req, res) => {
    const source = await Source.findOneAndUpdate(
      { domain: req.params.domain!.toLowerCase() },
      { $set: req.body },
      { new: true },
    )
    if (!source) throw new NotFoundError("Source")
    res.json({ success: true, data: { source } })
  }),
)

export default router
