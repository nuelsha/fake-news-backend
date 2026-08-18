import type { Express } from "express"
import request from "supertest"
import { createApp } from "../src/app"
import { User, type Role, type UserDocument } from "../src/models"

let app: Express | null = null

export function api(): Express {
  app ??= createApp()
  return app
}

export const STRONG_PASSWORD = "correct-horse-battery-7"

export async function createUser(
  overrides: Partial<{
    username: string
    email: string
    password: string
    role: Role
    reputation: number
  }> = {},
): Promise<UserDocument> {
  const suffix = Math.random().toString(36).slice(2, 8)
  return User.create({
    username: overrides.username ?? `user_${suffix}`,
    email: overrides.email ?? `${suffix}@example.com`,
    password: overrides.password ?? STRONG_PASSWORD,
    role: overrides.role ?? "user",
    reputation: overrides.reputation ?? 0,
  })
}

/** Registers a user through the API so the returned token is a real one. */
export async function signUp(role: Role = "user") {
  const suffix = Math.random().toString(36).slice(2, 8)
  const email = `${suffix}@example.com`

  const response = await request(api())
    .post("/api/v1/auth/register")
    .send({ username: `user_${suffix}`, email, password: STRONG_PASSWORD })
    .expect(201)

  if (role !== "user") {
    await User.updateOne({ email }, { $set: { role } })
  }

  return {
    email,
    userId: response.body.data.user._id as string,
    accessToken: response.body.data.accessToken as string,
    refreshToken: response.body.data.refreshToken as string,
    auth: { Authorization: `Bearer ${response.body.data.accessToken}` },
  }
}
