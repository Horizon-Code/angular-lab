# Terraform (plan phase 10)

| Folder | What | Lifetime |
|---|---|---|
| `public/` | The public demo on Azure Container Apps (scales to zero), Key Vault, logs, and the subscription budget (10 EUR/month) | Permanent |
| `aks-practice/` | An AKS cluster with the security settings studied for the SC-500, to install `deploy/helm/angular-lab` | Created for a practice session, then stopped or destroyed |
| `modules/budget/` | The monthly budget with e-mail alerts | — |

Setup, by a person: [`docs/azure/g2-setup.md`](../../docs/azure/g2-setup.md). Practice sessions:
[`infra/scripts/aks-practice.sh`](../scripts/aks-practice.sh).

No secret is ever in these files or in Terraform's state: finance-bff reads its four secrets
from Key Vault with a managed identity, and GitHub Actions signs in with a federated credential.

Checked locally with Terraform 1.17.3 and azurerm 5.16 (`terraform validate`, `terraform fmt`).
Nothing here has been applied yet.
