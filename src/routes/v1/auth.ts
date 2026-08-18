import { Router } from "express"
import { asyncHandler } from "../../lib/asyncHandler"
import { authenticate } from "../../middleware/auth"
import { authRateLimit } from "../../middleware/rateLimit"
import { validate } from "../../middleware/validate"
import { changePasswordSchema, loginSchema, refreshSchema, registerSchema } from "../../schemas"
import * as authService from "../../services/authService"
import { userStats } from "../../services/reputationService"

const router = Router()

const sessionContext = (req: { headers: Record<string, unknown>; ip?: string }) => ({
  userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
  ip: req.ip,
})

router.post(
  "/register",
  authRateLimit,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const { user, tokens } = await authService.register(req.body, sessionContext(req))
    res.status(201).json({ success: true, data: { user: user.toJSON(), ...tokens } })
  }),
)

router.post(
  "/login",
  authRateLimit,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { user, tokens } = await authService.login(req.body, sessionContext(req))
    res.json({ success: true, data: { user: user.toJSON(), ...tokens } })
  }),
)

router.post(
  "/refresh",
  validate({ body: refreshSchema }),
  asyncHandler(async (req, res) => {
    const tokens = await authService.refresh(req.body.refreshToken, sessionContext(req))
    res.json({ success: true, data: tokens })
  }),
)

router.post(
  "/logout",
  validate({ body: refreshSchema }),
  asyncHandler(async (req, res) => {
    await authService.logout(req.body.refreshToken)
    res.json({ success: true, data: { message: "Signed out" } })
  }),
)

router.post(
  "/logout-all",
  authenticate,
  asyncHandler(async (req, res) => {
    const revoked = await authService.logoutEverywhere(String(req.user!._id))
    res.json({ success: true, data: { revokedSessions: revoked } })
  }),
)

router.post(
  "/change-password",
  authenticate,
  validate({ body: changePasswordSchema }),
  asyncHandler(async (req, res) => {
    await authService.changePassword(req.user!, req.body.currentPassword, req.body.newPassword)
    res.json({ success: true, data: { message: "Password changed. All other sessions were signed out." } })
  }),
)

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const stats = await userStats(req.user!._id)
    res.json({ success: true, data: { user: req.user!.toJSON(), stats } })
  }),
)

export default router
