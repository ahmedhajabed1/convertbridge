#!/bin/bash
# Quick smoke test — run while `npm run dev` is up in another terminal
# On Windows? Use PowerShell with Invoke-RestMethod instead (see TESTING.md)

BASE="http://localhost:8080"
KEY="test-key-123"
PASS=0; FAIL=0

G='\033[0;32m'; R='\033[0;31m'; Y='\033[1;33m'; N='\033[0m'

check() {
  if [ "$2" = "$3" ]; then
    echo -e "  ${G}✓${N} $1 ($3)"
    PASS=$((PASS+1))
  else
    echo -e "  ${R}✗${N} $1 — expected $2, got $3"
    FAIL=$((FAIL+1))
  fi
}

echo -e "\n${Y}ConvertBridge smoke tests${N}\n"

# health
S=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/health")
check "health" "200" "$S"

# auth
S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: application/json" -d '{"event_name":"page_view"}')
check "no key → 401" "401" "$S"

S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: application/json" -H "x-api-key: wrong" -d '{"event_name":"page_view"}')
check "bad key → 401" "401" "$S"

# content-type
S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: text/plain" -H "x-api-key: $KEY" -d 'not json')
check "bad content-type → 415" "415" "$S"

# validation
S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: application/json" -H "x-api-key: $KEY" -d '{"event_name":"xss_probe"}')
check "unknown event → 400" "400" "$S"

S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: application/json" -H "x-api-key: $KEY" -d '{}')
check "empty body → 400" "400" "$S"

# valid events
S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: application/json" -H "x-api-key: $KEY" -d '{"event_name":"page_view","client_id":"u1"}')
check "page_view → 200" "200" "$S"

S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events" -H "Content-Type: application/json" -H "x-api-key: $KEY" -d '{"event_name":"purchase","client_id":"u1","value":99.99,"currency":"EUR","transaction_id":"t1","items":[{"item_id":"SKU-01"}]}')
check "purchase → 200" "200" "$S"

# batch
S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events/batch" -H "Content-Type: application/json" -H "x-api-key: $KEY" -d '{"events":[{"event_name":"page_view","client_id":"u1"},{"event_name":"click","client_id":"u1"}]}')
check "batch → 200" "200" "$S"

S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/events/batch" -H "Content-Type: application/json" -H "x-api-key: $KEY" -d '{"events":[]}')
check "empty batch → 400" "400" "$S"

# webhook
S=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/webhooks" -H "Content-Type: application/json" -d '{"webhook_type":"hubspot","webhook_id":"wh1","timestamp":1709000000000,"data":{"contact_id":"c1","email":"x@y.com","first_name":"J","last_name":"D"}}')
check "webhook → 200" "200" "$S"

# 404
S=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/nope")
check "404" "404" "$S"

echo -e "\n${Y}Results: ${G}$PASS passed${N}, ${R}$FAIL failed${N}\n"
[ "$FAIL" -gt 0 ] && exit 1
