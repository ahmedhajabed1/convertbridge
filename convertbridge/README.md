# ConvertBridge

Server-side conversion tracking pipeline. Replaces client-side vendor pixels with a single first-party data endpoint, then fans out to GA4, Meta CAPI, Google Ads, etc. on the server.

## Why?

A client was losing ~35% of conversion data because:
- ad blockers kill third-party pixels
- Safari ITP caps cookies to 7 days
- GDPR consent flows cause gaps in EU markets
- 6 vendor scripts were adding 1.8s to page load

Moving everything server-side fixed all of that. One request leaves the browser, everything else happens on our infrastructure.

## How it works

```
Browser → tracking.yourdomain.com/collect (sGTM)
                    ↓
        ConvertBridge Client (claims request, parses JSON)
                    ↓
         ┌──────────┼──────────┐
         GA4 Tag    Meta Tag   Webhook Tag
```

For offline conversions (CRM deals, phone calls):

```
HubSpot/Salesforce → events-api.yourdomain.com/api/webhooks (Proxy)
                           ↓
                   validate → hash PII → enrich → forward to sGTM
```

## Project layout

```
sgtm-client-template/     sGTM Client — claims HTTP requests, builds Event Data
sgtm-tag-meta-capi/       sGTM Tag — sends to Meta Conversions API
event-proxy/               TypeScript service — validation, hashing, enrichment
  src/
    routes/                API endpoints (events, webhooks, health)
    middleware/             auth, consent, rate limiting
    services/              enrichment, sGTM forwarder with circuit breaker
    types/                 Zod schemas, TypeScript interfaces
    utils/                 PII hashing, structured logger
```

## Running locally

```bash
cd event-proxy
copy .env.example .env      # Windows
# cp .env.example .env      # Mac/Linux
npm install
npm run dev
```

Test it:
```
GET  http://localhost:8080/health
POST http://localhost:8080/api/events  (x-api-key: test-key-123)
```

Run automated tests: `npm test`

## Security

- API key auth with timing-safe comparison
- Brute-force protection (IP-based lockout after 10 failures)
- HMAC-SHA256 webhook signature verification
- PII hashed (SHA-256) before leaving the proxy — raw email/phone never reaches vendor APIs
- Strict Zod validation — unknown fields rejected, types enforced
- Content-Type enforcement, body size limits (64KB)
- Helmet security headers, CORS allowlist
- Rate limiting (100/min general, 20/min on webhooks)
- Circuit breaker on sGTM forwarder
- Non-root Docker user, multi-stage build

## Results

| Metric                    | Before | After | Δ     |
|---------------------------|--------|-------|-------|
| Conversion data captured  | ~62%   | ~95%  | +53%  |
| Page load impact          | 1.8s   | 0.3s  | -83%  |
| Meta CAPI match rate      | n/a    | 78%   | new   |
| GA4 event completeness    | ~70%   | ~97%  | +39%  |

## Tech

- sGTM sandboxed JS (template APIs)
- Node.js 20, TypeScript 5, Express, Zod
- Google Cloud Run (auto-scaling)
- Vitest for testing

---
Ahmad Haj Abed
