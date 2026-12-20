#!/usr/bin/env bash
# Hides the order list with a feature flag and shows it again, without a new image or a restart:
# only the ConfigMap changes; the kubelet refreshes the mounted file (up to about a minute)
# and nginx serves it with Cache-Control: no-store.
set -euo pipefail
url=http://localhost:4200/remotes/finance-banking/features.json
pods() { kubectl get pods -l app.kubernetes.io/name=finance-banking -o jsonpath='{.items[*].metadata.name}'; }

wait_for() {
  for _ in $(seq 1 60); do
    [ "$(curl -fsS "$url" | jq -r .ordersList)" = "$1" ] && return 0
    sleep 3
  done
  echo "features.json never showed ordersList=$1"; curl -fsS "$url"; exit 1
}

before=$(pods)
wait_for true
helm upgrade lab deploy/helm/angular-lab -f deploy/k8s/values-ci.yaml --reuse-values --set features.ordersList=false --wait
wait_for false
helm upgrade lab deploy/helm/angular-lab -f deploy/k8s/values-ci.yaml --reuse-values --set features.ordersList=true --wait
wait_for true
after=$(pods)
echo "finance-banking pods before: $before — after: $after"
[ "$before" = "$after" ] || { echo "the flag change restarted finance-banking"; exit 1; }
