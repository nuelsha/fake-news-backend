import { Router } from "express"
import type { FilterQuery, SortOrder } from "mongoose"
import { asyncHandler } from "../../lib/asyncHandler"
import { paginate } from "../../lib/pagination"
import { escapeRegex } from "../../lib/text"
import { authenticate, authenticateAny, optionalAuth, requireRole } from "../../middleware/auth"
import { analysisRateLimit } from "../../middleware/rateLimit"
import { idParamSchema, validate } from "../../middleware/validate"
import { Article, type IArticle } from "../../models"
import { listArticlesSchema, searchSchema, submitTextSchema, submitUrlSchema } from "../../schemas"
import * as articleService from "../../services/articleService"

const router = Router()

const SORTS: Record<string, Record<string, SortOrder>> = {
  recent: { createdAt: -1 },
  score_asc: { "analysis.credibilityScore": 1, createdAt: -1 },
  score_desc: { "analysis.credibilityScore": -1, createdAt: -1 },
}

router.get(
  "/",
  authenticateAny("read:articles"),
  validate({ query: listArticlesSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit, status, domain, search, minScore, maxScore, sort } = req.query as unknown as {
      page: number
      limit: number
      status?: IArticle["status"]
      domain?: string
      search?: string
      minScore?: number
      maxScore?: number
      sort: keyof typeof SORTS
    }

    const filter: FilterQuery<IArticle> = {}
    if (status) filter.status = status
    if (domain) filter.domain = domain.toLowerCase()
    // Escaped, so a crafted pattern cannot turn this into a CPU exhaustion attack.
    if (search) filter.title = { $regex: escapeRegex(search), $options: "i" }
    if (minScore !== undefined || maxScore !== undefined) {
      filter["analysis.credibilityScore"] = {
        ...(minScore !== undefined && { $gte: minScore }),
        ...(maxScore !== undefined && { $lte: maxScore }),
      }
    }

    const result = await paginate<IArticle>(
      Article,
      filter,
      { page, limit },
      {
        sort: SORTS[sort] ?? SORTS.recent,
        select: "-body",
        populate: { path: "source", select: "domain name credibilityScore" },
      },
    )

    res.json({ success: true, data: result })
  }),
)

/** Full-text search over titles and bodies, backed by the Mongo text index. */
router.get(
  "/search",
  authenticateAny("read:articles"),
  validate({ query: searchSchema }),
  asyncHandler(async (req, res) => {
    const { q, page, limit } = req.query as unknown as { q: string; page: number; limit: number }

    const [items, totalItems] = await Promise.all([
      Article.find({ $text: { $search: q } }, { score: { $meta: "textScore" } })
        .sort({ score: { $meta: "textScore" } })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("-body")
        .lean(),
      Article.countDocuments({ $text: { $search: q } }),
    ])

    res.json({
      success: true,
      data: {
        items,
        pagination: {
          currentPage: page,
          totalPages: Math.max(1, Math.ceil(totalItems / limit)),
          totalItems,
          itemsPerPage: limit,
          hasNextPage: page * limit < totalItems,
          hasPrevPage: page > 1,
        },
      },
    })
  }),
)

router.get(
  "/mine",
  authenticate,
  validate({ query: listArticlesSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit } = req.query as unknown as { page: number; limit: number }
    const result = await paginate<IArticle>(
      Article,
      { submittedBy: req.user!._id },
      { page, limit },
      { select: "-body" },
    )
    res.json({ success: true, data: result })
  }),
)

/**
 * Returns 202 rather than 200: the article exists, but its verdicts do not yet.
 * Clients poll `/articles/:id/status` or subscribe to the analysis.completed webhook.
 */
router.post(
  "/",
  authenticate,
  analysisRateLimit,
  validate({ body: submitUrlSchema }),
  asyncHandler(async (req, res) => {
    const { article, created } = await articleService.submitByUrl(req.body.url, req.user!._id)
    res.status(created ? 202 : 200).json({
      success: true,
      data: {
        articleId: String(article._id),
        status: article.status,
        reused: !created,
        statusUrl: `/api/v1/articles/${article._id}/status`,
      },
    })
  }),
)

router.post(
  "/text",
  authenticate,
  analysisRateLimit,
  validate({ body: submitTextSchema }),
  asyncHandler(async (req, res) => {
    const { article, created } = await articleService.submitByText(req.body, req.user!._id)
    res.status(created ? 202 : 200).json({
      success: true,
      data: {
        articleId: String(article._id),
        status: article.status,
        reused: !created,
        statusUrl: `/api/v1/articles/${article._id}/status`,
      },
    })
  }),
)

/** Cheap endpoint designed to be polled while an analysis runs. */
router.get(
  "/:id/status",
  authenticateAny("read:articles"),
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const article = await Article.findById(req.params.id)
      .select("status analysis.claimCount analysis.credibilityScore analysis.error analysis.analyzedAt")
      .lean()

    if (!article) {
      res.status(404).json({ success: false, error: { code: "not_found", message: "Article not found" } })
      return
    }

    res.json({
      success: true,
      data: {
        status: article.status,
        claimCount: article.analysis.claimCount,
        credibilityScore: article.analysis.credibilityScore ?? null,
        analyzedAt: article.analysis.analyzedAt ?? null,
        error: article.analysis.error ?? null,
      },
    })
  }),
)

/** The whole report: article, claims, verdicts, and the evidence behind each one. */
router.get(
  "/:id",
  optionalAuth,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await articleService.getArticleReport(req.params.id!) })
  }),
)

router.post(
  "/:id/reanalyze",
  authenticate,
  requireRole("moderator"),
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    await articleService.requestReanalysis(req.params.id!)
    res.status(202).json({ success: true, data: { message: "Re-analysis queued" } })
  }),
)

export default router
