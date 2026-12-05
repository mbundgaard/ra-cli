# API accounts and password link: what a browser session showed, 2026-12-05

> Written by the coordinator on 5 December 2026 and brought in from the workspace's `briefs/` folder. It records what Oracle's page sent in a browser, not what RaCli has sent; see the [research index](../README.md). It was already sanitised: no names, addresses, IDs, tokens or passwords.
>
> It is the evidence behind the writes of `api-accounts` (`send-details`, `update`, `create`, for Business Intelligence accounts, and `update` of a Configuration and Content account's email address). The sections from "Asking for a reset" on were added to the brief later and brought in on the same day; "Configuration and Content accounts" and "The account page's own reset button" are the last of them; the reset button is what `reset-password` sends. `docs/API-ACCOUNTS-NOTES.md`, "What the writes will need", says what of it is built, what is still only read from the page code, and what is unknown. The part on setting a password from the emailed link belongs to a later noun, `password`.

A record for building the writes of `api-accounts` and the noun `password`. The owner
worked in Oracle's portal in a Camoufox browser; the coordinator read the requests the
page sent. Two companies: one on MTE4 (reading, "send details", three updates) and one
on MTE2 (create, set password). Sanitised: no names, addresses, IDs, tokens or
passwords. Oracle's own vocabulary is kept. Raw captures stay in the git-ignored
`RaCli/references/browser-capture/`.

What "answer seen" means below: the page-side recorder kept Oracle's answer. Where it
says "answer not kept", only the request and the status are known.

All portal requests are under `https://{api host}/{org}/enterprise/v1/`.

## Opening the API Accounts page

| Request | Answer seen |
| --- | --- |
| `GET apiaccounts/getAvailableFeatures` | `{simphonyEnabled:true, biApiEnabled:false, cncapiEnabled:false, ctapiEnabled:false}` |
| `GET biapiaccounts/getAvailableFeatures` | same four flags, only `biApiEnabled` true |
| `GET cncapiaccounts/getAvailableFeatures` | same four flags, only `cncapiEnabled` true. **On the second company: HTTP 403.** |

Each family answers for itself. A company need not have all three.

## Reading (BI)

| Request | Answer seen |
| --- | --- |
| `GET biapiaccounts/getAllLocationsAndHierarchies` | `{items:[{orgLevelName, orgLevelId:number}], count}`: 229 entries |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=level` | bare array of 41: `{id:string, locationName, locRef, type:1, numTotalLocations, selectedLocations, selectedState:[]}` |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | bare array of 229, same fields: 41 of `type` 1 (levels) and 188 of `type` 0 (locations). **Every entry has `id`, `locationName` and `locRef`.** No `id` equals its `locRef`. |
| `GET biapiaccounts?type=BI` | bare array (18): `userId, username, clientId, isUserDisabled, lastSignIn, type, isOrgAccessAllowed, locationIdList:[number], clientScopes:[string], activeTokens:number, orgLevelId:number, creationStatus, authZRole:number` |
| `GET biapiaccounts/clientScope?type=BI` | `{items:[2 × {title, attr:{id}, children:[8 × {title, attr}]}]}` (the second group has fewer children) |
| `GET biapiaccounts/{userId}?type=BI` | `userId, username, email, clientName, clientId, isUserDisabled, type, isOrgAccessAllowed, locationRefList:[string], clientScopes:[string], activeTokens, orgLevelId, orgShortName, creationStatus, authenticationServer, applicationServer, authZRole, redirectURLs:[], islocationLevel` |
| `GET biapiaccounts/getConnectionValues` | sent when the add dialog opens; answer not kept |

- The list has `lastSignIn` and `locationIdList`, which the detail lacks. The detail has
  `email`, `clientName`, `locationRefList`, `orgShortName`, the two servers,
  `redirectURLs` and `islocationLevel`, which the list lacks.
- Nothing that looks like a password or secret in either. `activeTokens` is a count.

## Send details

`POST biapiaccounts/sendApiDetails/{userId}`, **no body**. Answer: 200, empty, no
content type. What mail it produces for an account that already has a password was not
looked at.

## Update: the whole account is posted back

`POST biapiaccounts/{userId}` with the account as read from the detail, plus
`clientScope:"BOTH"`, `locationIdList` and `isApiAccountDeleted:false`. Answer seen
(first two updates): 200 with the account, the fields sent plus `isClientDisabled`.
After a save the page reads the list again.

Three updates were watched on one account that started "by level":

| What the owner changed | What differed in the body from the account's state before |
| --- | --- |
| The email | `email`; and `isOrgAccessAllowed` false → true (see below) |
| Level → selected locations (183 of 188) | `isOrgAccessAllowed` true → false; `locationIdList` [] → 183 IDs **as strings**; `orgLevelId` → null. Answer: `locationIdList` as 183 **numbers**, `locationRefList` filled by Oracle with the 183 references, `orgLevelId` absent, `islocationLevel` still true |
| Back to the same level | `isOrgAccessAllowed` false → true; `locationIdList` → []; `orgLevelId` → the level's ID. Answer not kept (the session ended on the next request) |

- **`isOrgAccessAllowed` true with an `orgLevelId` is "by level"; false with a
  `locationIdList` is "selected locations".** The detail read of a by-level account
  said false, and the page sent true: the page writes the mode, it does not copy the
  field.
- **The page appends the two "definitions only" scope IDs (7009, 7010) on every save,
  even when present.** The body went from 10 to 12 to 14 entries; Oracle echoed 12.
  Whether Oracle stores duplicates was not read back. RaCli should send each ID once.
- Not watched: changing permissions, redirect URLs, disable and enable, delete.
- Right after the third save the list read answered 401 and the page went to the login
  service, although the page had called `GET oauth/renewtoken` (200) just before.

## Create (BI), on the second company

`POST biapiaccounts` (no ID in the address). Status 200. Answer not kept. The page then
read `GET biapiaccounts/{new userId}?type=BI`.

Body, 14 fields, as Oracle's page code had predicted:

```
isUserDisabled: false        userId: ""            username: <typed>
clientId: ""                 email: <typed>        type: "BI"
clientScopes: [7002,7003,7004,7005,7006,7007,7008,7033,7009,7010]   (each once)
isOrgAccessAllowed: true     orgLevelId: <a level ID, number>       locationIdList: []
creationStatus: true         isApiAccountDeleted: false
clientScope: "BOTH"          redirectURLs: []
```

Left out, compared with an existing account: `clientName`, `locationRefList`,
`activeTokens`, `orgShortName`, the two servers, `authZRole`, `islocationLevel`.

**Creating sends an email by itself**, to the account's address, without "Send
details". Subject line "Set your API account password". It names the account, its type
in words, the enterprise name and short name, and carries a link:

```
https://{login host}/oidc-ui/?root=setpwd&token={token}
```

The token is 71 characters of base64 and decodes to `{uuid}.{16 letters and digits}`.
The mail holds no client ID, no server address and no password.

## Setting the password from the link

All on the login host, under `/oidc-provider/v1/`, **no company in the path, no
Authorization header**.

1. `GET /oidc-ui/?root=setpwd&token={token}`: the page.
2. `POST user/usertokenvalidator/{token}`: token in the path, no body,
   `Content-Type: application/json`, `X-Requested-With: XMLHttpRequest`. Status 200,
   JSON of 261 bytes. Answer not kept; it presumably gives the `opUserId` and
   `organizationId` that step 3 sends.
3. `POST user/resetPwd`, with the header `reason: set` and `X-Requested-With`. Body:

   ```
   { opUserId: <36 characters>, organizationId: <number>, currentPwd: <the NEW password>, pwdResetToken: <the token> }
   ```

   - A password that breaks the rules: **400**, JSON of 98 bytes. Answer not kept.
   - A valid one: **200**, JSON of 16 bytes. Answer not kept.
   - The token still worked for the second attempt after the 400.
4. The page then went to the portal, which logged the browser's signed-in user out
   (`POST oauth/logout`) and showed the login page.

The browser carried the signed-in user's cookies on the login host (`oidc_token`,
`oidc_rtoken`, `expiresIn`, `trace_id`) and a load-balancer cookie. **Whether the two
calls work with no cookies at all is the thing to test first**; a person opening the
mail on another machine has none, so it should.

## Still to see

- The answers of `usertokenvalidator` and of `resetPwd` (400 and 200), and where the
  password rules come from.
- What "Send details" mails for an account that has a password: the same "set password"
  link (then it is the reset) or something else.
- What a spent or made-up token answers.
- Create, read and update for Transaction Services (`apiaccounts`, `type=STS`) and
  Configuration and Content (`cncapiaccounts`); the latter has a role and a hierarchy
  choice.
- Disable, enable, delete; a create that Oracle refuses (a name that exists).
- Oracle's answer to create, and whether the client ID is there at once.

## Added later the same evening

**"Send details" is not a password reset.** Pressed on an account that already had a
password, `POST biapiaccounts/sendApiDetails/{userId}` (no body, 200, empty answer)
produced a mail titled "API Account Details": the account name, the enterprise short
name, the authentication server, the application server and the client ID, with a
link to Oracle's documentation. No link to set a password. So the mail with the
"set password" link was seen only on create. How a password is reset for an account
that has one is not yet seen; the login page's own "forgot password" is the candidate.

A freshly created account read back at once has its `clientId` and `clientName`, reads
`isOrgAccessAllowed: false` with `islocationLevel: true` and its `orgLevelId` (it was
created by level), and holds the ten permissions once each.

## Asking for a reset: the login page's "forgot password"

Works for an API account as for a person. On the login host, no login, no
Authorization header, no session cookie (the browser sent only the login page's own
state cookies):

```
POST /oidc-provider/v1/user/forgotPassword
Content-Type: application/json        X-Requested-With: XMLHttpRequest
{ "userName": <the account's name>, "orgName": <the enterprise short name> }
```

Answer seen: 200, `{"status":true}`. What it answers for a name that does not exist
was not tried.

The mail is titled "Reset your password", says the reset was requested "for your API
account" with date and time, and carries

```
https://{login host}/oidc-ui/?root=resetpwd&token={token}
```

(`root=resetpwd`, where the mail after create has `root=setpwd`.) The token has the
same form, and its first part, the UUID, was the same as in the "set password" link of
the same account. It is **not** the account's `opUserId`, which the validator returns
and which is another UUID.

## The first call of the link, sent from code with no cookies

`POST /oidc-provider/v1/user/usertokenvalidator/{token}` from Node, with only
`Content-Type` and `X-Requested-With`:

- A live token: **200**. Answer seen: `opUserId` (uuid), `organizationId` (number),
  `orgName`, `orgShortName: null`, `userName`, `emailAddress`, `language: null`,
  `landingPage`, `firstName: null`, `lastName: null`, `isDenyListPwdPolicyEnabled: true`.
  So the link alone gives the account's name and address, and the two IDs `resetPwd`
  needs. Cookies are not needed for this call.
- A made-up token of the right form: **500**,
  `{status:500, message:"Cannot process your request because we cannot retrieve the data requested", traceId, code:"RESOURCE_FETCH_FAILED"}`.

## Setting the password from a reset link

Watched once more, with the answers kept:

1. `POST user/usertokenvalidator/{token}`: 200, the answer described above.
2. `POST user/resetPwd` with the header **`reason: reset`** (it was `reason: set` for
   the link that came with create) and the same body as before:
   `{opUserId, organizationId, currentPwd: <the NEW password>, pwdResetToken}`.
   Answer seen: **200, `{"status":true}`**.
3. The page then went to the login page.

The browser was signed out this time: it sent no session cookie on either call, only
the login page's own state cookies. `opUserId` and `organizationId` in the body are
the two values the validator returned.

Still to see: the answer to a refused password (400, 98 bytes; it was not kept the
first time and no refusal was provoked the second time), where the password rules can
be read, what `forgotPassword` answers for a name that does not exist, and
`resetPwd` sent from code with no cookies at all.

## Correction: `resetPwd` needs a `tenantId` header

Found on the first run from code, which Oracle answered with 400
`{"status":400,"message":"Required values are not present","code":"BAD_REQUEST"}` for
any password. The earlier listing of the browser's headers in this record left one
out by mistake. The browser sent, on all three `resetPwd` requests:

```
tenantId: {uuid}        reason: set | reset        X-Requested-With: XMLHttpRequest
```

The `tenantId` is the first part of the link's token: the token decodes from base64 to
`{uuid}.{16 letters and digits}`, and that UUID is the tenant. (Above it is described
as "not the account's opUserId"; it is the tenant's ID.) The link survived the two
failed attempts.

Oracle's page code for the screen, `/oidc-ui/js/application/global/passset/passset.js`
on the login host, shows the rest:

- The password is sent as typed, in `currentPwd`.
- The page itself requires 12 to 128 characters before it sends.
- A refused password is answered 400 with `failedPasswordPolicyRules`, a list of
  entries with a `key`; the code names `numPasswordsInHistory` and
  `passwordContainsDenyList`.

## Configuration and Content accounts (`cncapiaccounts`), on the first company

Watched: the page opened for the type, the list, one account opened, its email changed
and saved, the account opened again. Answers seen for all of it.

| Request | Answer seen |
| --- | --- |
| `GET cncapiaccounts/getLocationsAndHierarchies` | bare array of hierarchy units, each with `name:{en-US, defaultLang}`, `hierType`, … (sent when the type is chosen) |
| `GET cncapiaccounts?type=CNC` | bare array (4): `userId, username, clientName, clientId, isUserDisabled, isClientDisabled, lastSignIn, type, activeTokens, creationStatus, authZRole, roles:[{3 keys}]` |
| `GET cncapiaccounts/{userId}` (**no `?type=`**) | `userId, username, email, clientName, clientId, isUserDisabled, isClientDisabled, type, activeTokens, orgShortName, creationStatus, authenticationServer, applicationServer, authZRole, redirectURLs:[], roles:[{objectNum:number, name:{}, hierUnitId:number}]` |
| `GET cncapiaccounts/getAllLocationsAndHierarchies` | `{items:[units …]}` (sent when an account is opened) |
| `GET cncapiaccounts/getCnCRoles` | bare array (11): `{objectNum:number, name:{en-US, defaultLang}}` |
| `GET cncapiaccounts` (no query) | the list again, after the save |

The page also read `biapiaccounts/clientScope?type=BI` when the account was opened; it
does that for every type.

**Update**: `POST cncapiaccounts/{userId}`, 200, answered with the account. The body
was the detail as read, with these differences:

| Field | In the detail | Sent |
| --- | --- | --- |
| `email` | the old address | the new one |
| `roles` | `[{objectNum, name:{}, hierUnitId}]` | `[{objectNum, hierUnitId}]`: `name` dropped |
| `simphonyRole` | absent | `1` |
| `clientScope` | absent | `"BOTH"` |
| `isOrgAccessAllowed` | absent | `true` |
| `locationIdList` | absent | `[]` |
| `isApiAccountDeleted` | absent | `false` |

No `hierType` and no `roleId` in the body. The answer had `roles` with `name:{}` again
and no `simphonyRole`. The account read again afterwards held the new email and the
same role and unit.

- **`simphonyRole: 1` is not understood.** The account's role had `objectNum` 1, so it
  may be the role's number or a constant. A save on an account whose role has another
  number, or a change of role, settles it.
- The role and the unit were not changed, so how a new role or unit is written is
  still only what the page code says. Create, disable, enable and delete were not done.

## The account page's own reset button: `clearPassword`

The account page has a reset button. Pressed on a BI account on the first company:

```
POST biapiaccounts/clearPassword/{userId}        (no body)
```

Answer seen: 200, empty, no content type. The page then read the list again. It is
sent with the portal's login, like "send details".

Not yet known: what the mail says and which link it carries (`root=setpwd` or
`root=resetpwd`), and, as the name suggests, whether the account's present password
stops working at once. That matters: `forgotPassword` leaves the old password in
place until the link is used; a cleared password would stop a running integration.

The same button on a Transaction Services account: `POST apiaccounts/clearPassword/{userId}`,
no body, 200, empty answer, then the list read again. So the request is the same in
both families watched; `cncapiaccounts` was not tried.

**What the reset does, from the page's own confirmation and the owner:** before it
sends `clearPassword`, the page warns that after a reset the account cannot sign in
until its password has been set through the link in the mail. So the present password
stops working at once. Per the owner, tokens the account already holds keep working;
only signing in with the password is affected. RaCli has not tested either statement.
