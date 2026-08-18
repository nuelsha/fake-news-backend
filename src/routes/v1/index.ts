import { Router } from "express"
import accountRoutes from "./account"
import analyticsRoutes from "./analytics"
import articleRoutes from "./articles"
import authRoutes from "./auth"
import claimRoutes from "./claims"
import healthRoutes from "./health"
import moderationRoutes from "./moderation"
import reportRoutes from "./reports"
import sourceRoutes from "./sources"
import voteRoutes from "./votes"

const router = Router()

router.use("/health", healthRoutes)
router.use("/auth", authRoutes)
router.use("/articles", articleRoutes)
router.use("/claims", claimRoutes)
router.use("/votes", voteRoutes)
router.use("/sources", sourceRoutes)
router.use("/reports", reportRoutes)
router.use("/moderation", moderationRoutes)
router.use("/analytics", analyticsRoutes)
router.use("/", accountRoutes)

export default router
