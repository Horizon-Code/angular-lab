#!/usr/bin/env bash
# Stack smoke test: the health endpoint answers through the Angular dev proxy on :4200,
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
# The ticket's data comes from PostgreSQL through the BFF, through the dev proxy.
instruments=$(curl -fsS http://localhost:4200/api/finance/instruments)
echo "GET /api/finance/instruments -> $instruments"
echo "$instruments" | grep -q '"symbol":"VWCE"'

# CI starts the stack with the 'faults' profile (FINANCE_PROFILES=faults): a scenario header provokes a failure on the server.
status=$(curl -s -o /dev/null -w '%{http_code}' -H 'X-Lab-Scenario: server-error' http://localhost:4200/api/finance/rates)
echo "GET /api/finance/rates with X-Lab-Scenario: server-error -> $status"
[ "$status" = "500" ]

echo "Stack smoke: OK"
