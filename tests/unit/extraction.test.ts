import { describe, expect, it } from "vitest"
import { parseHtml } from "../../src/services/extractionService"
import { extractFromUrl } from "../../src/services/extractionService"
import { BadRequestError } from "../../src/lib/errors"

const page = `<!doctype html>
<html lang="en">
  <head>
    <title>Fallback title</title>
    <meta property="og:title" content="Council approves transit budget" />
    <meta name="description" content="The council voted 9-4 on Tuesday." />
    <meta name="author" content="J. Reporter" />
    <meta property="article:published_time" content="2026-03-04T10:00:00Z" />
    <link rel="canonical" href="https://news.example/story?utm_source=x" />
  </head>
  <body>
    <nav><p>Navigation links that should never appear in the body text at all</p></nav>
    <article>
      <p>The city council voted 9-4 on Tuesday to approve a twelve percent increase in the transit budget.</p>
      <p>Council members supporting the measure cited ridership recovery to 84 percent of pre-2020 levels.</p>
      <p>short</p>
    </article>
    <script>console.log("tracking")</script>
  </body>
</html>`

describe("parseHtml", () => {
  const result = parseHtml(page, "https://news.example/story")

  it("prefers the open-graph title over the document title", () => {
    expect(result.title).toBe("Council approves transit budget")
  })

  it("keeps only substantive paragraphs from the article container", () => {
    expect(result.body).toContain("voted 9-4")
    expect(result.body).toContain("ridership recovery")
    expect(result.body).not.toContain("short")
  })

  it("drops navigation and script content", () => {
    expect(result.body).not.toContain("Navigation links")
    expect(result.body).not.toContain("tracking")
  })

  it("reads metadata and canonicalises the canonical link", () => {
    expect(result.author).toBe("J. Reporter")
    expect(result.publishedAt?.toISOString()).toBe("2026-03-04T10:00:00.000Z")
    expect(result.canonicalUrl).toBe("https://news.example/story")
    expect(result.domain).toBe("news.example")
    expect(result.language).toBe("en")
  })

  it("refuses a page with no readable article text", () => {
    expect(() => parseHtml("<html><body><p>too short</p></body></html>", "https://x.example")).toThrow(
      BadRequestError,
    )
  })
})

describe("extractFromUrl", () => {
  // Submitting a URL makes the server issue a request; without this guard that is an
  // SSRF primitive aimed at whatever the host can reach.
  it.each([
    "http://localhost:8080/admin",
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/internal",
    "http://192.168.1.1/",
  ])("refuses to fetch %s", async (url) => {
    await expect(extractFromUrl(url)).rejects.toThrow(/private network/i)
  })

  it("refuses non-http protocols", async () => {
    await expect(extractFromUrl("file:///etc/passwd")).rejects.toThrow(/http and https/i)
  })
})
