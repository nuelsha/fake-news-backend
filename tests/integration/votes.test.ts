import request from "supertest"
import { describe, expect, it } from "vitest"
import { Article, Claim, User, Verdict } from "../../src/models"
import { contentHash } from "../../src/lib/text"
import { api, signUp } from "../helpers"

async function seedVerdict(submittedBy: string) {
  const article = await Article.create({
    title: "Seeded article",
    body: "A body long enough to be a plausible article for the purposes of this test.",
    submittedBy,
    contentHash: contentHash("Seeded article", String(Math.random())),
    status: "analyzed",
  })

  const claim = await Claim.create({
    article: article._id,
    text: "A checkable assertion",
    fingerprint: `f${Math.random().toString(36).slice(2)}`.padEnd(64, "0"),
  })

  const verdict = await Verdict.create({
    claim: claim._id,
    article: article._id,
    label: "supported",
    confidence: 0.8,
    rationale: "Because the evidence says so, at sufficient length to pass validation.",
    authorType: "ai",
  })

  await Claim.updateOne({ _id: claim._id }, { $set: { currentVerdict: verdict._id } })
  return { article, claim, verdict }
}

describe("POST /api/v1/votes", () => {
  it("adds, changes, and removes a vote", async () => {
    const author = await signUp()
    const voter = await signUp()
    const { verdict } = await seedVerdict(author.userId)
    const body = { targetType: "Verdict", targetId: String(verdict._id) }

    const added = await request(api())
      .post("/api/v1/votes")
      .set(voter.auth)
      .send({ ...body, voteType: "agree" })
      .expect(200)
    expect(added.body.data.action).toBe("added")
    expect(added.body.data.tally.agreeCount).toBe(1)

    const changed = await request(api())
      .post("/api/v1/votes")
      .set(voter.auth)
      .send({ ...body, voteType: "disagree" })
      .expect(200)
    expect(changed.body.data.action).toBe("changed")
    expect(changed.body.data.tally.agreeCount).toBe(0)
    expect(changed.body.data.tally.disagreeCount).toBe(1)

    const removed = await request(api())
      .post("/api/v1/votes")
      .set(voter.auth)
      .send({ ...body, voteType: "disagree" })
      .expect(200)
    expect(removed.body.data.action).toBe("removed")
    expect(removed.body.data.tally.disagreeCount).toBe(0)
  })

  it("keeps the tally consistent with the votes that produced it", async () => {
    const author = await signUp()
    const { verdict } = await seedVerdict(author.userId)

    for (let index = 0; index < 3; index += 1) {
      const voter = await signUp()
      await request(api())
        .post("/api/v1/votes")
        .set(voter.auth)
        .send({ targetType: "Verdict", targetId: String(verdict._id), voteType: "agree" })
        .expect(200)
    }

    const stored = await Verdict.findById(verdict._id).lean()
    expect(stored!.community.agreeCount).toBe(3)
    expect(stored!.community.agreeWeight).toBeGreaterThan(0)
  })

  it("weights a high-reputation voter more heavily", async () => {
    const author = await signUp()
    const voter = await signUp()
    await User.updateOne({ _id: voter.userId }, { $set: { reputation: 10_000 } })
    const { verdict } = await seedVerdict(author.userId)

    const response = await request(api())
      .post("/api/v1/votes")
      .set(voter.auth)
      .send({ targetType: "Verdict", targetId: String(verdict._id), voteType: "agree" })
      .expect(200)

    expect(response.body.data.tally.agreeWeight).toBeGreaterThan(1)
  })

  it("flags a verdict as disputed once disagreement is heavy enough", async () => {
    const author = await signUp()
    const { verdict } = await seedVerdict(author.userId)

    for (let index = 0; index < 4; index += 1) {
      const voter = await signUp()
      await request(api())
        .post("/api/v1/votes")
        .set(voter.auth)
        .send({ targetType: "Verdict", targetId: String(verdict._id), voteType: "disagree" })
        .expect(200)
    }

    const stored = await Verdict.findById(verdict._id).lean()
    expect(stored!.disputed).toBe(true)
    expect(stored!.reviewStatus).toBe("queued")
  })

  it("refuses a vote on your own submission", async () => {
    const author = await signUp()
    const { article } = await seedVerdict(author.userId)

    await request(api())
      .post("/api/v1/votes")
      .set(author.auth)
      .send({ targetType: "Article", targetId: String(article._id), voteType: "agree" })
      .expect(403)
  })

  it("rejects a malformed target id before touching the database", async () => {
    const voter = await signUp()
    await request(api())
      .post("/api/v1/votes")
      .set(voter.auth)
      .send({ targetType: "Verdict", targetId: "not-an-id", voteType: "agree" })
      .expect(422)
  })
})
