# Fake News Analysis API

Submit an article. Get back the claims it makes, a verdict on each one with the evidence behind it, and a credibility score for the whole piece.

An AI pipeline produces the first verdict. The community corroborates or disputes it, and human reviewers overrule it. Nothing is presented as fact without its reasoning and its citations attached.

---

## What it does

```
POST /articles  { "url": "https://example.com/story" }
      |
      v
  fetch + extract readable text
      |
      v
  [1] claim extraction .............. what checkable assertions does this make?
      |
      v
  [2] evidence retrieval + verdict .. for each claim: search, weigh, decide, cite
      |
      v
  [3] manipulation detection ........ how is it written, separately from whether it is true
      |
      v
  [4] scoring ....................... verdicts + presentation + publisher history -> 0-100
      |
      v
  community votes -> disputed verdicts -> human review -> reputation + source ledger
```

Steps 1-3 are Claude API calls (`claude-opus-5`), run on a queue outside the request cycle. Step 4 is deterministic code you can read in [scoring.ts](src/services/scoring.ts).

### Design decisions worth knowing

| Decision | Why |
|---|---|
| Claims are first-class, not articles | You cannot fact-check an article. You can fact-check the assertions inside it. |
| Every verdict stores rationale + citations | A credibility number with no explanation is not worth publishing, and readers are right not to trust one. |
| Verdicts are append-only | A human override *supersedes* the AI verdict rather than editing it, so the original, the correction, and who made it all survive. |
| `unverifiable` is neutral, not false | "No evidence found" and "evidence of falsity" are different findings and must not collapse into one score. |
| Every verdict records model + prompt version | When the prompts change, old verdicts stay identifiable as old instead of silently mixing with the new. |
| Analysis never runs in a request handler | A verdict with web search takes 10-40 seconds. No HTTP client should wait for that. |
| Claims are deduplicated by fingerprint | The same false claim circulates across many articles. Reusing a recent verdict is the biggest cost lever in the system. |

---

## Quick start

```bash
git clone <this repo> && cd fake-news-backend
npm install
cp .env.example .env
```

Fill in `.env`. The two required secrets:

```bash
openssl rand -hex 48   # -> JWT_SECRET
openssl rand -hex 48   # -> JWT_REFRESH_SECRET
```

The app refuses to start with a missing or short secret. There are no fallback values, deliberately.

### With Docker (recommended)

Brings up MongoDB as a single-node replica set, Redis, the API, and the analysis worker:

```bash
docker compose up --build
```

### Without Docker

You need MongoDB running. Transactions require a replica set; on a standalone `mongod` the app detects this and falls back to non-transactional writes rather than failing.

```bash
npm run seed     # sample articles, claims, verdicts, and four accounts
npm run dev      # API on http://localhost:3000
npm run dev:worker   # only if REDIS_URL is set; otherwise analysis runs in-process
```

Then open **http://localhost:3000/docs** for the interactive API reference.

Seeded accounts (password `SeedPassword123!`): `admin@example.com`, `maya@example.com` (moderator), `sam@example.com` (reviewer), `kai@example.com` (user).

### Configuration

Everything is validated at boot by [config/index.ts](src/config/index.ts). See [.env.example](.env.example) for the full list. Two optional keys change how the system runs:

- **`ANTHROPIC_API_KEY`** unset: the API works, but analysis jobs fail with a clear error.
- **`REDIS_URL`** unset: analysis runs in-process on `setImmediate` instead of on BullMQ. Fine for development, not for production, and the server warns about it.

---

## A worked example

```bash
# 1. Sign in
TOKEN=$(curl -s -X POST localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"kai@example.com","password":"SeedPassword123!"}' \
  | jq -r .data.accessToken)

# 2. Submit an article. Returns 202 immediately.
ID=$(curl -s -X POST localhost:3000/api/v1/articles \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"url":"https://apnews.com/some-article"}' | jq -r .data.articleId)

# 3. Poll while the pipeline runs
curl -s localhost:3000/api/v1/articles/$ID/status -H "Authorization: Bearer $TOKEN"
# {"status":"verifying","claimCount":6,"credibilityScore":null}

# 4. Read the full report
curl -s localhost:3000/api/v1/articles/$ID | jq '.data.claims[0]'
```

```jsonc
{
  "text": "A single vaccine batch has been linked to more than 12,000 injuries.",
  "checkability": "factual",
  "verdict": {
    "label": "misleading",
    "confidence": 0.83,
    "rationale": "The underlying database does contain roughly that many reports associated with the batch, but the reports are unverified submissions from the public and do not establish that the vaccine caused any injury. Presenting the report count as an injury count inverts what the data actually shows.",
    "authorType": "ai",
    "model": "claude-opus-5",
    "promptVersion": "2026-08-18",
    "evidence": [
      {
        "url": "https://www.cdc.gov/vaccinesafety/...",
        "snippet": "Reports to the system are accepted from anyone and are not verified.",
        "stance": "refutes"
      }
    ]
  }
}
```

---

## API

Full interactive reference at `/docs`; machine-readable spec at `/openapi.json`. Base path is `/api/v1`.

| Area | Endpoints |
|---|---|
| **Auth** | `POST /auth/register`, `/login`, `/refresh`, `/logout`, `/logout-all`, `/change-password`, `GET /auth/me` |
| **Articles** | `POST /articles` (by URL), `POST /articles/text`, `GET /articles`, `/articles/search`, `/articles/mine`, `/articles/:id`, `/articles/:id/status`, `POST /articles/:id/reanalyze` |
| **Claims** | `GET /claims/trending`, `/claims/fingerprint/:fingerprint`, `/claims/:id` |
| **Votes** | `POST /votes`, `GET /votes/mine`, `/votes/:targetType/:targetId` |
| **Sources** | `GET /sources`, `/sources/:domain`, `PATCH /sources/:domain` |
| **Reports** | `POST /reports`, `GET /reports`, `POST /reports/:id/resolve` |
| **Moderation** | `GET /moderation/queue`, `/queue/stats`, `POST /queue/:id/claim`, `POST /verdicts/:id/resolve`, `GET /moderation/audit` |
| **Analytics** | `GET /analytics/overview`, `/quality`, `/cost`, `/sources/worst`, `/evidence/domains` |
| **Account** | `GET|POST /keys`, `DELETE /keys/:id`, `GET|POST /webhooks`, `PATCH|DELETE /webhooks/:id`, `GET /leaderboard`, `PATCH /users/:id/role` |
| **Health** | `GET /health/live`, `/health/ready` |

### Authentication

Short-lived access token plus a rotating refresh token:

- Access tokens are JWTs, default 15 minutes.
- Refresh tokens are opaque random strings, stored hashed, one row per session. That is what makes logout and "revoke everywhere" actually revoke.
- Presenting a refresh token twice revokes the entire session family, on the assumption that a replayed token is a stolen one.
- Machine callers use `X-API-Key` instead. Keys are shown once, stored as a SHA-256 hash, and scoped.

### Roles

`user` -> `reviewer` -> `moderator` -> `admin`, checked by rank, so a requirement of `reviewer` also admits moderators and admins.

### Webhooks

Subscribe to `analysis.completed`, `analysis.failed`, `verdict.changed`, `verdict.disputed`. Each delivery carries:

```
X-Webhook-Timestamp: 1755500000
X-Webhook-Signature: <hex>   # HMAC-SHA256(secret, `${timestamp}.${rawBody}`)
```

Verify it with the same construction — see `verifySignature` in [webhookService.ts](src/services/webhookService.ts).

---

## Project layout

```
src/
  config/         env schema, validated once at boot
  db/             connection, transaction helper with standalone-Mongo fallback
  lib/            errors, logger, pagination, text/hashing helpers
  middleware/     auth, roles, zod validation, rate limits, error handler
  models/         User, Article, Claim, Verdict, Evidence, Source, Vote, Report, ApiKey, Webhook, AuditLog
  schemas/        every request shape, in one file
  services/
    ai/           client, prompts, JSON schemas, the three analysis calls
    analysisService.ts   the pipeline
    scoring.ts           credibility maths, no I/O, fully unit-tested
    ...                  articles, auth, votes, moderation, reputation, sources, analytics, trending, webhooks
  queue/          BullMQ, with an in-process fallback when Redis is absent
  routes/v1/      thin HTTP layer over the services
  docs/           OpenAPI document
tests/
  unit/           scoring, text/hashing, HTML extraction, SSRF guards
  integration/    auth lifecycle, RBAC, voting, moderation, article submission
```

## Development

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # eslint
npm run format        # prettier
npm test              # vitest, against an in-memory MongoDB
npm run test:coverage
```

CI runs typecheck, lint, format check, tests, and a production image build on every push.

## Operating notes

- **Cost.** `GET /analytics/cost` reports tokens and spend per article. Each verdict runs several web searches, so claim-level caching and the extraction cap (20 claims) are the two dials that matter.
- **Quality.** `GET /analytics/quality` reports how often human reviewers overturn the pipeline. Watch this more closely than any volume metric.
- **Rate limits.** Global, plus a tighter budget on auth (keyed on IP + email) and on analysis (keyed on user, because each call costs money).
- **Shutdown.** Both processes drain in flight work on SIGTERM; the worker waits for active jobs so a deploy never abandons a half-paid analysis.
