import request from "supertest"
import { describe, expect, it } from "vitest"
import { RefreshToken } from "../../src/models"
import { STRONG_PASSWORD, api, signUp } from "../helpers"

describe("POST /api/v1/auth/register", () => {
  it("creates an account and returns a token pair", async () => {
    const response = await request(api())
      .post("/api/v1/auth/register")
      .send({ username: "newcomer", email: "newcomer@example.com", password: STRONG_PASSWORD })
      .expect(201)

    expect(response.body.data.accessToken).toBeTruthy()
    expect(response.body.data.refreshToken).toBeTruthy()
    expect(response.body.data.user.password).toBeUndefined()
  })

  it("rejects a weak password", async () => {
    const response = await request(api())
      .post("/api/v1/auth/register")
      .send({ username: "weak", email: "weak@example.com", password: "12345678" })
      .expect(422)

    expect(response.body.error.code).toBe("validation_failed")
  })

  it("rejects a duplicate email", async () => {
    const user = await signUp()
    await request(api())
      .post("/api/v1/auth/register")
      .send({ username: "different", email: user.email, password: STRONG_PASSWORD })
      .expect(409)
  })
})

describe("POST /api/v1/auth/login", () => {
  it("signs in with correct credentials", async () => {
    const user = await signUp()
    const response = await request(api())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password: STRONG_PASSWORD })
      .expect(200)

    expect(response.body.data.accessToken).toBeTruthy()
  })

  it("gives the same answer for a wrong password and an unknown account", async () => {
    const user = await signUp()

    const wrongPassword = await request(api())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password: "definitely-not-the-password" })
      .expect(401)

    const unknownUser = await request(api())
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.com", password: STRONG_PASSWORD })
      .expect(401)

    expect(wrongPassword.body.error.message).toBe(unknownUser.body.error.message)
  })
})

describe("token lifecycle", () => {
  it("rotates the refresh token on use", async () => {
    const user = await signUp()

    const refreshed = await request(api())
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(200)

    expect(refreshed.body.data.refreshToken).not.toBe(user.refreshToken)
  })

  it("revokes every session when an already-used refresh token is replayed", async () => {
    const user = await signUp()

    await request(api()).post("/api/v1/auth/refresh").send({ refreshToken: user.refreshToken }).expect(200)

    // Second use of the same token: treated as a stolen credential, not a retry.
    await request(api()).post("/api/v1/auth/refresh").send({ refreshToken: user.refreshToken }).expect(401)

    const live = await RefreshToken.countDocuments({ user: user.userId, revokedAt: null })
    expect(live).toBe(0)
  })

  it("ends other sessions when the password changes", async () => {
    const user = await signUp()

    await request(api())
      .post("/api/v1/auth/change-password")
      .set(user.auth)
      .send({ currentPassword: STRONG_PASSWORD, newPassword: "a-completely-new-password-9" })
      .expect(200)

    await request(api()).post("/api/v1/auth/refresh").send({ refreshToken: user.refreshToken }).expect(401)
  })
})

describe("protected routes", () => {
  it("rejects a missing token", async () => {
    await request(api()).get("/api/v1/auth/me").expect(401)
  })

  it("rejects a malformed token", async () => {
    await request(api()).get("/api/v1/auth/me").set("Authorization", "Bearer nonsense").expect(401)
  })

  it("accepts a valid token", async () => {
    const user = await signUp()
    const response = await request(api()).get("/api/v1/auth/me").set(user.auth).expect(200)
    expect(response.body.data.user.username).toBeTruthy()
  })
})
