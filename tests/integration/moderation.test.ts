import request from "supertest"
import { describe, expect, it } from "vitest"
import { contentHash } from "../../src/lib/text"
import { Article, AuditLog, Claim, Evidence, Verdict } from "../../src/models"
import { api, signUp } from "../helpers"

async function seedLowConfidenceVerdict(submittedBy: string) {
  const article = await Article.create({
    title: "Contested article",
    body: "Body text for a contested article, long enough to be realistic for a test fixture.",
    submittedBy,
    contentHash: contentHash("Contested", String(Math.random())),
    status: "analyzed",
    analysis: { manipulationFlags: [], claimCount: 1 },
  })

  const claim = await Claim.create({
    article: article._id,
    text: "The memo is authentic",
    fingerprint: `a${Math.random().toString(36).slice(2)}`.padEnd(64, "0"),
  })

  const verdict = await Verdict.create({
    claim: claim._id,
    article: article._id,
    label: "unverifiable",
    confidence: 0.4,
    rationale: "No independent authentication of the document could be found anywhere.",
    authorType: "ai",
    model: "claude-opus-5",
    reviewStatus: "queued",
  })

  await Claim.updateOne({ _id: claim._id }, { $set: { currentVerdict: verdict._id } })
  return { article, claim, verdict }
}

describe("review workflow", () => {
  it("lists queued verdicts and lets a reviewer claim one", async () => {
    const submitter = await signUp()
    const reviewer = await signUp("reviewer")
    const { verdict } = await seedLowConfidenceVerdict(submitter.userId)

    const queue = await request(api()).get("/api/v1/moderation/queue").set(reviewer.auth).expect(200)
    expect(queue.body.data.items).toHaveLength(1)

    const claimed = await request(api())
      .post(`/api/v1/moderation/queue/${verdict._id}/claim`)
      .set(reviewer.auth)
      .expect(200)
    expect(claimed.body.data.verdict.reviewStatus).toBe("in_review")
  })

  it("supersedes the AI verdict rather than editing it", async () => {
    const submitter = await signUp()
    const reviewer = await signUp("reviewer")
    const { claim, verdict } = await seedLowConfidenceVerdict(submitter.userId)

    const resolved = await request(api())
      .post(`/api/v1/moderation/verdicts/${verdict._id}/resolve`)
      .set(reviewer.auth)
      .send({
        label: "refuted",
        confidence: 0.9,
        rationale: "The county published its audit logs, which directly contradict the claim as stated.",
        evidence: [
          {
            url: "https://apnews.com/article/audit-logs",
            snippet: "Audit logs show no modification to the certified software.",
            stance: "refutes",
          },
        ],
      })
      .expect(200)

    const replacement = resolved.body.data.verdict
    expect(replacement.authorType).toBe("human")
    expect(replacement.label).toBe("refuted")
    expect(replacement.supersedes).toBe(String(verdict._id))

    // The original survives as history, no longer current.
    const original = await Verdict.findById(verdict._id).lean()
    expect(original!.isCurrent).toBe(false)
    expect(original!.label).toBe("unverifiable")
    expect(original!.reviewStatus).toBe("resolved")

    // Exactly one current verdict per claim, enforced by the partial unique index.
    expect(await Verdict.countDocuments({ claim: claim._id, isCurrent: true })).toBe(1)

    const evidence = await Evidence.find({ verdict: replacement._id }).lean()
    expect(evidence).toHaveLength(1)
  })

  it("writes an audit entry naming the reviewer", async () => {
    const submitter = await signUp()
    const reviewer = await signUp("reviewer")
    const { verdict } = await seedLowConfidenceVerdict(submitter.userId)

    await request(api())
      .post(`/api/v1/moderation/verdicts/${verdict._id}/resolve`)
      .set(reviewer.auth)
      .send({
        label: "refuted",
        confidence: 0.9,
        rationale: "Documented in the county audit logs in detail.",
      })
      .expect(200)

    const entry = await AuditLog.findOne({ action: "verdict.resolved" }).lean()
    expect(String(entry!.actor)).toBe(reviewer.userId)
    expect(entry!.metadata).toMatchObject({ from: "unverifiable", to: "refuted" })
  })

  it("recomputes the article score after an override", async () => {
    const submitter = await signUp()
    const reviewer = await signUp("reviewer")
    const { article, verdict } = await seedLowConfidenceVerdict(submitter.userId)

    await request(api())
      .post(`/api/v1/moderation/verdicts/${verdict._id}/resolve`)
      .set(reviewer.auth)
      .send({ label: "refuted", confidence: 0.95, rationale: "Contradicted directly by the primary source." })
      .expect(200)

    const updated = await Article.findById(article._id).lean()
    expect(updated!.analysis.credibilityScore).toBeLessThan(20)
  })

  it("rejects a resolution with no reasoning", async () => {
    const submitter = await signUp()
    const reviewer = await signUp("reviewer")
    const { verdict } = await seedLowConfidenceVerdict(submitter.userId)

    await request(api())
      .post(`/api/v1/moderation/verdicts/${verdict._id}/resolve`)
      .set(reviewer.auth)
      .send({ label: "refuted", confidence: 0.9, rationale: "nope" })
      .expect(422)
  })
})
