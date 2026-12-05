# Authentication and session lifecycle

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> RaCli's own login is described in `docs/AUTHENTICATION.md`. RaCli has since verified that its ID token alone, without cookies, runs reports and subjects. The `enterprise/v1` and `config/sim/v2` families have not been tried with it.

## Confirmed flow

The browser traffic shows OpenID Connect / OAuth 2.0 authorization-code flow.

1. Identity UI loads from `ors-idm.mte5.oraclerestaurants.com/oidc-ui/`.
2. Authorization request:

   ```http
   GET /oidc-provider/v1/oauth2/authorize
   ```

   Observed non-secret configuration:

   ```text
   response_type=code
   scope=openid
   redirect_uri=https://simphony-home.mte5.oraclerestaurants.com:443/enterprise/v1/oauth/callback
   ```

   A `client_id` query parameter was also present. Its value is not needed here.

3. Organization lookup used `/oidc-provider/v1/oauth2/orgIdentifier/{org}`, with `loginHint` and `rememberMe` query parameters. Values are omitted.
4. Login submission:

   ```http
   POST /oidc-provider/v1/oauth2/signin
   ```

   Both 401 and later 200 responses were observed during the user's login attempts. No password or login body is documented.

5. Successful login returned the browser to the portal host:

   ```http
   GET /enterprise/v1/oauth/callback
   ```

   Query parameter names included `code`, `state`, `orgName`, and `showBookmarkUrlMessage`. The callback returned 303 and set cookies.
6. The browser entered the signed-in `/{org}/portal/` UI.

## Report request authentication

Observed report requests carried:

- `Authorization: Bearer <redacted>`
- Cookies
- `clientsessionid`
- `x-requested-with`

Presence alone does not establish which headers/cookies are mandatory or how authorization is enforced. No token or cookie values were copied into project files.

## Renewal

While the API Activity screen was open, this call was observed:

```http
GET /{org}/enterprise/v1/oauth/renewtoken
```

It returned HTTP 200. This confirms a renewal endpoint is used by the UI, but its response contents, refresh credential mechanism, timing, and expiry behavior have not been examined.

## Inferences and unknowns

- The authorization-code exchange likely happens server-side at/behind the callback; no browser token exchange was identified.
- Token storage, token lifetime, refresh scheduling, logout invalidation, and cookie attributes remain unverified.
- PKCE use was not established.
- Service-account access to reporting endpoints has not been tested.
- A live browser session working does not prove that copying a bearer token alone is sufficient or supported.

Do not extract/replay credentials as a substitute for designing an authorized authentication integration. Investigate Oracle-supported integration authentication before production use.
