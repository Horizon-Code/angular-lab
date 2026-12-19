# 05 · Sign-in through the BFF: OIDC, the session cookie and CSRF

Study sheet for phase 5. What was built, why, and what to say about it in an interview.

## The shape

```
browser ── FINANCE_SESSION (HttpOnly) ──> /api/finance ──> finance-bff ── tokens (server-side) ──> Keycloak / Entra ID
        <── FINANCE_XSRF (readable) ─────                     └── session in PostgreSQL (Spring Session)
```

The browser never sees an access token or a refresh token. It holds one opaque cookie that only means "this session" to the BFF. The one exception: to sign out at the provider, the page gets a URL that carries the ID token as `id_token_hint` (standard OIDC RP-initiated logout); it identifies the user, it grants no access to any API.

## Why a BFF and not tokens in the SPA

- A token in JavaScript (memory, `localStorage`) can be stolen by any script that runs on the page (XSS, a compromised dependency). An HttpOnly cookie cannot be read by script.
- The current guidance for browser apps (IETF *OAuth 2.0 for Browser-Based Applications*) ranks "backend for frontend" as the most secure pattern.
- The BFF is a **confidential client**: it has a client secret, which a SPA can never keep.

## The flow (authorization code + PKCE)

1. `finance-shell` sees no session (`GET /api/finance/session` → `{authenticated:false}`) and navigates the page to `/api/finance/login?returnTo=/finance/banking`.
2. The BFF stores `returnTo` (only a path of this origin: no open redirect) and redirects to the provider with `state`, `nonce` and a **PKCE** challenge (`S256`).
3. The user signs in at the provider, which redirects back to `/api/finance/login/oauth2/code/lab-idp?code=…&state=…`.
4. The BFF checks `state`, exchanges the code **plus the PKCE verifier** for tokens on the back channel, checks the ID token (signature from the provider's keys, issuer, audience, nonce), stores everything in the session and sends the browser back to `returnTo`.

PKCE matters even for a confidential client: a code intercepted on the way back is useless without the verifier, which never left the server.

## The cookie

`FINANCE_SESSION; Path=/api/finance; HttpOnly; Secure; SameSite=Lax`

- `HttpOnly`: script cannot read it.
- `Secure`: HTTPS only (browsers treat `http://localhost` as secure, so local development works).
- `SameSite=Lax`, not `Strict`: step 3 is a top-level navigation coming from the provider's site; with `Strict` the browser would not send the cookie and the BFF could not find the saved `state`.
- `Path=/api/finance`: the cookie goes only to finance's API. Another industry's API never receives it. **Each industry has its own session; they never share a token.**

Lesson from this phase: Spring Session ignores the servlet container's cookie settings. The YAML said `FINANCE_SESSION`; the browser got `SESSION; Path=/`. Only a test that read the raw `Set-Cookie` header caught it (`docs/sensor-log.md`).

## CSRF

A cookie is sent automatically, so another site could make the browser send a request with it. `SameSite=Lax` already blocks cross-site POSTs in modern browsers, but it is one layer, not the whole defence.

- The BFF sets `FINANCE_XSRF`, a cookie the page **can** read (`Path=/`, `SameSite=Strict`).
- Angular's HttpClient copies it into the `X-FINANCE-XSRF` header on every change (POST, PUT, PATCH, DELETE) to a relative URL (`withXsrfConfiguration`).
- The BFF refuses a change whose header does not match the cookie. Another site cannot read the cookie, so it cannot forge the header.
- Each industry has its own names, so finance's token never travels to another industry's API.
- Sign-out is a POST with the token, so no other site can sign the user out.

## Who sees what

- Without a session: 401 Problem Details on every finance endpoint except health, the contract and the session endpoints. Never a redirect: the page decides how to sign in.
- An identity with no bank client linked (`client_login`): 403.
- A preview or an order only exists for its owner: everything is scoped to the current client, so someone else's id is a 404 (a 403 would confirm it exists). Tested with two users.

## The session belongs to the industry shell

- `FinanceSession` is **not** `providedIn: 'root'`. With one federation runtime, `root` is the root shell's injector, shared by every industry: a root service would be one session for all of them.
- `finance-shell` provides it in its routes (`provideFinanceSession()`); a guard sends an anonymous user to sign in. `finance-banking` provides its own only when it runs alone (port 4202).
- Sheriff: `libs/finance/security` is `area:finance`, `type:security`; the root shell may not import it, and a provoked violation proves the rule bites.
- Sign-out in one tab reaches the others through `BroadcastChannel`.

## Lifetimes

- Idle: 30 minutes. Absolute: 8 hours from sign-in, however active the user is (`lab.session.max-lifetime`). A signed-in session with no recorded sign-in time is ended too: a future sign-in path cannot forget the limit.
- A preview never outlives the session: its expiry is the earlier of its own rule (3 minutes at market) and the end of the session.

## Sessions in the database

Sessions live in PostgreSQL (Spring Session JDBC), not in one JVM's memory. Two replicas of the server, or a blue and a green version during a deployment, serve the same user. That is what makes blue/green possible in phase 9.

## Local and CI vs Azure

- Locally and in CI: Keycloak in docker-compose, realm `lab`, demo users `ana` and `ben`. The browser reaches it as `localhost:8180` and the BFF as `keycloak:8180`. Tokens always carry the browser-facing issuer, so the BFF sets the endpoints one by one instead of discovering them.
- In Azure: Microsoft Entra ID, same code, other endpoints and a secret injected from outside (gate G2). A new provider is a new row in `client_login`, not a change to the bank's data.

## Known limits (written down, not done)

- The CSRF token is not tied to the session: the server only checks that cookie and header match. Someone controlling a sibling subdomain could plant the cookie. With a real domain: `__Host-` prefix on the cookie, or a token signed with the session id.
- A tab that missed the sign-out broadcast (e.g. banking alone on another port) gets a 403 on its next change, not a sign-in prompt.
- 401/403 and the session cookie are not yet declared in the OpenAPI contract (no security scheme).
- The demo users' links (`client_login`) live in a regular migration; before a public deployment they move to a demo-only migration.

## Interview questions this answers

- "Where do you keep tokens in an SPA?" No access or refresh token in the browser: BFF, HttpOnly cookie, tokens server-side (the ID token only travels as `id_token_hint` at sign-out).
- "Why PKCE if you have a client secret?" A stolen code is useless without the verifier.
- "Why Lax and not Strict?" The redirect back from the provider is cross-site.
- "How do you stop CSRF with cookies?" Double-submit token in a header, plus SameSite.
- "Micro-frontends and auth?" The session belongs to the industry shell, never to a global root service; the build enforces it.
