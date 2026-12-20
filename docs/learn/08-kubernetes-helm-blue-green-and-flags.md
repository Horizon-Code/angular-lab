# 08 · Kubernetes with Helm: one entry, blue/green and run-time flags

Study sheet for phase 9. What was built, why, and what to say about it in an interview.

## The shape

```
browser ──> edge (nginx) ─┬─ /                          → shell            (nginx, static)
  one origin              ├─ /remotes/finance-shell/    → finance-shell    (nginx, static)
                          ├─ /remotes/finance-banking/  → finance-banking  (nginx, static)
                          ├─ /api/finance/              → Service finance-bff ──> blue │ green
                          └─ /auth/                     → Keycloak (dev/CI only)
                                                             PostgreSQL (dev/CI only)
```

Everything lives in one chart: `deploy/helm/angular-lab`. CI installs it on a throwaway kind cluster
in every PR (job "Kubernetes (kind + Helm)").

## Build once, deploy many

- One image per micro-frontend (`deploy/docker/web.Dockerfile`, non-root nginx) and one for finance-bff.
  Nothing environment-specific is inside: the same image runs on a laptop, in kind and in Azure.
- What changes per environment is read at run time: the host manifests (`federation.manifest.json`,
  `finance.manifest.json`) and the feature flags (`features.json`). Each image ships defaults; in the
  cluster a ConfigMap is mounted at `/etc/lab/runtime` and nginx serves it first (`try_files`), with
  `Cache-Control: no-store`.
- Remote entries in the manifests are built from one value, `publicUrl`. So are the sign-in issuer
  and Keycloak's own address. Change the domain → change one value.

## One entry instead of one port per app

In development each app has its own port (4200/4201/4202). In the cluster they share one origin
behind the edge, and each remote lives under `/remotes/<name>/`. Two things made that work:

- Native Federation resolves everything in `remoteEntry.json` relative to where it was loaded, so a
  remote doesn't care about its path.
- `finance-shell` reads its manifest **relative to its own code** (`./finance.manifest.json` against
  `import.meta.url`). The absolute `/finance.manifest.json` that worked on port 4201 would have
  fetched the root shell's file on a single origin.

One origin also means the session cookie (`path=/api/finance`) and CSRF work exactly as in
development, and there is no CORS anywhere.

## Blue/green for finance-bff

- Two Deployments, `finance-bff-blue` and `finance-bff-green`, one Service `finance-bff`. The Service
  selects `lab/colour: <bff.active>`.
- Release: deploy the new version as the idle colour, wait until it is ready, then
  `helm upgrade … --set bff.active=green`. Rollback is the same command with the other colour —
  instant, because the old pods are still running.
- Sessions live in PostgreSQL (Spring Session JDBC), so a user signed in on blue is still signed in
  on green. Previews and orders are in the same database.
- The chart refuses to render if `bff.active` is anything but blue/green, or points at a disabled
  colour (the Service would select nothing).
- CI proves the switch: after each upgrade `deploy/k8s/check-active-colour.sh` compares the
  Service's ready endpoints with the IPs of the chosen colour's pods, and the three-level smoke runs
  again.

What blue/green does **not** solve here: both colours share one database, so a migration must work
for the old and the new code at the same time (expand → switch → contract). That is the rule for
every Flyway migration from now on.

## Probes, shutdown and limits

- finance-bff: `startupProbe` (Flyway and the JVM take a while), then liveness and readiness from
  Spring Boot's probe groups on the management port 8081 (never exposed through the edge).
- On shutdown: `preStop` sleeps 10 s so the Service stops sending traffic first, then Spring's
  graceful shutdown finishes the requests in flight (`terminationGracePeriodSeconds: 45`).
- Every container has requests and a memory limit; the web pods run as a non-root user with a
  read-only root filesystem.

## Feature flags at run time

- `features.json` of finance-banking holds `ordersList`. Off: the "Your orders" / "View your orders"
  links disappear, and the order routes have a `canMatch` guard, so their URLs don't exist (not just
  hidden).
- Turning it on or off is `helm upgrade --set features.ordersList=…`: only the ConfigMap changes.
  It is mounted as a directory (not `subPath`), so the kubelet refreshes the file in the running pod
  (within about a minute) and the next page load picks it up. No new image, no restart: CI checks
  the pod names before and after.
- If the file can't be read the product uses the defaults it shipped with (`ordersList: true`).

## Secrets

The chart never contains a secret. It references Secrets by name (`secrets.*` in `values.yaml`):
the database password, the OIDC client secret and Keycloak's admin password. CI generates random
ones per run (the OIDC one is read from the dev-only realm file). In Azure they come from Key Vault
(phase 10).

## Dev-only pieces

PostgreSQL and Keycloak run inside the cluster only for dev and CI (`postgres.enabled`,
`keycloak.enabled`). In Azure they are replaced by a managed PostgreSQL and Microsoft Entra ID; the
bff only needs different values (`database.*`, `oidc.issuer`, `oidc.backchannel`).

## Try it

```bash
npm run build
for app in shell finance-shell finance-banking; do
  docker build -f deploy/docker/web.Dockerfile --build-arg APP=$app -t angular-lab/$app:ci .
done
docker build -t angular-lab/finance-bff:ci server/finance-bff
kind create cluster --name lab
for i in shell finance-shell finance-banking finance-bff; do kind load docker-image angular-lab/$i:ci --name lab; done
kubectl create secret generic angular-lab-database --from-literal=password="$(openssl rand -hex 16)"
kubectl create secret generic angular-lab-keycloak-admin --from-literal=password="$(openssl rand -hex 16)"
kubectl create secret generic angular-lab-oidc --from-literal=client-secret="$(jq -r '.clients[] | select(.clientId=="finance-bff") | .secret' infra/keycloak/lab-realm.json)"
kubectl create configmap angular-lab-realm --from-file=infra/keycloak/lab-realm.json
helm install lab deploy/helm/angular-lab -f deploy/k8s/values-ci.yaml --wait
kubectl port-forward svc/edge 4200:8080
# open http://localhost:4200 — sign in as ana / ana-demo
```

## What to say in an interview

- "Each micro-frontend is its own image and its own Deployment, but users see one origin: an edge
  routes by path. The shells find their remotes from manifests that come from ConfigMaps, so adding
  or moving a remote is a config change, not a rebuild."
- "The BFF is deployed blue/green: two Deployments and a Service whose selector is the switch.
  Sessions are in the database, so switching colour doesn't sign anyone out; rollback is instant.
  The price is that migrations must be backward-compatible."
- "Feature flags are read at run time from a mounted ConfigMap, so we can merge code dark and turn it
  on per environment without redeploying. CI proves the pod isn't restarted."
