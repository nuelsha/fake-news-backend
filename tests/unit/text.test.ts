import { describe, expect, it } from "vitest"
import {
  canonicalizeUrl,
  claimFingerprint,
  contentHash,
  domainOf,
  escapeRegex,
  truncate,
} from "../../src/lib/text"

describe("claimFingerprint", () => {
  it("collapses casing, punctuation and whitespace into one identity", () => {
    const a = claimFingerprint("The vaccine causes autism.")
    const b = claimFingerprint("the   vaccine causes autism")
    expect(a).toBe(b)
  })

  it("keeps genuinely different claims apart", () => {
    expect(claimFingerprint("Turnout rose 4 percent")).not.toBe(claimFingerprint("Turnout fell 4 percent"))
  })
})

describe("contentHash", () => {
  it("is stable across whitespace differences", () => {
    expect(contentHash("Title", "Body  text")).toBe(contentHash("Title", "Body text"))
  })

  it("changes when the content changes", () => {
    expect(contentHash("Title", "Body")).not.toBe(contentHash("Title", "Other body"))
  })
})

describe("escapeRegex", () => {
  it("neutralises a pattern that would otherwise backtrack catastrophically", () => {
    const hostile = "(a+)+$"
    const pattern = new RegExp(escapeRegex(hostile))
    expect(pattern.test("(a+)+$")).toBe(true)
    expect(pattern.test("aaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe(false)
  })
})

describe("canonicalizeUrl", () => {
  it("strips tracking parameters and fragments", () => {
    expect(canonicalizeUrl("https://example.com/story?utm_source=twitter&id=7#top")).toBe(
      "https://example.com/story?id=7",
    )
  })

  it("resolves two shares of the same article to one URL", () => {
    const a = canonicalizeUrl("https://example.com/story/?fbclid=abc")
    const b = canonicalizeUrl("https://example.com/story")
    expect(a).toBe(b)
  })
})

describe("domainOf", () => {
  it("drops the www prefix", () => {
    expect(domainOf("https://www.Reuters.com/article/1")).toBe("reuters.com")
  })

  it("returns an empty string for junk rather than throwing", () => {
    expect(domainOf("not a url")).toBe("")
  })
})

describe("truncate", () => {
  it("leaves short strings alone", () => {
    expect(truncate("short", 20)).toBe("short")
  })

  it("caps at the requested length", () => {
    expect(truncate("abcdefghij", 5)).toHaveLength(5)
  })
})
