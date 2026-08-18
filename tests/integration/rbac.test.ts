import request from "supertest"
import { describe, expect, it } from "vitest"
import { api, signUp } from "../helpers"

/**
 * The role middleware this replaces accepted a roles array and then called next()
 * unconditionally. These cases exist so that cannot silently come back.
 */
describe("role enforcement", () => {
  it("refuses the review queue to an ordinary user", async () => {
    const user = await signUp("user")
    const response = await request(api()).get("/api/v1/moderation/queue").set(user.auth).expect(403)
    expect(response.body.error.code).toBe("forbidden")
  })

  it("allows a reviewer into the review queue", async () => {
    const reviewer = await signUp("reviewer")
    await request(api()).get("/api/v1/moderation/queue").set(reviewer.auth).expect(200)
  })

  it("refuses the audit trail to a reviewer but allows a moderator", async () => {
    const reviewer = await signUp("reviewer")
    await request(api()).get("/api/v1/moderation/audit").set(reviewer.auth).expect(403)

    const moderator = await signUp("moderator")
    await request(api()).get("/api/v1/moderation/audit").set(moderator.auth).expect(200)
  })

  it("treats a higher role as satisfying a lower requirement", async () => {
    const admin = await signUp("admin")
    await request(api()).get("/api/v1/moderation/queue").set(admin.auth).expect(200)
  })

  it("keeps cost data to admins", async () => {
    const moderator = await signUp("moderator")
    await request(api()).get("/api/v1/analytics/cost").set(moderator.auth).expect(403)

    const admin = await signUp("admin")
    await request(api()).get("/api/v1/analytics/cost").set(admin.auth).expect(200)
  })
})

describe("removed endpoints", () => {
  it("no longer exposes an unauthenticated database reset", async () => {
    await request(api()).post("/test/reset-db").expect(404)
    await request(api()).post("/api/v1/test/reset-db").expect(404)
  })
})
