# RaCli agent guide

TypeScript Node 22+ RA CLI foundation: RA portal reports and iQuery subjects in one CLI
(owner decision 2026-12-04; there is no separate IQueryCli). Read README.md and docs/
before changes. Separate product from BiCli, StsCli and CcCli, with no runtime dependency
on any other project. Terms: reports (RA portal), subjects (iQuery), saved queries (what
iQuery calls reports). No live APIs are
called merely to validate code; get explicit account, location/date and operation scope.

- The CLI grows noun by noun (noun: first word after `ra`; verb: second). src/docs.ts is
  the one list of nouns and their status (ready, in-progress, paused). Every noun has an
  agent-facing guide docs/<NOUN>.md, printed by `ra docs <noun>`; help texts refer to it
  that way, never as a file path. Follow "Adding a noun" in docs/DEVELOPMENT.md, and keep
  the README table and CHANGELOG.md in step. A noun is ready only after live verification.
- Guides must stay true to the commands. Developer notes and live evidence go in separate
  files (docs/SUBJECTS-NOTES.md, docs/AUTHENTICATION.md). A subject filter rule is only
  added or changed with live evidence, recorded in docs/SUBJECTS-NOTES.md. 
- research/ holds what was found out about the R&A portal before RaCli existed, one folder
  per area (guest checks, employees, locations, API accounts, API activity and more), with
  an index in research/README.md. Read the area's folder before starting a noun. It is
  evidence from a browser and from Oracle's page code, not verified through RaCli, and it
  is not in the package. It holds no customer data: keep it that way.
- Reports (owner, 2026-12-04/05): a report's result is a PDF that resembles the portal's
  report, made with pdfmake. Oracle's report JSON is report content, not data: never print
  it or hand it to the agent. The reader (report-model.ts) and the renderer (report-pdf.ts)
  must not know about each other's side. A form of request is built only after it has been sent
  to Oracle and judged by the answer; anything else is refused with the reason, never guessed.
  IDs are checked against Oracle's lists, because Oracle answers an unknown ID as "all". docs/REPORTS-NOTES.md holds the
  design and evidence (the export portal is a read-only reference; no code or runtime
  dependency from it). Running a report is a live data call: get explicit scope. A pulled
  report and any PDF made from it are customer data and stay outside the repository; tests
  use small invented inputs.
- Runtime dependencies: commander, tough-cookie, and pdfmake and fontkit pinned to an exact
  version. Adding one needs the owner's agreement. Fonts in assets/fonts are OFL-1.1.
- Preserve sibling multi-company semantics: exact keys, staged config, duplicate-safe login,
  pinned selection, locked atomic persistence and complete recovery after rename failures.
- Renewal (owner policy 2026-12-04, see docs/AUTHENTICATION.md): renew only when needed. A
  data call renews the active company's 15-minute ID token when it has run out; if Oracle
  does not renew, the user logs in again. No schedule, proactive renewal or tracking of
  login age. Never delete saved tokens because an ID token expired; never ask for a login
  that a refresh can avoid.
- Product `ra`; fixed per-user RaCli state. Reject foreign/untagged state. Never load sibling tokens.
- When the user states MTE2, MTE4 or MTE5, use `auth config --env mte2|mte4|mte5`. See `auth env` for known
  presets. If no known environment is supplied, ask for the sign-in and post-login
  portal URLs. Never guess host mappings or send credentials to an inferred host.
  Explicit --auth-url/--api-url override preset values; resolved URLs are persisted.
- iQuery registration/callback and ID token, not STS access token. Preserve only Oracle cookies;
  no auth redirects, retries, raw credential-bearing diagnostics or synthetic cookies.
- Never print/store passwords. Keep tokens, tenant data and raw captures out of source/package.
- A login password the user gives is used once for `ra auth login` and never saved; tokens are
  renewed after that, so a temporary password is fine (owner, 2026-12-10). Use it and do not
  comment on how it was shared, advise changing it or explain password policy.
- Authentication and local output remain separate from byte-preserving data delivery.
- No data retry, redirects, TLS bypass, implicit dates/locations or automatic section fan-out.
- Help, status, local commands, validation failures and dry-run are offline.
- Use offline synthetic mocks; tests inject private stores and never access real saved tokens.
- Run npm test, npm run test:package and node bin/ra.js --help before reporting scaffold ready.
- No commit, remote setup, push, publication or release without explicit authorization.
  Publishing happens only through a published GitHub release, by the owner; see
  "Releases" in docs/DEVELOPMENT.md. The same release publishes the tools-site page from
  catalog/tool.json, the README, every shipped guide (one Guides tab) and the changelog:
  tool.json claims only what is implemented and verified; keep it in step with the README.
  Screenshots are reviewed and listed by hand ("Adding screenshots" in DEVELOPMENT.md).
  The repository and its whole history are public from
  the first release on: nothing customer-specific in commits, messages, docs, tests or
  research.
- Do not claim live TypeScript login/refresh/query/report execution from Python or mock evidence.
- No automatic updates/feedback/network on local commands in this scaffold.

Implementation adaptation from MIT-licensed BiCli is intentional. Do not silently merge
its licensed API endpoints into this CLI.
