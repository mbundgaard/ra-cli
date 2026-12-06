# Authentication

RaCli follows the sibling CLIs' company lifecycle, with its own product marker `ra`,
fixed per-user directory `RaCli`, and registry `RaCli.json`. No token sharing or implicit
imports from STS, BI, CC, the old C# CLI, or browser profiles. Foreign product markers,
untagged legacy files, unknown fields and malformed state are rejected, not reset.

## Environment configuration

`auth env` lists verified presets locally. `auth config --env mte5` sets:

- Auth: `https://ors-idm.mte5.oraclerestaurants.com`
- API: `https://simphony-home.mte5.oraclerestaurants.com`

`auth config --env mte2` sets:

- Auth: `https://ors-idm.mte2.oraclerestaurants.com`
- API: `https://simphony-home.mte2.oraclerestaurants.com`

`auth config --env mte4` sets:

- Auth: `https://mte4-ohra-idm.oracleindustry.com`
- API: `https://simphony-home.mte4.oraclemicros.com`

The MTE4 pair was used through RaCli with explicit addresses for weeks before it was
added as a preset (owner, 2026-12-06).

The user's stated MTE2, MTE4 or MTE5 provisioning is sufficient to select that preset. If
the provisioning environment is unspecified or unsupported, ask for the sign-in and
post-login portal URLs instead of guessing. Only MTE2, MTE4 and MTE5 are included.

Explicit `--auth-url` and `--api-url` flags override the preset, independently and
regardless of argument order. Both concrete URLs are persisted, not derived again
at runtime. Without `--env`, existing URLs are retained unless explicitly overridden.
Configuration remains staged and does not change already-issued tokens or saved
company endpoints; successful login commits the profile. For same-user existing
profiles, explicitly log out before logging in to apply a configuration replacement.

## Protocol

- Oracle authorization-code + PKCE S256, scope `openid`.
- Built-in public iQuery client registration; callback `iquery://login`.
- GET authorize establishes Oracle cookies; POST signin preserves only cookies Oracle supplied.
- Never synthesize cookies or follow redirects. Validate the callback before token exchange.
- Use `id_token`, not the STS `access_token`; require a refresh token on new login.
- Refresh sends `client_id`, `grant_type=refresh_token` and `refresh_token`, matching the
  inspected C# iQuery flow. Save rotated refresh tokens; retain the prior one if omitted.
- No password persistence, raw auth response logging, or auth-response exports.
- Verified HTTPS outside synthetic loopback tests; bounded timeout, no auth retry.

This differs from the earlier Python proof, which synthesized OAuth cookies for direct
signin. This implementation deliberately uses Oracle's authorize response cookies, in
line with the sibling CLIs' safety contract. Live compatibility still needs verification.
The protocol uses the custom callback as data, not an installed OS protocol handler.
Browser-based SSO/MFA is not yet implemented. `auth login --interactive` provides a
hidden local-terminal password prompt for the direct-login flow. It rejects pipes,
conflicts with --password, and cancels on Ctrl+C/EOF or a five-minute timeout.
Duplicate valid same-user logins skip the prompt. A cancelled prompt releases the
state lock without changing the registry or issuing a login request.

## Company lifecycle

Keys are explicit `enterpriseShortname@lowercaseAuthHostname`, not decoded client IDs.
The org is case-preserved. Selection and deletion require the exact saved key.
Config stages the next login without modifying profiles/tokens. Successful login saves
and selects the company. Failed login preserves prior profiles and selection. Same-user
unexpired duplicate login reports saved credentials without another Oracle call or
changing selection. To replace configuration, deliberately log out/select as help describes.

## Renewal

Owner policy, 2026-12-04: renew only when needed. There is no schedule, no timer and no
tracking of how old the saved login is.

Before a data call, the selected company key is pinned. If that company's ID token has
less than a minute left, it is renewed once with the saved refresh token, and the call
then runs with the new ID token. Oracle's ID token lasts 15 minutes, so this happens at
most once per 15 minutes of use. Nothing else is renewed: other saved companies are not
touched until they are the company in use.

- Success saves the returned ID token and refresh token.
- If Oracle does not renew, the saved tokens are kept, no data request is sent, and the
  user is told to log in again (see below). The next call tries once more.
- Saved tokens are never removed because an ID token expired. Only `auth logout`,
  `company delete`, a new login or `auth restore` replace or remove them.
- Unknown expiry is retained and never guessed or automatically renewed.
- Explicit `auth refresh` renews every saved company now. It is never required.
- No data retry after 401. The original response is delivered.

Observed live on MTE2, 2026-12-04:

- The ID token's own `exp` claim is 900 seconds after `iat`, matching `expires_in`.
- A read sent 32 seconds after that expiry was refused with HTTP 401.
- A refresh sent after the ID token had expired returned HTTP 200, and the following read
  succeeded without a login.
- Each refresh returned a different refresh token.
- A refresh token left unused for 11 hours 49 minutes was still accepted: the next data
  call renewed (HTTP 200) and ran without a login. This is the longest idle period
  tested so far.

Not known: how long a refresh token lives. The export backend's working theory is about
24 hours, from connections that failed when first used a day or more after their last
renewal. Oracle's answer to an expired refresh token has not been observed, so a refused
renewal is reported and the saved tokens are kept rather than classified and deleted.

### After an idle period

If the CLI is left unused until the refresh token has lapsed, the next data call cannot
renew and the user logs in again. That is accepted behaviour, not a fault to work around.
Do not add scheduled or proactive renewal.

- Oracle answers but does not renew: exit 9, `Oracle did not renew the saved login`,
  with the hint `Run ra auth login.` No data request is sent.
- Oracle cannot be reached: exit 10, `Could not reach Oracle to renew the saved login`.
  This is not a reason to log in again.

State files written by earlier builds may contain a `refreshAfter` field from the retired
schedule. It is accepted, ignored and dropped on the next save.

Auth mutations are locked and persisted atomically. Each company's rotation is persisted
before advancing to another. A complete recovery file survives rename failure; do not
retry refresh with stale credentials after a persistence failure. `auth restore` accepts
only an explicitly RA-tagged registry and requires `--force` to replace configured state.

## Storage

- Windows: `~/AppData/Roaming/RaCli/RaCli.json`
- macOS: `~/Library/Application Support/RaCli/RaCli.json`
- Linux: `~/.config/RaCli/RaCli.json`

No user-facing storage-directory override or application environment-variable config.
Tests inject private temporary stores internally. Tokens are JSON, not encrypted by a
credential vault. Directory/file modes are restrictive where supported; Windows state
privacy relies on the user's application-data ACLs. Protect backups/recovery copies.
Large response files additionally receive a current-user-only Windows ACL.

## Data API credentials

The initial RA and developer iQuery reads send only Accept and Bearer ID token (plus JSON
content type for POST). No browser cookies or `clientsessionid` are added. The Python
experiment established this for a limited set of reads, not all portal endpoints.
Future cookie-dependent endpoints must be modeled explicitly, not silently impersonated
through a browser token scrape or undocumented fallback.
