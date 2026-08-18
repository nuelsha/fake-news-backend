import { Router } from "express"
import { z } from "zod"
import { asyncHandler } from "../../lib/asyncHandler"
import { NotFoundError } from "../../lib/errors"
import { authenticateAny, optionalAuth } from "../../middleware/auth"
import { idParamSchema, validate } from "../../middleware/validate"
import { Claim, Evidence, Verdict } from "../../models"
import { trendingSchema } from "../../schemas"
import { claimHistory, trendingClaims } from "../../services/trendingService"

const router = Router()

/**
 * Claims spiking across articles in a window. This is the feed that makes the system
 * legible: not "here are some articles", but "this specific claim is spreading".
 */
router.get(
  "/trending",
  authenticateAny("read:verdicts"),
  validate({ query: trendingSchema }),
  asyncHandler(async (req, res) => {
    const { hours, limit, label } = req.query as unknown as { hours: number; limit: number; label?: string }
    res.json({
      success: true,
      data: { window: `${hours}h`, claims: await trendingClaims({ hours, limit, label }) },
    })
  }),
)

/** Every appearance of one claim across the corpus, keyed by its fingerprint. */
router.get(
  "/fingerprint/:fingerprint",
  authenticateAny("read:verdicts"),
  validate({ params: z.object({ fingerprint: z.string().regex(/^[a-f\d]{64}$/i) }) }),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: { occurrences: await claimHistory(req.params.fingerprint!) } })
  }),
)

router.get(
  "/:id",
  optionalAuth,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const claim = await Claim.findById(req.params.id)
      .populate("article", "title url domain publishedAt")
      .lean()
    if (!claim) throw new NotFoundError("Claim")

    const verdicts = await Verdict.find({ claim: claim._id }).sort({ createdAt: -1 }).lean()
    const evidence = await Evidence.find({ claim: claim._id }).lean()

    res.json({
      success: true,
      data: {
        claim,
        // History included: a superseded verdict is part of the record, not noise.
        verdicts: verdicts.map((verdict) => ({
          ...verdict,
          evidence: evidence.filter((item) => String(item.verdict) === String(verdict._id)),
        })),
      },
    })
  }),
)

export default router
