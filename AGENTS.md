# RaCli agent guide

TypeScript Node 22+ RA portal CLI foundation. Read README.md and docs/ before changes.
Separate product from BiCli, StsCli, CcCli and the planned IQueryCli. No live APIs are
called merely to validate code; get explicit account, location/date and operation scope.

- Keep scope small: authentication, companies, renewal, report definitions/filters and one section.
- Preserve sibling multi-company semantics: exact keys, staged config, duplicate-safe login,
  pinned selection, +24h success/+1h failure scheduling, expired-token cleanup, locked atomic
  persistence and complete recovery after rename failures.
- Product `ra`; fixed per-user RaCli state. Reject foreign/untagged state. Never load sibling tokens.
- When the user states MTE5, use `auth config --env mte5`. See `auth env` for known
  presets. If no known environment is supplied, ask for the sign-in and post-login
  portal URLs. Never guess host mappings or send credentials to an inferred host.
  Explicit --auth-url/--api-url override preset values; resolved URLs are persisted.
- iQuery registration/callback and ID token, not STS access token. Preserve only Oracle cookies;
  no auth redirects, retries, raw credential-bearing diagnostics or synthetic cookies.
- Never print/store passwords. Keep tokens, tenant data and raw captures out of source/package.
- Authentication and local output remain separate from byte-preserving data delivery.
- No data retry, redirects, TLS bypass, implicit dates/locations or automatic section fan-out.
- Help, status, local commands, validation failures and dry-run are offline.
- Use offline synthetic mocks; tests inject private stores and never access real saved tokens.
- Run npm test, npm run test:package and node bin/ra.js --help before reporting scaffold ready.
- No commit, remote setup, push, publication or release without explicit authorization.
- Do not claim live TypeScript login/refresh/query/report execution from Python or mock evidence.
- No automatic updates/feedback/network on local commands in this scaffold.

Implementation adaptation from MIT-licensed BiCli is intentional. Do not silently merge
its licensed API endpoints or iQuery command surface into this portal CLI.
