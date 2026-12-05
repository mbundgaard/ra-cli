# Password: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is
[PASSWORD.md](PASSWORD.md). The first record is a browser session of 2026-12-05 in the
coordinator's workspace (its raw captures are not in this repository); where it differs
from this file, this file is right.

## Decisions

From the coordinator's brief of 2026-12-05:

- One noun, one verb: `ra password set`. Asking for a link (`forgotPassword`) is not
  built here; a reset is asked for where the account is managed.
- No saved login is read or changed. The only saved data read is the login address of
  each saved company, for the host check. An unreadable state file does not stop the
  command; it only means that saved companies cannot vouch for a host.
- The host in the link must be a login service ra knows: a built-in environment's or a
  saved company's, compared as origin (scheme, host and port). `--auth-url` is the
  deliberate way past this, as `--auth-url` is in `auth config`: the user states the
  login service and the link must point to exactly that one. It is never a default.
- The password is never an argument. Hidden prompt typed twice at a terminal,
  `--password-file`, `--password-stdin`. A file or pipe is one line of UTF-8; a final
  line end is dropped; leading or trailing spaces, several lines, control characters,
  UTF-16 and invalid UTF-8 are refused, since a wrongly set password locks the account
  until the next link.
- `--check` (added here): asks Oracle whose link it is and stops. Lets an agent see the
  account before a password goes out, and the first real run start without risk.
- No retry. An unknown outcome of the set is reported as unknown, with the advice to try
  to sign in before asking for another link.
- The length rule of Oracle's page (passset.js) is checked before sending: 12 to 128
  characters, counted as the page counts (JavaScript string length). Chosen as in
  `reports`, which follows the page's own rules where Oracle's answer to something the
  page never sends is unknown or misleading: the page never sends a shorter or longer
  password, so Oracle's answer to one has never been seen. The page's other rules are
  Oracle's and are left to Oracle's answer.

## The secrets

The link, its token and the password are never printed, logged or saved:

- No error message holds any part of a link, not even of a malformed one; only the host
  is named, and only once the link has parsed.
- A transport error is replaced by a fixed message (its text could hold the address).
- Any other unexpected error is replaced by a fixed message in the action.
- Oracle's answer to a refusal is printed unchanged only after checking that it holds
  neither the token nor the password, as given, percent-encoded or inside JSON strings;
  otherwise it is withheld and the hint says so.
- `--dry-run` shows the addresses with `<token>` and the body with placeholders.
- Diagnostics on stderr are `[ra password set link] HTTP n` and `[ra password set set]
  HTTP n`, without addresses.
- Tests check every output of every path for the synthetic token and password.

## The requests

Both on the link's origin, under `/oidc-provider/v1/user/`, with only
`Content-Type: application/json` and `X-Requested-With: XMLHttpRequest` (plus the
transport's `User-Agent` and `Accept-Encoding: identity`). No cookie, no Authorization.

| Request | Sent by RaCli | Seen where |
| --- | --- | --- |
| `POST usertokenvalidator/{token}`, no body | step 3, and `--check` | Browser record (a live token: 200 with `opUserId`, `organizationId`, `orgName`, `orgShortName`, `userName`, `emailAddress`, `language`, `landingPage`, `firstName`, `lastName`, `isDenyListPwdPolicyEnabled`), also sent from Node with no cookies. Made-up tokens through RaCli, see below. |
| `POST resetPwd`, headers `tenantId: {uuid from the token}` and `reason: set` or `reason: reset`, body `{opUserId, organizationId, currentPwd, pwdResetToken}` | step 5 | Oracle's page code (`/oidc-ui/js/application/global/passset/passset.js` on the login host) sets both headers in `beforeSend`; the browser's three resetPwd requests carried `tenantid`. Browser record: `reason: set` 400 (98 bytes, answer not kept) and 200 (16 bytes); `reason: reset` 200 `{"status":true}`. **Through RaCli, 2026-12-05, `reason: reset` with `tenantId`: 400 with the broken rules, then 200 `{"status":true}`** (see below). Without `tenantId`: 400 `BAD_REQUEST`. `reason: set` not yet through RaCli. |

`tenantId` is the token decoded from base64, up to the first dot: Oracle's tokens are
base64 of `{uuid}.{16 letters and digits}`. The browser record first missed the header
(its listing filtered it out) and called that uuid only "not the opUserId"; it is the
tenant. A token that does not decode to that form is refused before anything is sent,
even for `--check`. The decoded token is never shown; `--dry-run` shows
`tenantId: <from the token>`. The password is sent as typed, not encoded.

`opUserId` and `organizationId` are sent back exactly as the validator gave them. An
`organizationId` that is not a safe integer is refused rather than sent changed. The
body's field order is the page's. The token goes into the validator's path; only tokens
of letters, digits, `-` and `_` (20 to 200) are accepted, so nothing in it can change
the path. Oracle's tokens seen were 71 characters of unpadded base64 of ASCII text,
which never contains `+` or `/`.

How the answers are read:

| Answer | Result |
| --- | --- |
| validator 200 with the fields above | the account is shown, the set goes on |
| validator 500 `RESOURCE_FETCH_FAILED` or 401 `AUTHORIZATION_INVALID` | "This link is not valid or has been used", exit 11 |
| validator, anything else | "Oracle did not accept the link", exit by status (9 for 401, else 11) |
| resetPwd 200 `{"status":true}` | `passwordSet: true` |
| resetPwd 200 anything else | "answered HTTP 200 without confirming", exit 11 |
| resetPwd 400 with `failedPasswordPolicyRules: [{key, value}, ...]` | "Oracle refused the new password: it breaks the rule(s) <key> (<value>); ...", answer printed, exit 11. Seen live; `value` is Oracle's sentence for the rule. A sentence is left out when it is not short plain text or the answer holds a secret |
| resetPwd 400, anything else | "Oracle did not accept the request to set the password (HTTP 400, code: message)", not called a refused password, answer printed, exit 11 |
| resetPwd, other status | "Oracle did not set the password", exit by status |
| no answer to resetPwd | "Whether the password was set is not known", exit 10 |

## Sent live by RaCli

2026-12-05, `ra password set --check` with made-up tokens, from Node, no cookies. Four
requests to `usertokenvalidator`, nothing else:

| Login host | Token | Answer |
| --- | --- | --- |
| MTE2 | 71 characters, the form of a real one, random | 401 `{"status":401,"message":"Token is invalid","code":"AUTHORIZATION_INVALID"}` |
| MTE2 | 40 random letters and digits | the same 401 |
| MTE2 | 71 characters, random, again | the same 401 |
| MTE5 | 71 characters, random | 500 `{status:500, message:"Cannot process your request because we cannot retrieve the data requested", traceId, code:"RESOURCE_FETCH_FAILED"}` |

So the refusal of an unknown token differs between environments. The browser record's
500 for a made-up token was not on MTE2. No output held the token.

For the first real run, the owner allowed one `POST forgotPassword` for one API account
that is theirs, on MTE2, sent from a scratch script and not from RaCli (2026-12-05,
no cookies, the two headers above). Answer: 200, `application/json;charset=utf-8`,
16 bytes, `{"status": true}`, as in the browser record.

### The real run, 2026-12-05

Verified live through the command, by the coordinator, on one API account that is the
owner's, in one environment (MTE2), with that one reset link. Passwords from
`--password-file`. In order:

| Step | Answer | Command's result |
| --- | --- | --- |
| `--check` | validator 200, the account | exit 0, account shown |
| set, without `tenantId` (before 11aaa8a), 3-character password | 400 `{"status":400,"message":"Required values are not present","code":"BAD_REQUEST"}` | exit 11 |
| the same, valid 20-character password | the same 400 | exit 11 |
| set with `tenantId` (11aaa8a), 16 lower-case letters, a dictionary word | 400 `{"failedPasswordPolicyRules":[{"key":"passwordContainsDenyList","value":"Must not contain dictionary words."},{"key":"minCharacters","value":"Must have at least 1 symbolic character."},{"key":"minNumerals","value":"Must have at least 1 numeric character."},{"key":"minUpperCase","value":"Must have at least 1 uppercase character."}]}` | exit 11, the four keys named |
| set with `tenantId`, random 20 characters of upper case, lower case, digits and symbols | 200 `{"status":true}` | exit 0, `passwordSet: true` |
| `--check` with the used link | 401 `{"status":401,"message":"Token is invalid","code":"AUTHORIZATION_INVALID"}` | exit 11, "not valid or has been used" |

What this establishes:

- `resetPwd` works from Node with no cookies at all, once `tenantId` is sent.
- A missing `tenantId` gives 400 `BAD_REQUEST` "Required values are not present", which
  is not a refused password.
- A refused password is a 400 whose body is only `failedPasswordPolicyRules`; each entry
  has `key` and Oracle's sentence in `value`. The key `minCharacters` stands for symbols.
- The link survived three failed attempts (two `BAD_REQUEST`, one refused password) and
  several validator calls, and was used up by the successful set.
- A used link is answered by the validator as a made-up token is on MTE2: 401
  `AUTHORIZATION_INVALID`.
- No output held the token or a password.
- After the successful set, Oracle mailed the account's address by itself, without any
  further request: "Your password was reset". It says the API account's password was
  reset, with date and time, repeats the connection details (account name, enterprise
  short name, authentication server, application server, client ID), and says to reset
  the password and notify the administrator if the reader did not make the change. No
  link, no password. Seen once, after a reset link, for an API account; whether a set
  link or a person's account gets the same mail is not known.

Since then the refusal message shows Oracle's sentence beside each key.

## Not verified

- A "set" link (`reason: set`, after an account is created) through the command, and
  whether Oracle mails a confirmation after it.
- The hidden prompts on a real terminal: tested with a simulated terminal only. The
  prompt code is the one `auth login --interactive` uses.
- `--password-stdin` live; it is tested offline only.
- Other environments than MTE2, and a person's account rather than an API account.
- How long a link lives, and what an expired link answers.
- The answer to a password shorter than 12 or longer than 128 characters: the command
  refuses those before sending, as the page does.
