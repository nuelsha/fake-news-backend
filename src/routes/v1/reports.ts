import { Router } from "express"
import { asyncHandler } from "../../lib/asyncHandler"
import { ConflictError, NotFoundError } from "../../lib/errors"
import { paginate } from "../../lib/pagination"
import { authenticate, requireRole } from "../../middleware/auth"
import { idParamSchema, validate } from "../../middleware/validate"
import { Article, Claim, Report, type IReport } from "../../models"
import { paginationSchema, reportSchema, resolveReportSchema } from "../../schemas"
import { queueForReview } from "../../services/moderationService"

const router = Router()

router.post(
  "/",
  authenticate,
  validate({ body: reportSchema }),
  asyncHandler(async (req, res) => {
    const { articleId, claimId, reason, description } = req.body

    const article = await Article.findById(articleId).select("_id").lean()
    if (!article) throw new NotFoundError("Article")

    const existing = await Report.findOne({ article: articleId, reporter: req.user!._id }).lean()
    if (existing) throw new ConflictError("You have already reported this article")

    const report = await Report.create({
      article: articleId,
      claim: claimId,
      reporter: req.user!._id,
      reason,
      description,
    })
    await Article.updateOne({ _id: articleId }, { $inc: { reportCount: 1 } })

    res.status(201).json({ success: true, data: { report } })
  }),
)

router.get(
  "/",
  authenticate,
  requireRole("moderator"),
  validate({ query: paginationSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit } = req.query as unknown as { page: number; limit: number }
    res.json({
      success: true,
      data: await paginate<IReport>(Report, { status: "open" }, { page, limit }, { sort: { createdAt: 1 } }),
    })
  }),
)

/** Accepting a report about a wrong verdict pushes that verdict back into the queue. */
router.post(
  "/:id/resolve",
  authenticate,
  requireRole("moderator"),
  validate({ params: idParamSchema, body: resolveReportSchema }),
  asyncHandler(async (req, res) => {
    const report = await Report.findById(req.params.id)
    if (!report) throw new NotFoundError("Report")

    report.status = req.body.status
    report.resolvedBy = req.user!._id
    report.resolvedAt = new Date()
    report.resolutionNote = req.body.resolutionNote
    await report.save()

    if (req.body.status === "accepted" && report.claim && report.reason === "wrong_verdict") {
      const claim = await Claim.findById(report.claim).select("currentVerdict").lean()
      if (claim?.currentVerdict) await queueForReview(claim.currentVerdict, "accepted user report")
    }

    res.json({ success: true, data: { report } })
  }),
)

export default router
