sha: 042a76a398fd3cda22d87f8b75751b48e7ff5fb7
repo: virtual-lab
round: 1 (post-batch, after landing)
reviewer: opus (fresh, security)
open-blocking: 0
---
- [debt] non-blocking backend/scripts/lti-add-registration.js:108 — an empty repeated `--deployment-id` is dropped silently (base refused a lone one with exit 2); fails closed
- [debt] non-blocking backend/scripts/lti-add-registration.js:111 — `takesValue[flag]` on a plain object accepts bare `constructor`/`toString` positionals; nothing is polluted, same on the base
- [debt] non-blocking backend/scripts/lti-add-registration.js:136 — `--from-moodle` with a trailing space stores `%20` endpoints; same on the base
- [debt] non-blocking backend/scripts/lti-add-registration.js:21-24 — header comment still gives the `--issuer` advice the doc dropped
- Note: the hidden AC-19 file is red on this tip although every code clause of AC-19 holds in a spec-only probe → blocker B-20261130T1030Z-P1f
