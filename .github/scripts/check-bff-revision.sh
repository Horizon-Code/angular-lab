#!/usr/bin/env bash
# Waits until a finance-bff revision is provisioned and not unhealthy (Deploy workflow).
# A revision at 0 % scales to zero, so it may never report "Healthy": what must not happen is a
# failed provisioning or an unhealthy state. (Not tried on Azure yet.)
#   check-bff-revision.sh <resource group> <revision name>
set -uo pipefail
rg="$1"; rev="$2"
for _ in $(seq 1 40); do
  prov=$(az containerapp revision show -g "$rg" -n finance-bff --revision "$rev" --query properties.provisioningState -o tsv 2>/dev/null || true)
  health=$(az containerapp revision show -g "$rg" -n finance-bff --revision "$rev" --query properties.healthState -o tsv 2>/dev/null || true)
  echo "$rev: provisioning=${prov:-?} health=${health:-?}"
  if [ "$prov" = "Provisioned" ] && [ "$health" != "Unhealthy" ]; then exit 0; fi
  [ "$prov" = "Failed" ] && break
  sleep 15
done
echo "$rev did not come up: the traffic stays where it is"
exit 1
