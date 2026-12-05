# Python shared-auth implementation and test status

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> The Python files named here were not copied; RaCli's TypeScript login replaced them.

## Files

- `ra_auth.py`: Python translation of the relevant C# authentication flow, shared in-memory bearer session, refresh, iQuery reads/execution, RA report definition/generation.
- `scripts/test_login.py`: interactive MTE5 login for the test company and cross-API read-only test.
- `scripts/auth_probe.py`: initial existing-session compatibility probe, limited to MTE5 and the test company.
- `tests/test_auth.py`: offline tests with dummy credentials and mocked HTTP responses.

Terminology: iQuery API means `/query-service/v1/...`; RA API means endpoints used by the RA portal.

## Run locally

From the investigation folder (`D:/Source/RA-Test/references/portal-investigation/python-proof`, not copied here) in an interactive terminal:

```powershell
python scripts/test_login.py
```

Enter username and password only into this local prompt. Password entry is hidden. The command does not save credentials, tokens, or response bodies. Do not pipe credentials or pass them on the command line.

It translates the C# direct sign-in path: S256 PKCE context sent with `/oauth2/signin`, authorization-code exchange at `/oauth2/token`, and selection of `id_token` as bearer, matching RA source. If the account requires an interactive SSO/MFA continuation, this direct-login command will stop. The library also implements authorization URL creation and callback validation, but browser integration is not yet wired up.

After login it tests the same bearer, without cookies or client-session headers, against:

1. GET `/query-service/v1/reports`
2. GET `/query-service/v1/metadata`
3. GET `/{org}/reports/v1/reports/50`

Only statuses and structural summaries are printed. The command does not generate a report, create/delete saved reports, or change accounts. Library execute/generate methods exist but have not been live-tested.

## Current verification status

- Nine offline unit tests pass; Python syntax compilation passes.
- Existing C# session candidates were found to belong to another environment and company. The probes refused them before making authenticated requests. Those sessions were not refreshed or modified.
- The user ran `python scripts/test_login.py` locally for MTE5 and the test company, and reported successful login and authorization-code exchange.
- Live results reported by the user: iQuery saved reports HTTP 200 (list, 4 items); iQuery metadata HTTP 200 (object); RA report 50 definition HTTP 200 (object).
- This verifies that the same Python-acquired ID-token bearer works for these iQuery API and RA API read endpoints without browser cookies or `clientsessionid`.
- Report generation, query execution, live refresh, other accounts, and administrative endpoint access remain untested. Results are from the user's local execution, not an independent assistant replay.

If iQuery succeeds and RA returns 401/403, do not assume the identity provider is wrong or attempt to bypass authorization. Investigate token audience/client restrictions and the RA API's session requirements. A 200 on report definition is a useful first milestone, not proof of access to report generation or administration APIs.

## Deliberate differences from C#

- No plaintext session persistence.
- Explicit approved IDM origin instead of automatic credential forwarding to a discovered host.
- No automatic redirects.
- Authentication errors omit raw response bodies.
- Refresh failure stops, rather than retrying with an expired credential.
- Automatic 401 retry is bounded and exposed only through the read-oriented methods in this prototype.
