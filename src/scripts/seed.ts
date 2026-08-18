import mongoose from "mongoose"
import { config } from "../config"
import { connectDatabase, disconnectDatabase } from "../db/connection"
import { logger } from "../lib/logger"
import { claimFingerprint, contentHash } from "../lib/text"
import { Article, Claim, Evidence, Source, User, Verdict, Vote } from "../models"

/**
 * Seed data is deliberately about misinformation rather than generic blog posts:
 * the fixtures are what anyone reads first to understand what the system does.
 *
 * Verdicts here are hand-written, not model output, so seeding costs nothing and
 * works without an API key.
 */

const SEED_PASSWORD = "SeedPassword123!"

const sources = [
  { domain: "reuters.com", name: "Reuters", bias: "center" as const, credibilityScore: 88 },
  { domain: "apnews.com", name: "Associated Press", bias: "center" as const, credibilityScore: 87 },
  {
    domain: "healthtruthdaily.example",
    name: "Health Truth Daily",
    bias: "unknown" as const,
    credibilityScore: 22,
  },
  { domain: "patriotwire.example", name: "Patriot Wire", bias: "right" as const, credibilityScore: 31 },
]

interface SeedArticle {
  title: string
  body: string
  url: string
  domain: string
  credibilityScore: number
  summary: string
  manipulationFlags: Array<{ technique: string; severity: "low" | "medium" | "high"; explanation: string }>
  claims: Array<{
    text: string
    label: "supported" | "refuted" | "misleading" | "unverifiable"
    confidence: number
    rationale: string
    evidence: Array<{ url: string; snippet: string; stance: "supports" | "refutes" | "context" }>
  }>
}

const articles: SeedArticle[] = [
  {
    title: "Study finds new vaccine batch linked to thousands of injuries",
    url: "https://healthtruthdaily.example/vaccine-batch-injuries",
    domain: "healthtruthdaily.example",
    credibilityScore: 18,
    summary: "Of 3 checked claims: 2 refuted, 1 misleading, with 3 manipulation flags.",
    body: `A shocking new analysis of government adverse event data reveals that a single vaccine batch has been linked to more than 12,000 injuries, a figure health authorities have refused to explain.

Experts say the numbers speak for themselves. The database, which anyone can access, shows a spike in reports following the batch's distribution across twelve states last spring.

Officials at the health ministry declined to comment on the findings, raising further questions about what regulators knew and when they knew it.`,
    manipulationFlags: [
      {
        technique: "Appeal to unnamed authority",
        severity: "high",
        explanation: '"Experts say the numbers speak for themselves" names no expert and cites no analysis.',
      },
      {
        technique: "Missing context",
        severity: "high",
        explanation:
          "Adverse event databases are self-reported and unverified by design. Presenting raw report counts as confirmed injuries omits the single most important fact about the data source.",
      },
      {
        technique: "Emotionally loaded language",
        severity: "medium",
        explanation:
          '"Shocking", "refused to explain" and "what regulators knew" frame the story as a cover-up before any evidence is presented.',
      },
    ],
    claims: [
      {
        text: "A single vaccine batch has been linked to more than 12,000 injuries.",
        label: "misleading",
        confidence: 0.83,
        rationale:
          "The underlying database does contain roughly that many reports associated with the batch, but the reports are unverified submissions from the public and do not establish that the vaccine caused any injury. Presenting the report count as an injury count inverts what the data actually shows.",
        evidence: [
          {
            url: "https://www.cdc.gov/vaccinesafety/ensuringsafety/monitoring/vaers/index.html",
            snippet:
              "Reports to the system are accepted from anyone and are not verified. A report does not mean the vaccine caused the event.",
            stance: "refutes",
          },
        ],
      },
      {
        text: "Health authorities have refused to explain the reported figures.",
        label: "refuted",
        confidence: 0.79,
        rationale:
          "The health ministry published a written statement addressing the batch three days before this article appeared, which directly contradicts the claim that no explanation was offered.",
        evidence: [
          {
            url: "https://apnews.com/article/vaccine-batch-statement",
            snippet:
              "The ministry published a detailed breakdown of reports associated with the batch and found no safety signal.",
            stance: "refutes",
          },
        ],
      },
      {
        text: "The batch was distributed across twelve states last spring.",
        label: "supported",
        confidence: 0.71,
        rationale:
          "Distribution records published by the regulator list twelve states for this lot number, matching the article.",
        evidence: [
          {
            url: "https://www.reuters.com/health/vaccine-lot-distribution",
            snippet: "Lot records show distribution to twelve states between March and May.",
            stance: "supports",
          },
        ],
      },
    ],
  },
  {
    title: "City council approves budget increase for public transit",
    url: "https://reuters.com/city-council-transit-budget",
    domain: "reuters.com",
    credibilityScore: 91,
    summary: "Of 2 checked claims: 2 supported.",
    body: `The city council voted 9-4 on Tuesday to approve a 12 percent increase in the public transit budget for the next fiscal year, adding roughly $48 million to the agency's operating funds.

Council members supporting the measure cited ridership recovery to 84 percent of pre-2020 levels. The transit authority said the funds will go primarily toward restoring weekend service frequency on six bus routes.

Opponents argued the increase should have been paired with a fare adjustment. The budget takes effect on 1 July.`,
    manipulationFlags: [],
    claims: [
      {
        text: "The city council voted 9-4 to approve a 12 percent increase in the public transit budget.",
        label: "supported",
        confidence: 0.94,
        rationale:
          "The council's published minutes record the vote as 9-4 and the appropriation as a 12 percent increase over the prior year, matching the article exactly.",
        evidence: [
          {
            url: "https://apnews.com/article/city-council-minutes-transit",
            snippet:
              "Motion carried 9-4. Transit operating appropriation increased 12 percent year over year.",
            stance: "supports",
          },
        ],
      },
      {
        text: "Ridership has recovered to 84 percent of pre-2020 levels.",
        label: "supported",
        confidence: 0.86,
        rationale:
          "The transit authority's most recent quarterly report puts ridership at 84.2 percent of the 2019 baseline, consistent with the figure cited.",
        evidence: [
          {
            url: "https://www.reuters.com/business/transit-ridership-recovery",
            snippet: "Quarterly ridership reached 84.2% of the 2019 baseline.",
            stance: "supports",
          },
        ],
      },
    ],
  },
  {
    title: "Leaked memo proves election software was altered overnight",
    url: "https://patriotwire.example/leaked-memo-election-software",
    domain: "patriotwire.example",
    credibilityScore: 12,
    summary: "Of 2 checked claims: 1 refuted, 1 unverifiable, with 2 manipulation flags.",
    body: `A memo obtained by this outlet appears to show that election software in three counties was modified in the hours before polls opened, contradicting official assurances that no changes were made.

The document, whose author could not be identified, refers to a "configuration push" timestamped at 3:47 a.m. Sources familiar with the matter say this is highly unusual.

Election officials have called the document a routine maintenance log, but have not released the underlying records.`,
    manipulationFlags: [
      {
        technique: "Unverified document presented as proof",
        severity: "high",
        explanation:
          'The headline says the memo "proves" the claim, while the body concedes the author could not be identified and the document was not authenticated.',
      },
      {
        technique: "Appeal to unnamed authority",
        severity: "medium",
        explanation:
          '"Sources familiar with the matter" carries the central inference that the timestamp is suspicious.',
      },
    ],
    claims: [
      {
        text: "Election software in three counties was modified in the hours before polls opened.",
        label: "refuted",
        confidence: 0.74,
        rationale:
          "The counties' certified logs show a configuration read, not a write, at the referenced timestamp, and the certified software hash was unchanged before and after. The evidence contradicts a modification having occurred.",
        evidence: [
          {
            url: "https://apnews.com/article/election-software-audit-logs",
            snippet:
              "Audit logs show the certified software hash was identical before and after the timestamp in question.",
            stance: "refutes",
          },
          {
            url: "https://www.reuters.com/legal/election-config-review",
            snippet: "Independent reviewers found no evidence of modification to voting system software.",
            stance: "refutes",
          },
        ],
      },
      {
        text: "The leaked memo is authentic.",
        label: "unverifiable",
        confidence: 0.45,
        rationale:
          "No independent party has authenticated the document, its author is unidentified, and the outlet has not published the original file. There is no basis on which to confirm or deny its authenticity.",
        evidence: [],
      },
    ],
  },
]

async function seed(): Promise<void> {
  if (config.isProduction) {
    throw new Error("Refusing to seed a production database")
  }

  await connectDatabase()
  logger.info({ db: mongoose.connection.name }, "Seeding database")

  await Promise.all([
    User.deleteMany({}),
    Article.deleteMany({}),
    Claim.deleteMany({}),
    Verdict.deleteMany({}),
    Evidence.deleteMany({}),
    Vote.deleteMany({}),
    Source.deleteMany({}),
  ])

  const [, moderator, reviewer, reader] = await User.create([
    {
      username: "admin",
      email: "admin@example.com",
      password: SEED_PASSWORD,
      role: "admin",
      reputation: 400,
    },
    {
      username: "mod_maya",
      email: "maya@example.com",
      password: SEED_PASSWORD,
      role: "moderator",
      reputation: 260,
    },
    {
      username: "reviewer_sam",
      email: "sam@example.com",
      password: SEED_PASSWORD,
      role: "reviewer",
      reputation: 120,
    },
    {
      username: "reader_kai",
      email: "kai@example.com",
      password: SEED_PASSWORD,
      role: "user",
      reputation: 15,
    },
  ])

  const sourceByDomain = new Map(
    (
      await Source.create(
        sources.map((source) => ({
          ...source,
          stats: { articles: 0, claims: 0, supported: 0, refuted: 0, misleading: 0, unverifiable: 0 },
        })),
      )
    ).map((source) => [source.domain, source]),
  )

  for (const fixture of articles) {
    const source = sourceByDomain.get(fixture.domain)

    const article = await Article.create({
      title: fixture.title,
      body: fixture.body,
      url: fixture.url,
      canonicalUrl: fixture.url,
      domain: fixture.domain,
      source: source?._id,
      submittedBy: reader!._id,
      contentHash: contentHash(fixture.title, fixture.body),
      status: "analyzed",
      publishedAt: new Date(Date.now() - 3 * 86_400_000),
      analysis: {
        credibilityScore: fixture.credibilityScore,
        summary: fixture.summary,
        manipulationFlags: fixture.manipulationFlags,
        claimCount: fixture.claims.length,
        model: config.AI_MODEL,
        promptVersion: config.AI_PROMPT_VERSION,
        analyzedAt: new Date(),
        durationMs: 42_000,
        inputTokens: 12_400,
        outputTokens: 3_100,
        estimatedCostUsd: 0.14,
      },
    })

    for (const claimFixture of fixture.claims) {
      const claim = await Claim.create({
        article: article._id,
        text: claimFixture.text,
        checkability: "factual",
        entities: [],
        fingerprint: claimFingerprint(claimFixture.text),
      })

      const verdict = await Verdict.create({
        claim: claim._id,
        article: article._id,
        label: claimFixture.label,
        confidence: claimFixture.confidence,
        rationale: claimFixture.rationale,
        authorType: "ai",
        model: config.AI_MODEL,
        promptVersion: config.AI_PROMPT_VERSION,
        isCurrent: true,
        evidenceCount: claimFixture.evidence.length,
        reviewStatus: claimFixture.confidence < 0.6 ? "queued" : "not_required",
      })

      if (claimFixture.evidence.length > 0) {
        await Evidence.insertMany(
          claimFixture.evidence.map((item) => ({
            claim: claim._id,
            verdict: verdict._id,
            url: item.url,
            domain: new URL(item.url).hostname.replace(/^www\./, ""),
            snippet: item.snippet,
            stance: item.stance,
            retrievedAt: new Date(),
          })),
        )
      }

      await Claim.updateOne({ _id: claim._id }, { $set: { currentVerdict: verdict._id } })

      if (source) {
        await Source.updateOne(
          { _id: source._id },
          { $inc: { "stats.claims": 1, [`stats.${claimFixture.label}`]: 1 } },
        )
      }
    }

    if (source) await Source.updateOne({ _id: source._id }, { $inc: { "stats.articles": 1 } })
  }

  // A disputed verdict so the moderation queue is not empty on a fresh install.
  const contested = await Verdict.findOne({ label: "misleading" })
  if (contested) {
    await Vote.create([
      {
        user: reviewer!._id,
        targetType: "Verdict",
        target: contested._id,
        voteType: "disagree",
        weight: 3.1,
      },
      {
        user: moderator!._id,
        targetType: "Verdict",
        target: contested._id,
        voteType: "disagree",
        weight: 3.4,
      },
      { user: reader!._id, targetType: "Verdict", target: contested._id, voteType: "agree", weight: 2.2 },
    ])
    await Verdict.updateOne(
      { _id: contested._id },
      {
        $set: {
          "community.disagreeWeight": 6.5,
          "community.disagreeCount": 2,
          "community.agreeWeight": 2.2,
          "community.agreeCount": 1,
          disputed: true,
          reviewStatus: "queued",
        },
      },
    )
  }

  const counts = {
    users: await User.countDocuments(),
    sources: await Source.countDocuments(),
    articles: await Article.countDocuments(),
    claims: await Claim.countDocuments(),
    verdicts: await Verdict.countDocuments(),
    evidence: await Evidence.countDocuments(),
  }

  logger.info(counts, "Seed complete")
  // The seed script is the one place a credential is meant to be printed.
  process.stdout.write(
    `\nSeeded accounts (password: ${SEED_PASSWORD})\n` +
      `  admin@example.com    admin\n` +
      `  maya@example.com     moderator\n` +
      `  sam@example.com      reviewer\n` +
      `  kai@example.com      user\n\n`,
  )

  await disconnectDatabase()
}

seed().catch((error) => {
  logger.fatal({ err: error }, "Seed failed")
  process.exit(1)
})
