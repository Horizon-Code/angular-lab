# Specs

One spec per feature, written by the `spec-writer` agent from `.factory/templates/spec.md` and approved before any code is written.

| Spec | Status |
|---|---|
| [banking-review](banking-review.md) — order review with server validation, consent and confirmation | approved · slice 1 (API contract + ticket loading) delivered; the API is now served by `finance-bff` |
| [banking-review-server-preview](banking-review-server-preview.md) — slice 2: review and confirmation with a server-side preview (opaque id in the URL, single-use confirmation, expiry, resuming, re-validation) | ready-for-approval · keeps AC-5 – AC-12 of banking-review, adds AC-13 – AC-29 |
