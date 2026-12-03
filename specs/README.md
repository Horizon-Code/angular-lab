# Specs

One spec per feature, written by the `spec-writer` agent from `.factory/templates/spec.md` and approved before any code is written.

| Spec | Status |
|---|---|
| [banking-review](banking-review.md) — order review with server validation, consent and confirmation | **delivered** · slice 1 (ticket loading) and slice 2 (see next row) |
| [banking-review-server-preview](banking-review-server-preview.md) — slice 2: review and confirmation with a server-side preview (opaque id in the URL, single-use confirmation, expiry, resuming, re-validation) | **delivered** (3 Dec 2026) · keeps AC-5 – AC-12 of banking-review, adds AC-13 – AC-29 · every AC has a component test and an E2E test |
