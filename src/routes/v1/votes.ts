import { Router } from "express"
import { z } from "zod"
import { asyncHandler } from "../../lib/asyncHandler"
import { paginate } from "../../lib/pagination"
import { authenticate } from "../../middleware/auth"
import { objectIdSchema, validate } from "../../middleware/validate"
import { Vote, type IVote, type VoteTarget } from "../../models"
import { paginationSchema, voteSchema } from "../../schemas"
import { castVote, getUserVote } from "../../services/voteService"

const router = Router()

router.post(
  "/",
  authenticate,
  validate({ body: voteSchema }),
  asyncHandler(async (req, res) => {
    const { targetType, targetId, voteType } = req.body
    const outcome = await castVote(req.user!, targetType, targetId, voteType)
    res.json({ success: true, data: outcome })
  }),
)

router.get(
  "/mine",
  authenticate,
  validate({ query: paginationSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit } = req.query as unknown as { page: number; limit: number }
    res.json({
      success: true,
      data: await paginate<IVote>(Vote, { user: req.user!._id }, { page, limit }),
    })
  }),
)

router.get(
  "/:targetType/:targetId",
  authenticate,
  validate({
    params: z.object({ targetType: z.enum(["Verdict", "Article"]), targetId: objectIdSchema }),
  }),
  asyncHandler(async (req, res) => {
    const status = await getUserVote(req.user!._id, req.params.targetType as VoteTarget, req.params.targetId!)
    res.json({ success: true, data: status })
  }),
)

export default router
