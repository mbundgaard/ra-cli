# Open questions and integration considerations

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> The questions about reports have since been answered in `docs/REPORTS-NOTES.md`. Those about people, locations, API accounts and API activity are still open.

## What is established

- Portal report IDs match API report IDs, demonstrated with reports 50 and 125.
- Reports use common definition/filter/generation routes but different parameter sets.
- Check drill-downs use internal IDs, not just visible check numbers.
- The portal also exposes people search, POS configuration reads, and stored API activity payload retrieval.
- Browser report requests use bearer authentication plus cookies and a client-session header.
- A token-renewal endpoint was observed.

## Recommended next investigations

1. Inspect sanitized report definition and filter responses for 50 and 125.
   - Identify declared section IDs and required filters.
   - Decode date selection modes and hierarchy IDs.
   - Establish whether a generic report client can be generated from metadata.
2. Inspect sanitized report section response schemas.
   - Map section IDs to widgets.
   - Identify row, column, total, pagination, and error structures.
   - Determine whether receipt/journal sections return text, markup, or structured records.
3. Observe UI changes for a date range, multiple locations, and revenue-center selection.
   - Do not infer nested-array semantics from one sample.
4. Investigate session lifecycle without exporting credentials.
   - Token storage and expiration.
   - Renewal request/response behavior.
   - Logout/session invalidation.
   - Which headers/cookies are actually required.
5. Check Oracle documentation and support terms for authorized integration access.
   - Supported Reporting and Analytics APIs.
   - Service-account authentication and scopes.
   - Rate limits, compatibility/versioning, and data retention.
6. For API Activity, establish request/response correlation and pagination rules without replaying transactions.

## Potential applications

Subject to access rights and a supported authentication approach:

- A check finder linking search results to journal and receipt views.
- Consolidated tender and closed-check dashboards.
- Read-only operational diagnostics for integration traffic.
- A metadata-driven report runner with explicit date/location selection.

These are possibilities, not implemented features or proof of API support.

## Guardrails

- Prefer documented integration APIs for production.
- Keep browser profiles and raw captures out of version control.
- Never embed bearer tokens, passwords, or cookies in scripts or documentation.
- Treat report exports, receipts, people details, and API payloads as sensitive business data.
- Start with read-only, narrowly scoped requests and explicit user authorization.
- Do not assume user-management or transaction POST endpoints are safe to replay.
- Bound concurrency, pagination, and retries; learn platform limits before bulk extraction.
- A successful request under one user's session does not establish other users' access or backend authorization rules.

## Not visible from current evidence

Database technology/schema, SQL queries, report engine internals, POS-to-reporting synchronization timing, supported external authentication, complete endpoint coverage, and historical retention remain unknown.
