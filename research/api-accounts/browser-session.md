# API accounts and password link: what a browser session showed, 2026-12-05

> Written by the coordinator on 5 December 2026 and brought in from the workspace's `briefs/` folder. It records what Oracle's page sent in a browser, not what RaCli has sent; see the [research index](../README.md). It was already sanitised: no names, addresses, IDs, tokens or passwords.
>
> It is the evidence behind the writes of `api-accounts` (`send-details`, `update`, `create`, for Business Intelligence accounts). `docs/API-ACCOUNTS-NOTES.md`, "What the writes will need", says what of it is built, what is still only read from the page code, and what is unknown. The part on setting a password from the emailed link belongs to a later noun, `password`.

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
