# Gate G2 — Azure setup (done by Rubén)

Everything here is done by a person, with their own sign-in. The agent never creates accounts,
types passwords or stores secrets. What comes out of this guide are **identifiers** (ids and
names, not secrets) that go into GitHub variables and the git-ignored `terraform.tfvars` files,
plus four secret values that go straight into Key Vault.

Decided by Rubén on 20 Dec 2026: Terraform; public demo on Container Apps with Neon's free
database; AKS only for practice sessions; **10 EUR/month cap** for the whole subscription.

> Not tried yet: the steps follow Microsoft's and Neon's documentation as of Dec 2026. If a
> portal screen looks different, the name of the setting is what matters.

## 0. Tools on your machine

`az` (Azure CLI), `terraform` ≥ 1.17, `helm` ≥ 4, `kubectl`, `kubelogin`, `jq`.

## 0b. Make the images public (once)

Every push to `main` publishes the images to GitHub Container Registry (workflow **Deploy**, job
*Publish images*), tagged with the commit SHA. New packages start private: on GitHub → the
organization's **Packages** → each `angular-lab/*` package → Package settings → **Change
visibility → Public** (shell, finance-shell, finance-banking, finance-bff, nginx-unprivileged).
Container Apps and the practice cluster then pull them without any password. (If the option is
greyed out, an organization owner must first allow public packages in the organization settings.)

## 1. Subscription

1. Create an Azure account (the new-account credit covers the first month of practice).
2. `az login`, then `az account show --query "{subscription:id, tenant:tenantId}"` → note both.
3. Your own user's object id: `az ad signed-in-user show --query id -o tsv` → note it.

## 2. Where Terraform keeps its state

```bash
az group create -n rg-angular-lab-tfstate -l westeurope
SA=angularlabtf$RANDOM            # must be globally unique; note the name
az storage account create -n $SA -g rg-angular-lab-tfstate -l westeurope \
  --sku Standard_LRS --min-tls-version TLS1_2 --allow-blob-public-access false \
  --allow-shared-key-access false
# Access to the state by your Entra user (there are no storage keys), before creating the container:
az role assignment create --role "Storage Blob Data Contributor" \
  --assignee "$(az ad signed-in-user show --query id -o tsv)" \
  --scope "$(az storage account show -n $SA -g rg-angular-lab-tfstate --query id -o tsv)"
sleep 60                          # the role takes a minute to apply
az storage container create -n tfstate --account-name $SA --auth-mode login
az storage account blob-service-properties update -n $SA -g rg-angular-lab-tfstate --enable-versioning true
```

Copy `infra/terraform/backend.hcl.example` to `infra/terraform/backend.hcl` with that name.

## 3. An identity for GitHub Actions, without passwords

1. Entra ID → App registrations → New: `angular-lab-github-deploy`. Note its **client id**.
2. In it: Certificates & secrets → **Federated credentials** → GitHub Actions:
   organization `Horizon-Code`, repository `angular-lab`, entity **Branch** `main`.
   (No client secret: GitHub proves who it is with a short-lived token.)
3. Roles for it, on the subscription:
   - **Contributor**.
   - **Role Based Access Control Administrator**, constrained (portal option "Allow user to only
     assign selected roles") to: *Key Vault Secrets User* and *Azure Kubernetes Service RBAC
     Cluster Admin*. **Not** *Key Vault Secrets Officer*: that role (writing secrets) is given
     only to you, by your own first apply in step 7, so the pipeline can't give it to itself.
   - **Storage Blob Data Contributor** on the state storage account.

## 4. GitHub variables (identifiers, not secrets)

Repository → Settings → Secrets and variables → Actions → **Variables**:
`AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `TF_STATE_STORAGE_ACCOUNT`.
The workflow passes `AZURE_SUBSCRIPTION_ID` to Terraform as `ARM_SUBSCRIPTION_ID`.

**Not yet `AZURE_CLIENT_ID`:** it is the switch that turns the Azure deploy on. Set it only at the
end of step 8, after your first apply; before that, a push to `main` would start an apply that
can't work yet.

And one **secret** (Secrets tab, not Variables — the repo and its Actions logs are public, and
only secrets are masked): `TF_PUBLIC_TFVARS`, the content of your `public/terraform.tfvars`
**without** `images` and `bff` (the workflow sets those for each release): `oidc`,
`secret_admin_object_ids`, `key_vault_admin_ips` and `budget`.

## 5. The database (Neon, free plan)

Create a Neon project in a European region (no credit card). From its connection details note:
host, database, user, password. The JDBC URL is
`jdbc:postgresql://<host>/<database>?sslmode=require`.

## 6. Sign-in for the lab (finance-bff's client)

1. Entra ID → App registrations → New: `angular-lab-finance-bff`, single tenant. Note its
   **client id**. Redirect URI (type Web) comes in step 8, once the address exists.
2. Certificates & secrets → New client secret, **6 months**. Copy the value now (it is shown
   once); it goes into Key Vault in step 8 and nowhere else.

## 7. First apply

Fill `infra/terraform/public/terraform.tfvars` from the `.example` next to it (tenant, client id,
your object id, your e-mail for the budget; for `images` and `bff`, the SHA of the latest commit
on `main`, whose images step 0b made public; the revision suffix is `v` + the first 7 characters
of that SHA, as the workflow names them — a suffix must start with a letter). Then, from `infra/terraform`:

```bash
export ARM_SUBSCRIPTION_ID=$(az account show --query id -o tsv)   # azurerm 4+ requires it
terraform -chdir=public init -backend-config=../backend.hcl
# The Key Vault first, so its secrets exist before the apps that read them:
terraform -chdir=public apply -target=azurerm_key_vault.this -target=azurerm_role_assignment.secret_admins
```

## 8. Secrets into Key Vault, then everything else

```bash
KV=$(terraform -chdir=public output -raw key_vault_name)
az keyvault secret set --vault-name $KV -n database-url      --value 'jdbc:postgresql://…?sslmode=require'
az keyvault secret set --vault-name $KV -n database-user     --value '<neon user>'
az keyvault secret set --vault-name $KV -n database-password --value '<neon password>'
az keyvault secret set --vault-name $KV -n oidc-client-secret --value '<value from step 6>'
terraform -chdir=public apply     # if the first try fails reading Key Vault, wait a minute and repeat:
                                  # finance-bff's access to Key Vault takes a moment to apply
terraform -chdir=public output public_url
```

Back in `angular-lab-finance-bff` → Authentication → Web redirect URI:
`<public_url>/api/finance/login/oauth2/code/lab-idp`, and front-channel logout URL `<public_url>/`.

Check that finance-bff sees the public address through the two proxies (the platform's and the
edge): the `redirect_uri` in this answer must be exactly the one above, with `https`:

```bash
curl -sI "<public_url>/api/finance/oauth2/authorization/lab-idp" | grep -i '^location'
```

Now set the GitHub variable `AZURE_CLIENT_ID` (step 3's client id). From then on the **Deploy**
workflow does the releases:
- every push to `main` updates the three micro-frontends and puts the new finance-bff in the idle
  colour at 0 % of the traffic, once its revision is provisioned;
- Actions → Deploy → Run workflow → `switch` checks that candidate again and sends the traffic to it;
- `rollback` sends the traffic back to the previous release — **only until the next push to
  `main`**, which replaces the idle colour with a new candidate (the workflow refuses then).
- `switch` and `rollback` move finance-bff only: the micro-frontends stay on the latest images.

Your local state and the workflow's are the same (remote state), so after step 8 you don't need
to apply by hand again.

## 9. Check the budget

Cost Management → Budgets: `budget-angular-lab`, 10, alerts at 50 % and 80 % (actual) and
100 % (forecast) to your e-mail. The amount is in the subscription's billing currency (10 USD if
it bills in dollars). A budget warns; it does not stop anything.

## AKS practice sessions

`infra/terraform/aks-practice/terraform.tfvars` from its `.example` (your object id), then
`IMAGE_TAG=<commit sha> infra/scripts/aks-practice.sh up`, practise, and
`infra/scripts/aks-practice.sh down`.

- `stop` pauses it instead: nodes stop being charged, but the disks and the public IP are not
  (about 8–10 EUR/month, the whole budget). Use it for a day or two at most.
- New subscriptions often allow only 4 vCPUs per region (or per VM family). Two B2s use all of
  them: ask for a quota increase (Subscription → Usage + quotas) before the Defender session.
- `defender_enabled = true` switches on Defender for Containers for the **whole subscription**,
  billed per vCore while any cluster exists; `down` switches it back to Free.

## Still open before the demo is public

- Demo users in Entra ID and their link to the demo bank client (the current V4 migration links
  the Keycloak users only).
- **Key Vault's firewall (not tried yet):** the vault refuses everyone except the apps' subnet
  (service endpoint) and `key_vault_admin_ips`. It is not documented whether Container Apps
  fetches Key Vault references from inside that subnet. If the first deploy shows finance-bff
  unable to load its secrets, Container Apps is reading them from outside: plan B is for
  finance-bff to read Key Vault itself (Spring Cloud Azure, same managed identity), which goes
  through the subnet. A private endpoint (~7–8 EUR/month) was ruled out by Rubén on 21 Dec 2026.
- If your public IP changes, update `key_vault_admin_ips` and apply before setting secrets.
- Changing a flag or a manifest on Container Apps needs a restart of that app (Kubernetes doesn't).
