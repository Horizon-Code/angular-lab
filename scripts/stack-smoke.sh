#!/usr/bin/env bash
# Stack smoke test: the health endpoint answers through the Angular dev proxy on :4200 and sign-in reaches Keycloak,
# i.e. browser origin -> shell dev server -> /api/finance proxy -> finance-bff container.
# Assumes `docker compose up -d --wait` already ran.
set -euo pipefail

npx ng serve shell > /tmp/ng-serve-shell.log 2>&1 &
NG_PID=$!
trap 'kill $NG_PID 2>/dev/null || true' EXIT

for _ in $(seq 1 90); do
  curl -fs http://localhost:4200/ > /dev/null 2>&1 && break
  sleep 2
done
curl -fs http://localhost:4200/ > /dev/null || { echo "ng serve shell never came up:"; cat /tmp/ng-serve-shell.log; exit 1; }

body=$(curl -fsS http://localhost:4200/api/finance/health)
echo "GET http://localhost:4200/api/finance/health -> $body"
echo "$body" | grep -q '"status":"UP"'
echo "$body" | grep -q '"service":"finance-bff"'
# Phase 5: nothing in finance without a session. The data is there, but only for a signed-in user.
status=$(curl -s -o /tmp/instruments.json -w '%{http_code}' http://localhost:4200/api/finance/instruments)
echo "GET /api/finance/instruments without a session -> $status $(cat /tmp/instruments.json)"
[ "$status" = "401" ]
grep -q '"type":"/problems/unauthenticated"' /tmp/instruments.json

session=$(curl -fsS http://localhost:4200/api/finance/session)
echo "GET /api/finance/session -> $session"
echo "$session" | grep -q '"authenticated":false'

# Sign-in starts through the dev proxy and reaches the local Keycloak's login page (code flow + PKCE).
login_page=$(curl -fsSL -c /tmp/cookies.txt -b /tmp/cookies.txt "http://localhost:4200/api/finance/login?returnTo=/finance/banking")
echo "$login_page" | grep -q 'kc-login' || { echo "Keycloak's login form did not come up"; echo "$login_page" | head -40; exit 1; }
location=$(curl -s -o /dev/null -w '%{redirect_url}' -b /tmp/cookies.txt http://localhost:4200/api/finance/oauth2/authorization/lab-idp)
echo "Authorization request -> $location"
echo "$location" | grep -q '^http://localhost:8180/realms/lab/protocol/openid-connect/auth?'
echo "$location" | grep -q 'code_challenge_method=S256'

echo "Stack smoke: OK"
