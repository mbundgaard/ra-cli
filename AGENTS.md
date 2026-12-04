# RaCli agent guide

TypeScript Node 22+ RA CLI foundation: RA portal reports and iQuery subjects in one CLI
(owner decision 2026-12-04; there is no separate IQueryCli). Read README.md and docs/
before changes. Separate product from BiCli, StsCli and CcCli, with no runtime dependency
on any other project. Terms: reports (RA portal), subjects (iQuery), saved queries (what
iQuery calls reports). No live APIs are
called merely to validate code; get explicit account, location/date and operation scope.

- Keep scope small: authentication, companies, renewal and subjects. docs/SUBJECTS.md is the
  agent-facing guide and must stay true to the commands; docs/SUBJECTS-NOTES.md records the
  live evidence. A filter rule is only added or changed with live evidence, recorded there.
  Use the terms noun and verb for the command words. Report work is paused by the owner (2026-12-04) pending a
  rethink towards PDF output: leave the existing `ra reports` commands untouched.
- Preserve sibling multi-company semantics: exact keys, staged config, duplicate-safe login,
  pinned selection, locked atomic persistence and complete recovery after rename failures.
- Renewal (owner policy 2026-12-04, see docs/AUTHENTICATION.md): renew only when needed. A
  data call renews the active company's 15-minute ID token when it has run out; if Oracle
  does not renew, the user logs in again. No schedule, proactive renewal or tracking of
  login age. Never delete saved tokens because an ID token expired; never ask for a login
  that a refresh can avoid.
- Product `ra`; fixed per-user RaCli state. Reject foreign/untagged state. Never load sibling tokens.
- When the user states MTE2 or MTE5, use `auth config --env mte2|mte5`. See `auth env` for known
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
its licensed API endpoints into this CLI.
