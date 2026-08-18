import { describe, expect, it } from "vitest"
import { isDisputed, nextSourceCredibility, scoreArticle } from "../../src/services/scoring"

describe("scoreArticle", () => {
  it("returns null when there is nothing to judge", () => {
    expect(scoreArticle({ verdicts: [], manipulationFlags: [] })).toBeNull()
  })

  it("scores an article of supported claims highly", () => {
    const score = scoreArticle({
      verdicts: [
        { label: "supported", confidence: 0.9 },
        { label: "supported", confidence: 0.85 },
      ],
      manipulationFlags: [],
    })
    expect(score).toBeGreaterThan(85)
  })

  it("scores an article of refuted claims near the floor", () => {
    const score = scoreArticle({
      verdicts: [
        { label: "refuted", confidence: 0.9 },
        { label: "refuted", confidence: 0.8 },
      ],
      manipulationFlags: [],
    })
    expect(score).toBeLessThan(15)
  })

  it("treats unverifiable as neutral rather than false", () => {
    const unverifiable = scoreArticle({
      verdicts: [{ label: "unverifiable", confidence: 0.5 }],
      manipulationFlags: [],
    })
    const refuted = scoreArticle({ verdicts: [{ label: "refuted", confidence: 0.5 }], manipulationFlags: [] })
    expect(unverifiable).toBeGreaterThan(refuted!)
    expect(unverifiable).toBeGreaterThan(40)
  })

  it("lets a confident verdict outweigh an uncertain one", () => {
    const score = scoreArticle({
      verdicts: [
        { label: "refuted", confidence: 0.95 },
        { label: "supported", confidence: 0.3 },
      ],
      manipulationFlags: [],
    })
    expect(score).toBeLessThan(50)
  })

  it("penalises manipulation but caps the damage", () => {
    const clean = scoreArticle({
      verdicts: [{ label: "supported", confidence: 0.9 }],
      manipulationFlags: [],
    })!
    const flagged = scoreArticle({
      verdicts: [{ label: "supported", confidence: 0.9 }],
      manipulationFlags: Array.from({ length: 20 }, () => ({ severity: "high" as const })),
    })!
    expect(clean - flagged).toBeLessThanOrEqual(25)
    expect(flagged).toBeLessThan(clean)
  })

  it("stays inside 0-100", () => {
    const score = scoreArticle({
      verdicts: [{ label: "refuted", confidence: 1 }],
      manipulationFlags: Array.from({ length: 10 }, () => ({ severity: "high" as const })),
    })!
    expect(score).toBeGreaterThanOrEqual(0)
    expect(score).toBeLessThanOrEqual(100)
  })
})

describe("nextSourceCredibility", () => {
  it("moves slowly for an established publisher", () => {
    const next = nextSourceCredibility(80, 10, 100)
    expect(next).toBeGreaterThan(78)
    expect(next).toBeLessThan(80)
  })

  it("moves faster when there is little history", () => {
    expect(nextSourceCredibility(50, 10, 1)).toBeLessThan(45)
  })
})

describe("isDisputed", () => {
  it("ignores a lone dissenter", () => {
    expect(isDisputed(0, 1)).toBe(false)
  })

  it("flags a clear majority disagreeing with enough weight", () => {
    expect(isDisputed(1, 5)).toBe(true)
  })

  it("does not flag a close split", () => {
    expect(isDisputed(5, 5)).toBe(false)
  })
})
