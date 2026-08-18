import { config } from "../config"

const ok = (schema: Record<string, unknown>) => ({
  description: "Success",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: { success: { type: "boolean", example: true }, data: schema },
      },
    },
  },
})

const errorResponse = {
  description: "Error",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {},
              requestId: { type: "string" },
            },
          },
        },
      },
    },
  },
}

const paginationParams = [
  { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
]

/**
 * Hand-maintained rather than generated, so it stays readable. The zod schemas in
 * src/schemas are the enforcement; this is the description.
 */
export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Fake News Analysis API",
    version: "2.0.0",
    description:
      "Submit an article, get back the claims it makes, a verdict on each one with the evidence behind it, and a credibility score. AI produces the first verdict; the community and human reviewers correct it.",
  },
  servers: [{ url: "/api/v1" }],
  tags: [
    { name: "Auth" },
    { name: "Articles" },
    { name: "Claims" },
    { name: "Votes" },
    { name: "Sources" },
    { name: "Reports" },
    { name: "Moderation" },
    { name: "Analytics" },
    { name: "Account" },
    { name: "Health" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      apiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key" },
    },
    schemas: {
      Verdict: {
        type: "object",
        properties: {
          label: { type: "string", enum: ["supported", "refuted", "misleading", "unverifiable"] },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          rationale: { type: "string" },
          authorType: { type: "string", enum: ["ai", "human"] },
          model: { type: "string" },
          promptVersion: { type: "string" },
          disputed: { type: "boolean" },
          evidence: {
            type: "array",
            items: {
              type: "object",
              properties: {
                url: { type: "string" },
                snippet: { type: "string" },
                stance: { type: "string", enum: ["supports", "refutes", "context"] },
              },
            },
          },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/health/live": {
      get: { tags: ["Health"], security: [], summary: "Liveness probe", responses: { 200: ok({}) } },
    },
    "/health/ready": {
      get: {
        tags: ["Health"],
        security: [],
        summary: "Readiness probe",
        responses: { 200: ok({}), 503: errorResponse },
      },
    },

    "/auth/register": {
      post: {
        tags: ["Auth"],
        security: [],
        summary: "Create an account",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["username", "email", "password"],
                properties: {
                  username: { type: "string", minLength: 3, maxLength: 30 },
                  email: { type: "string", format: "email" },
                  password: { type: "string", minLength: 10 },
                },
              },
            },
          },
        },
        responses: { 201: ok({}), 409: errorResponse, 422: errorResponse },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Auth"],
        security: [],
        summary: "Sign in and receive an access + refresh token pair",
        responses: { 200: ok({}), 401: errorResponse, 429: errorResponse },
      },
    },
    "/auth/refresh": {
      post: {
        tags: ["Auth"],
        security: [],
        summary: "Exchange a refresh token for a new pair",
        responses: { 200: ok({}) },
      },
    },
    "/auth/logout": {
      post: { tags: ["Auth"], security: [], summary: "Revoke one session", responses: { 200: ok({}) } },
    },
    "/auth/logout-all": {
      post: { tags: ["Auth"], summary: "Revoke every session", responses: { 200: ok({}) } },
    },
    "/auth/change-password": {
      post: {
        tags: ["Auth"],
        summary: "Change password and revoke other sessions",
        responses: { 200: ok({}) },
      },
    },
    "/auth/me": {
      get: { tags: ["Auth"], summary: "Current user and reputation stats", responses: { 200: ok({}) } },
    },

    "/articles": {
      get: {
        tags: ["Articles"],
        summary: "List analysed articles",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        parameters: [
          ...paginationParams,
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "domain", in: "query", schema: { type: "string" } },
          { name: "search", in: "query", schema: { type: "string" } },
          { name: "minScore", in: "query", schema: { type: "integer" } },
          { name: "maxScore", in: "query", schema: { type: "integer" } },
          {
            name: "sort",
            in: "query",
            schema: { type: "string", enum: ["recent", "score_asc", "score_desc"] },
          },
        ],
        responses: { 200: ok({}) },
      },
      post: {
        tags: ["Articles"],
        summary: "Submit an article by URL for analysis",
        description:
          "Returns 202 with an article id. Analysis runs asynchronously; poll /articles/{id}/status or subscribe to the analysis.completed webhook.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: { url: { type: "string", format: "uri" } },
              },
            },
          },
        },
        responses: { 202: ok({}), 200: ok({}), 400: errorResponse, 429: errorResponse },
      },
    },
    "/articles/text": {
      post: { tags: ["Articles"], summary: "Submit article text directly", responses: { 202: ok({}) } },
    },
    "/articles/search": {
      get: {
        tags: ["Articles"],
        summary: "Full-text search",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        parameters: [
          { name: "q", in: "query", required: true, schema: { type: "string" } },
          ...paginationParams,
        ],
        responses: { 200: ok({}) },
      },
    },
    "/articles/mine": {
      get: { tags: ["Articles"], summary: "Articles you submitted", responses: { 200: ok({}) } },
    },
    "/articles/{id}": {
      get: {
        tags: ["Articles"],
        summary: "Full report: article, claims, verdicts and evidence",
        security: [],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok({}), 404: errorResponse },
      },
    },
    "/articles/{id}/status": {
      get: {
        tags: ["Articles"],
        summary: "Analysis progress (safe to poll)",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok({}) },
      },
    },
    "/articles/{id}/reanalyze": {
      post: { tags: ["Articles"], summary: "Re-run the pipeline (moderator)", responses: { 202: ok({}) } },
    },

    "/claims/trending": {
      get: {
        tags: ["Claims"],
        summary: "Claims spreading across articles in a time window",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        parameters: [
          { name: "hours", in: "query", schema: { type: "integer", default: 24 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
          { name: "label", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: ok({}) },
      },
    },
    "/claims/fingerprint/{fingerprint}": {
      get: { tags: ["Claims"], summary: "Every appearance of one claim", responses: { 200: ok({}) } },
    },
    "/claims/{id}": {
      get: {
        tags: ["Claims"],
        security: [],
        summary: "One claim with its verdict history",
        responses: { 200: ok({}) },
      },
    },

    "/votes": {
      post: {
        tags: ["Votes"],
        summary: "Agree or disagree with a verdict",
        description: "Casting the same vote twice removes it. Weight comes from the voter's reputation.",
        responses: { 200: ok({}), 403: errorResponse },
      },
    },
    "/votes/mine": { get: { tags: ["Votes"], summary: "Your voting history", responses: { 200: ok({}) } } },
    "/votes/{targetType}/{targetId}": {
      get: { tags: ["Votes"], summary: "Your vote on one target", responses: { 200: ok({}) } },
    },

    "/sources": {
      get: {
        tags: ["Sources"],
        summary: "Publisher credibility ledger",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        responses: { 200: ok({}) },
      },
    },
    "/sources/{domain}": {
      get: {
        tags: ["Sources"],
        summary: "One publisher and its recent articles",
        responses: { 200: ok({}) },
      },
    },

    "/reports": {
      post: { tags: ["Reports"], summary: "Flag an article or claim", responses: { 201: ok({}) } },
      get: { tags: ["Reports"], summary: "Open reports (moderator)", responses: { 200: ok({}) } },
    },
    "/reports/{id}/resolve": {
      post: { tags: ["Reports"], summary: "Resolve a report (moderator)", responses: { 200: ok({}) } },
    },

    "/moderation/queue": {
      get: { tags: ["Moderation"], summary: "Verdicts awaiting human review", responses: { 200: ok({}) } },
    },
    "/moderation/queue/stats": {
      get: { tags: ["Moderation"], summary: "Queue depth", responses: { 200: ok({}) } },
    },
    "/moderation/queue/{id}/claim": {
      post: { tags: ["Moderation"], summary: "Take an item off the queue", responses: { 200: ok({}) } },
    },
    "/moderation/verdicts/{id}/resolve": {
      post: {
        tags: ["Moderation"],
        summary: "Publish a human verdict superseding the AI one",
        responses: { 200: ok({ verdict: { $ref: "#/components/schemas/Verdict" } }) },
      },
    },
    "/moderation/audit": {
      get: { tags: ["Moderation"], summary: "Audit trail", responses: { 200: ok({}) } },
    },

    "/analytics/overview": {
      get: { tags: ["Analytics"], summary: "Totals and verdict distribution", responses: { 200: ok({}) } },
    },
    "/analytics/quality": {
      get: { tags: ["Analytics"], summary: "Human override rate", responses: { 200: ok({}) } },
    },
    "/analytics/cost": {
      get: { tags: ["Analytics"], summary: "What analysis has cost (admin)", responses: { 200: ok({}) } },
    },
    "/analytics/sources/worst": {
      get: { tags: ["Analytics"], summary: "Lowest-credibility publishers", responses: { 200: ok({}) } },
    },
    "/analytics/evidence/domains": {
      get: { tags: ["Analytics"], summary: "Most-cited evidence domains", responses: { 200: ok({}) } },
    },

    "/keys": {
      get: { tags: ["Account"], summary: "List your API keys", responses: { 200: ok({}) } },
      post: { tags: ["Account"], summary: "Issue an API key (shown once)", responses: { 201: ok({}) } },
    },
    "/keys/{id}": { delete: { tags: ["Account"], summary: "Revoke an API key", responses: { 200: ok({}) } } },
    "/webhooks": {
      get: { tags: ["Account"], summary: "List webhooks", responses: { 200: ok({}) } },
      post: { tags: ["Account"], summary: "Subscribe to events", responses: { 201: ok({}) } },
    },
    "/webhooks/{id}": {
      patch: { tags: ["Account"], summary: "Update a webhook", responses: { 200: ok({}) } },
      delete: { tags: ["Account"], summary: "Delete a webhook", responses: { 200: ok({}) } },
    },
    "/leaderboard": {
      get: {
        tags: ["Account"],
        security: [],
        summary: "Top reviewers by reputation",
        responses: { 200: ok({}) },
      },
    },
    "/users/{id}/role": {
      patch: { tags: ["Account"], summary: "Change a user's role (admin)", responses: { 200: ok({}) } },
    },
  },
  "x-analysis": {
    model: config.AI_MODEL,
    promptVersion: config.AI_PROMPT_VERSION,
    note: "Every verdict records the model and prompt version that produced it.",
  },
} as const
