#!/usr/bin/env bash
# AKS practice sessions (plan phase 10). Run on your own machine, signed in with `az login`.
#   infra/scripts/aks-practice.sh up      # create the cluster (~10–15 min) and install the chart
#   infra/scripts/aks-practice.sh stop    # pause: nodes stop being charged, disks still are
#   infra/scripts/aks-practice.sh start   # resume a paused cluster
#   infra/scripts/aks-practice.sh down    # destroy everything (the default at the end of a session)
#   infra/scripts/aks-practice.sh status  # what is running and what it costs per hour
# Needs: az, terraform, helm, kubectl, kubelogin, jq. Uses infra/terraform/backend.hcl and
# infra/terraform/aks-practice/terraform.tfvars (both git-ignored, see the G2 guide).
set -euo pipefail
cd "$(dirname "$0")/../.."
TF="terraform -chdir=infra/terraform/aks-practice"
IMAGE_TAG="${IMAGE_TAG:-latest}"   # images published by CI to GitHub Container Registry
REGISTRY="ghcr.io/horizon-code/angular-lab"

out() { $TF output -raw "$1"; }

init() { $TF init -input=false -backend-config=../backend.hcl > /dev/null; }

case "${1:-}" in
  up)
    init
    $TF apply -input=false
    eval "$(out get_credentials)"
    # Dev-only secrets for the in-cluster PostgreSQL and Keycloak, random per cluster.
    kubectl create secret generic angular-lab-database --from-literal=password="$(openssl rand -hex 16)" --dry-run=client -o yaml | kubectl apply -f -
    kubectl create secret generic angular-lab-keycloak-admin --from-literal=password="$(openssl rand -hex 16)" --dry-run=client -o yaml | kubectl apply -f -
    kubectl create secret generic angular-lab-oidc --from-literal=client-secret="$(jq -r '.clients[] | select(.clientId=="finance-bff") | .secret' infra/keycloak/lab-realm.json)" --dry-run=client -o yaml | kubectl apply -f -
    kubectl create configmap angular-lab-realm --from-file=infra/keycloak/lab-realm.json --dry-run=client -o yaml | kubectl apply -f -
    helm upgrade --install lab deploy/helm/angular-lab --wait --timeout 15m \
      --set images.shell="$REGISTRY/shell:$IMAGE_TAG" \
      --set images.financeShell="$REGISTRY/finance-shell:$IMAGE_TAG" \
      --set images.financeBanking="$REGISTRY/finance-banking:$IMAGE_TAG" \
      --set bff.blue.image="$REGISTRY/finance-bff:$IMAGE_TAG" \
      --set bff.green.image="$REGISTRY/finance-bff:$IMAGE_TAG"
    echo
    echo "Ready. Open the lab with:  kubectl port-forward svc/edge 4200:8080   →  http://localhost:4200"
    echo "When you finish: infra/scripts/aks-practice.sh down   (or 'stop' to resume another day)"
    ;;
  stop)
    init
    az aks stop -g "$(out resource_group)" -n "$(out cluster_name)"
    ;;
  start)
    init
    az aks start -g "$(out resource_group)" -n "$(out cluster_name)"
    ;;
  down)
    init
    $TF destroy -input=false
    ;;
  status)
    az aks list --query "[].{name:name, state:powerState.code, nodes:agentPoolProfiles[0].count, size:agentPoolProfiles[0].vmSize}" -o table
    ;;
  *)
    sed -n '2,10p' "$0"; exit 1 ;;
esac
