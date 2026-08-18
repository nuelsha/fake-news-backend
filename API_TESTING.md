# API testing guide

Interactive reference: **http://localhost:3000/docs**. Everything below is the same API from a terminal.

## Setup

```bash
docker compose up -d       # or: npm run dev, with MongoDB running
npm run seed
```

Seeded accounts, password `SeedPassword123!`:

| Email | Role |
|---|---|
| `admin@example.com` | admin |
| `maya@example.com` | moderator |
| `sam@example.com` | reviewer |
| `kai@example.com` | user |

```bash
BASE=http://localhost:3000/api/v1
login() { curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"SeedPassword123!\"}"; }

TOKEN=$(login kai@example.com | jq -r .data.accessToken)
AUTH="Authorization: Bearer $TOKEN"
JSON="Content-Type: application/json"
```

## Health

```bash
curl -s $BASE/health/live
curl -s $BASE/health/ready | jq
# {"status":"ready","checks":{"database":"up","queue":"redis","ai":"configured"}}
```

`/health/ready` returns 503 when MongoDB is unreachable, which is the point of having it.

## Auth

```bash
# Register
curl -s -X POST $BASE/auth/register -H "$JSON" \
  -d '{"username":"newcomer","email":"new@example.com","password":"correct-horse-battery-7"}' | jq

# Current user + reputation
curl -s $BASE/auth/me -H "$AUTH" | jq .data

# Rotate the refresh token (the old one stops working)
REFRESH=$(login kai@example.com | jq -r .data.refreshToken)
curl -s -X POST $BASE/auth/refresh -H "$JSON" -d "{\"refreshToken\":\"$REFRESH\"}" | jq

# Replaying a used refresh token revokes every session -> 401
curl -s -X POST $BASE/auth/refresh -H "$JSON" -d "{\"refreshToken\":\"$REFRESH\"}" | jq .error.message

# End every session
curl -s -X POST $BASE/auth/logout-all -H "$AUTH" | jq
```

## Submitting an article

By URL (fetches and extracts the readable text):

```bash
ID=$(curl -s -X POST $BASE/articles -H "$AUTH" -H "$JSON" \
  -d '{"url":"https://apnews.com/article/some-story"}' | jq -r .data.articleId)
```

Or by pasted text, when there is no URL:

```bash
ID=$(curl -s -X POST $BASE/articles/text -H "$AUTH" -H "$JSON" -d '{
  "title":"Leaked memo proves election software was altered overnight",
  "body":"A memo obtained by this outlet appears to show that election software in three counties was modified in the hours before polls opened, contradicting official assurances that no changes were made. The document, whose author could not be identified, refers to a configuration push timestamped at 3:47 a.m."
}' | jq -r .data.articleId)
```

Both return **202** with an article id. Submitting the same content twice returns **200** and reuses the existing analysis.

## Watching the analysis

```bash
watch -n 2 "curl -s $BASE/articles/$ID/status -H '$AUTH' | jq .data"
# {"status":"extracting", ...} -> "verifying" -> "analyzed"
```

Status moves `pending` -> `extracting` -> `verifying` -> `analyzed`, or `failed` with the reason in `error`.

## Reading the report

```bash
curl -s $BASE/articles/$ID | jq '{
  score: .data.article.analysis.credibilityScore,
  summary: .data.article.analysis.summary,
  flags: [.data.article.analysis.manipulationFlags[].technique],
  claims: [.data.claims[] | {text, label: .verdict.label, confidence: .verdict.confidence}]
}'
```

One claim in full, with its citations:

```bash
curl -s $BASE/articles/$ID | jq '.data.claims[0].verdict | {label, confidence, rationale, evidence}'
```

## Browsing and searching

```bash
curl -s "$BASE/articles?sort=score_asc&limit=5" -H "$AUTH" | jq '.data.items[] | {title, score: .analysis.credibilityScore}'
curl -s "$BASE/articles/search?q=election+software" -H "$AUTH" | jq '.data.items[].title'
curl -s "$BASE/articles?domain=patriotwire.example" -H "$AUTH" | jq '.data.pagination'
```

## Voting on a verdict

```bash
VERDICT=$(curl -s $BASE/articles/$ID | jq -r '.data.claims[0].verdict._id')

curl -s -X POST $BASE/votes -H "$AUTH" -H "$JSON" \
  -d "{\"targetType\":\"Verdict\",\"targetId\":\"$VERDICT\",\"voteType\":\"disagree\"}" | jq .data
```

- Same vote twice removes it; the opposite vote changes it.
- Weight comes from the voter's reputation, capped at 5.
- Enough weighted disagreement flips `disputed` to true and queues the verdict for human review.

## Review workflow (reviewer and above)

```bash
RTOKEN=$(login sam@example.com | jq -r .data.accessToken)
RAUTH="Authorization: Bearer $RTOKEN"

curl -s $BASE/moderation/queue/stats -H "$RAUTH" | jq
curl -s $BASE/moderation/queue -H "$RAUTH" | jq '.data.items[] | {_id, label, confidence, disputed}'

QID=$(curl -s $BASE/moderation/queue -H "$RAUTH" | jq -r '.data.items[0]._id')
curl -s -X POST $BASE/moderation/queue/$QID/claim -H "$RAUTH" | jq .data.verdict.reviewStatus

curl -s -X POST $BASE/moderation/verdicts/$QID/resolve -H "$RAUTH" -H "$JSON" -d '{
  "label":"refuted",
  "confidence":0.92,
  "rationale":"The county published its certified audit logs, which show the software hash was unchanged before and after the timestamp cited.",
  "evidence":[{"url":"https://apnews.com/article/audit-logs","snippet":"Audit logs show the certified hash was identical before and after.","stance":"refutes"}]
}' | jq '.data.verdict | {label, authorType, supersedes}'
```

The AI verdict is not edited. It is marked `isCurrent: false` and kept; the human verdict points at it via `supersedes`.

An ordinary user hitting the same endpoints gets **403**:

```bash
curl -s $BASE/moderation/queue -H "$AUTH" | jq .error
# {"code":"forbidden","message":"This action requires the reviewer role or above",...}
```

## Trending claims

```bash
curl -s "$BASE/claims/trending?hours=168&label=refuted" -H "$AUTH" | jq '.data.claims[] | {text, occurrences, domains}'
```

Then trace one claim everywhere it appeared:

```bash
FP=$(curl -s "$BASE/claims/trending?hours=168" -H "$AUTH" | jq -r '.data.claims[0].fingerprint')
curl -s $BASE/claims/fingerprint/$FP -H "$AUTH" | jq '.data.occurrences[] | .article.title'
```

## Sources

```bash
curl -s $BASE/sources -H "$AUTH" | jq '.data.sources[] | {domain, credibilityScore, articles: .stats.articles}'
curl -s $BASE/sources/patriotwire.example -H "$AUTH" | jq
```

## Reports

```bash
curl -s -X POST $BASE/reports -H "$AUTH" -H "$JSON" \
  -d "{\"articleId\":\"$ID\",\"reason\":\"wrong_verdict\",\"description\":\"The second claim is supported by the linked filing.\"}" | jq

MTOKEN=$(login maya@example.com | jq -r .data.accessToken)
curl -s $BASE/reports -H "Authorization: Bearer $MTOKEN" | jq '.data.items[] | {reason, description}'
```

## API keys and webhooks

```bash
KEY=$(curl -s -X POST $BASE/keys -H "$AUTH" -H "$JSON" \
  -d '{"name":"my extension","scopes":["read:articles","read:verdicts"]}' | jq -r .data.key)

# The key replaces the bearer token for read endpoints
curl -s $BASE/articles -H "X-API-Key: $KEY" | jq '.data.pagination'

curl -s -X POST $BASE/webhooks -H "$AUTH" -H "$JSON" \
  -d '{"url":"https://your-app.example/hooks/fake-news","events":["analysis.completed","verdict.changed"]}' | jq
```

The key and the webhook secret are shown once, at creation. Only hashes are stored.

## Analytics

```bash
curl -s $BASE/analytics/overview -H "$AUTH" | jq
curl -s $BASE/analytics/quality -H "Authorization: Bearer $MTOKEN" | jq   # human override rate
curl -s "$BASE/analytics/cost?days=7" -H "Authorization: Bearer $(login admin@example.com | jq -r .data.accessToken)" | jq
```

## Error shape

Every failure looks the same, and carries the request id from `X-Request-Id`:

```json
{
  "success": false,
  "error": {
    "code": "validation_failed",
    "message": "Request validation failed",
    "details": [{ "path": "body.password", "message": "Password must be at least 10 characters long" }],
    "requestId": "0f1c8a2e-..."
  }
}
```

| Code | Status | Meaning |
|---|---|---|
| `validation_failed` | 422 | The request did not match the schema |
| `unauthorized` | 401 | Missing, invalid, or expired credentials |
| `forbidden` | 403 | Authenticated, but not permitted |
| `not_found` | 404 | No such resource or route |
| `conflict` | 409 | Duplicate email, username, or report |
| `rate_limited` | 429 | Over the window budget |
| `service_unavailable` | 503 | AI not configured, or a dependency is down |
