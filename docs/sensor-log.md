# Sensor log

Light record of what the sensors (Sheriff, tests, stop hook, reviewer) caught while the factory builds this lab. One line per catch: date · sensor · what it caught · what changed.

| Date | Sensor | Caught | Change |
|---|---|---|---|
| 2026-11-09 | Provoked test of Sheriff | The first industry rule allowed a `health-shell` to import the finance domain (any `type:*` target passed) | Industry rule narrowed to "same industry or shared UI"; provoked tests kept in the spike as the sensor's own test |
| 2026-11-09 | `ng mcp` best practices (Angular 22.2.6) | Factory house rule "OnPush on every component" is outdated: OnPush is the default in v22 | Factory `AGENTS.md` updated |
| 2026-11-09 | Independent reviewer (banking-review slice 1) | Keyboard focus fell to `<body>` after **Try again**; the mock answered an unknown instrument as a business rejection (`invalid-price`) | Focus moves to the page heading (tested); mock answers 400/404 (tested). Approved with no blocking notes |
| 2026-11-09 | Independent reviewer | **Try again** button styled in the page instead of coming from `libs/shared/ui` | Deferred: shared button in slice 2 |
| 2026-12-01 | CI (`stack-smoke`) | Hand-written `mvnw` assumed `curl`/`wget`; the `eclipse-temurin:25-jdk` image has neither, so the image build failed (exit 127). The independent reviewer had said the image had curl. | `mvnw` falls back to a tiny Java downloader, like the official wrapper. Lesson: a CI run beats a reviewer's memory of a base image. |
| 2026-12-01 | Independent reviewer | README claimed *every* error is Problem Details; filter-level errors go through `/error` and would not be. | Claim narrowed; to cover in phase 5 when security filters arrive. |
| 2026-12-01 | Provoked test (shared reference cases) | Lowering the minimum fee on the TypeScript side only fails the shared `orderFee` case (and two mock tests); removing a currency from the generated contract fails the compile-time checks in `contract.ts` | Kept as the proof that the two-sided checks bite |
| 2026-12-01 | Independent reviewer (phase 2) | **TypeScript and Java disagreed by a cent** on pence orders: `7.5 * 1.17` is `8.774999999999999` in a double, so 750 GBp became 8.77 EUR in the browser and 8.78 EUR on the server. No shared case covered it. Also: order pricing written twice but not shared; a 12-character `1e999999999` quantity could hang the server; fees accepted minor units | New shared cases (750 GBp, tiny leftovers, exact-after-FX, a `priceOrder` section, minor-unit fee); `round2` cuts float noise to 15 significant digits; pricing moved into the TS domain; fee charged on the value the client sees; fxRate per major unit; `@Digits` bounds on numbers; 400/404 documented in OpenAPI |
