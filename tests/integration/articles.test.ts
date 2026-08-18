import request from "supertest"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Article } from "../../src/models"
import { api, signUp } from "../helpers"

// Submitting queues an analysis; the pipeline itself is not what these cases are about.
vi.mock("../../src/queue/analysisQueue", () => ({
  enqueueAnalysis: vi.fn(async () => undefined),
  queueDepth: vi.fn(async () => null),
  closeQueue: vi.fn(async () => undefined),
}))

const ARTICLE = {
  title: "Council approves transit budget increase",
  body: "The city council voted 9-4 on Tuesday to approve a twelve percent increase in the public transit budget for the next fiscal year, adding roughly forty-eight million dollars to the agency's operating funds.",
}

describe("POST /api/v1/articles/text", () => {
  beforeEach(() => vi.clearAllMocks())

  it("accepts an article and returns 202 with a status URL", async () => {
    const user = await signUp()

    const response = await request(api())
      .post("/api/v1/articles/text")
      .set(user.auth)
      .send(ARTICLE)
      .expect(202)

    expect(response.body.data.status).toBe("pending")
    expect(response.body.data.reused).toBe(false)
    expect(response.body.data.statusUrl).toContain("/status")
  })

  it("reuses the existing analysis when the same text is submitted twice", async () => {
    const user = await signUp()

    const first = await request(api()).post("/api/v1/articles/text").set(user.auth).send(ARTICLE).expect(202)
    const second = await request(api()).post("/api/v1/articles/text").set(user.auth).send(ARTICLE).expect(200)

    expect(second.body.data.reused).toBe(true)
    expect(second.body.data.articleId).toBe(first.body.data.articleId)
    expect(await Article.countDocuments()).toBe(1)
  })

  it("rejects a body too short to contain claims", async () => {
    const user = await signUp()
    await request(api())
      .post("/api/v1/articles/text")
      .set(user.auth)
      .send({ title: "Too short", body: "Not enough." })
      .expect(422)
  })

  it("requires authentication", async () => {
    await request(api()).post("/api/v1/articles/text").send(ARTICLE).expect(401)
  })
})

describe("GET /api/v1/articles/:id", () => {
  it("returns the article with its claims", async () => {
    const user = await signUp()
    const created = await request(api())
      .post("/api/v1/articles/text")
      .set(user.auth)
      .send(ARTICLE)
      .expect(202)

    const report = await request(api()).get(`/api/v1/articles/${created.body.data.articleId}`).expect(200)

    expect(report.body.data.article.title).toBe(ARTICLE.title)
    expect(Array.isArray(report.body.data.claims)).toBe(true)
  })

  it("404s for an unknown id", async () => {
    await request(api()).get("/api/v1/articles/507f1f77bcf86cd799439011").expect(404)
  })

  it("400s for an id that is not an object id", async () => {
    await request(api()).get("/api/v1/articles/nonsense").expect(422)
  })
})

describe("GET /api/v1/articles", () => {
  it("does not treat a search string as a regular expression", async () => {
    const user = await signUp()
    await request(api()).post("/api/v1/articles/text").set(user.auth).send(ARTICLE).expect(202)

    // A pattern that would hang the server if it reached the engine unescaped.
    const response = await request(api())
      .get("/api/v1/articles")
      .query({ search: "(a+)+$".repeat(3) })
      .set(user.auth)
      .expect(200)

    expect(response.body.data.items).toHaveLength(0)
  })

  it("caps the page size", async () => {
    const user = await signUp()
    await request(api()).get("/api/v1/articles").query({ limit: 5000 }).set(user.auth).expect(422)
  })
})

describe("GET /api/v1/articles/:id/status", () => {
  it("reports progress without returning the article body", async () => {
    const user = await signUp()
    const created = await request(api())
      .post("/api/v1/articles/text")
      .set(user.auth)
      .send(ARTICLE)
      .expect(202)

    const status = await request(api())
      .get(`/api/v1/articles/${created.body.data.articleId}/status`)
      .set(user.auth)
      .expect(200)

    expect(status.body.data).toMatchObject({ status: "pending", claimCount: 0 })
    expect(status.body.data.body).toBeUndefined()
  })
})
