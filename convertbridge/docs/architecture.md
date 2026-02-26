# Architecture

## Two layers, one pipeline

**sGTM layer** handles tag management — it's what marketers and analysts interact with. Add a new vendor? Add a tag in the GTM UI, no code deploy needed.

**Event Proxy** handles the stuff sGTM can't do well: database lookups, complex validation, PII hashing with proper normalization, CRM webhook parsing. sGTM's sandbox is intentionally limited (no npm, no try/catch, no DB access), so we do the heavy lifting outside of it.

Could we skip sGTM and go straight from the proxy to vendor APIs? Sure. But then every new vendor integration is a code change + deploy. With sGTM in the middle, the marketing team can manage tags themselves.

## Security model

**Auth chain:**
- Browser → sGTM: `x-cb-key` header (optional in dev)
- CRM → Proxy: HMAC-SHA256 signature per vendor
- Proxy → sGTM: shared `x-cb-key`

**PII never leaves unhashed.** Email and phone get SHA-256'd in the proxy before forwarding anywhere. Both Meta and Google accept pre-hashed identifiers, so there's no reason to pass plaintext.

**Brute-force protection:** failed auth attempts are tracked per IP. After 10 failures in 5 minutes, that IP gets blocked. Simple but effective — we're not running a bank, we just need to keep script kiddies out.

**Input validation is strict.** Zod schemas reject unknown fields (`.strict()`), enforce max lengths, validate formats (email, phone, currency codes). If it doesn't match the schema, it doesn't get processed.

## Consent

Consent state flows from the browser's CMP through the entire pipeline. Default is deny-all — if no consent signal arrives, nothing fires. Each sGTM tag checks `consent_marketing` or `consent_analytics` before sending data.

The proxy validates consent once in middleware rather than in every service. Keeps the logic in one place.

## Resilience

The sGTM forwarder has a circuit breaker. If the sGTM container is down (10 consecutive failures), we stop trying for 30 seconds instead of queuing up retries that will also fail. Events get dropped during this window — that's a conscious trade-off. For an ecommerce site doing 100 events/sec, queuing them during an outage just delays the problem.

Retries use exponential backoff (1s → 2s → 4s). Only on 5xx — if sGTM returns 4xx, that's our bug, not a transient failure.

## Deployment

Both services on Cloud Run. sGTM gets min 1 instance (always warm, sub-100ms cold start is still too slow for tracking). The proxy can scale to zero since CRM webhooks are bursty, not constant.

Custom domains (tracking.yourdomain.com) ensure first-party context — no ad blocker interference, proper cookie scoping.
