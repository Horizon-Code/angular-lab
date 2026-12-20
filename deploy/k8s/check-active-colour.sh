#!/usr/bin/env bash
# Checks that the finance-bff Service sends traffic only to pods of the given colour (blue/green).
#   deploy/k8s/check-active-colour.sh green
set -euo pipefail
colour="$1"

want=$(kubectl get pods -l "app.kubernetes.io/name=finance-bff,lab/colour=$colour" \
  -o jsonpath='{range .items[*]}{.status.podIP}{"\n"}{end}' | sort)
for _ in $(seq 1 30); do
  got=$(kubectl get endpointslices -l kubernetes.io/service-name=finance-bff \
    -o jsonpath='{range .items[*].endpoints[?(@.conditions.ready==true)]}{.addresses[0]}{"\n"}{end}' | sort)
  [ -n "$want" ] && [ "$got" = "$want" ] && break
  sleep 2
done
echo "finance-bff endpoints: $(echo $got) — $colour pods: $(echo $want)"
[ -n "$want" ] && [ "$got" = "$want" ] || { echo "the Service does not point at the $colour pods only"; exit 1; }

# Through the single entry, the API still answers.
curl -fsS http://localhost:4200/api/finance/health > /dev/null
echo "finance-bff active colour: $colour"
