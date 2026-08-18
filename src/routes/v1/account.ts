import { Router } from "express"
import { asyncHandler } from "../../lib/asyncHandler"
import { NotFoundError } from "../../lib/errors"
import { authenticate, requireRole } from "../../middleware/auth"
import { idParamSchema, validate } from "../../middleware/validate"
import { AuditLog, User, Webhook } from "../../models"
import { createApiKeySchema, createWebhookSchema, updateRoleSchema, updateWebhookSchema } from "../../schemas"
import { issueKey, listKeys, revokeKey } from "../../services/apiKeyService"
import { leaderboard } from "../../services/reputationService"
import { generateWebhookSecret } from "../../services/webhookService"

const router = Router()

router.get(
  "/leaderboard",
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: { users: await leaderboard() } })
  }),
)

/* ---------------------------------- API keys --------------------------------- */

router.get(
  "/keys",
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: { keys: await listKeys(req.user!._id) } })
  }),
)

/** The plaintext key appears in this response and nowhere else, ever. */
router.post(
  "/keys",
  authenticate,
  validate({ body: createApiKeySchema }),
  asyncHandler(async (req, res) => {
    const key = await issueKey(req.user!._id, req.body)
    res.status(201).json({
      success: true,
      data: { ...key, warning: "Copy this key now. It cannot be retrieved again." },
    })
  }),
)

router.delete(
  "/keys/:id",
  authenticate,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    await revokeKey(req.user!._id, req.params.id!)
    res.json({ success: true, data: { message: "Key revoked" } })
  }),
)

/* ---------------------------------- Webhooks --------------------------------- */

router.get(
  "/webhooks",
  authenticate,
  asyncHandler(async (req, res) => {
    const webhooks = await Webhook.find({ owner: req.user!._id }).lean()
    res.json({ success: true, data: { webhooks } })
  }),
)

router.post(
  "/webhooks",
  authenticate,
  validate({ body: createWebhookSchema }),
  asyncHandler(async (req, res) => {
    const secret = generateWebhookSecret()
    const webhook = await Webhook.create({ ...req.body, owner: req.user!._id, secret })
    res.status(201).json({
      success: true,
      data: {
        webhook: { ...webhook.toObject(), secret: undefined },
        // Same rule as API keys: shown once, stored hashed nowhere else to read it.
        secret,
        signatureNote: "Deliveries carry X-Webhook-Signature = HMAC-SHA256(secret, timestamp + '.' + body)",
      },
    })
  }),
)

router.patch(
  "/webhooks/:id",
  authenticate,
  validate({ params: idParamSchema, body: updateWebhookSchema }),
  asyncHandler(async (req, res) => {
    const webhook = await Webhook.findOneAndUpdate(
      { _id: req.params.id, owner: req.user!._id },
      { $set: { ...req.body, ...(req.body.active === true && { failureCount: 0 }) } },
      { new: true },
    ).lean()
    if (!webhook) throw new NotFoundError("Webhook")
    res.json({ success: true, data: { webhook } })
  }),
)

router.delete(
  "/webhooks/:id",
  authenticate,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const result = await Webhook.deleteOne({ _id: req.params.id, owner: req.user!._id })
    if (result.deletedCount === 0) throw new NotFoundError("Webhook")
    res.json({ success: true, data: { message: "Webhook deleted" } })
  }),
)

/* ------------------------------- Administration ------------------------------ */

router.patch(
  "/users/:id/role",
  authenticate,
  requireRole("admin"),
  validate({ params: idParamSchema, body: updateRoleSchema }),
  asyncHandler(async (req, res) => {
    const user = await User.findByIdAndUpdate(req.params.id, { $set: { role: req.body.role } }, { new: true })
    if (!user) throw new NotFoundError("User")

    await AuditLog.create({
      actor: req.user!._id,
      action: "user.role_changed",
      targetType: "User",
      target: user._id,
      metadata: { role: req.body.role },
    })

    res.json({ success: true, data: { user: user.toJSON() } })
  }),
)

export default router
