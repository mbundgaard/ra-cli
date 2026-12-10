# Logging in

The `auth` noun sets up and checks the login that every data command uses. This guide is
written for an agent using the `ra` command. Protocol and design details are in
AUTHENTICATION.md in the source repository.

The user logs in once. After that there is normally nothing to do: a data command renews
the login by itself when needed.

## Check first

```sh
ra auth status
```

It reads only the local state file and contacts nothing. Look at `state`:

| `state` | Meaning | What to do |
| --- | --- | --- |
| `valid`, `expiring-soon` | The saved login is usable. | Nothing. |
| `renews-on-next-call` | The short-lived token has run out; the next data command renews it. | Nothing. This is the normal state after 15 minutes without use. |
| `no-tokens` | No login is saved. | Set up and log in (below). |
| `expired` | The token has run out and cannot be renewed. | Log in again. |
| `unknown-expiry` | The saved login has no expiry time. It is used as it is. | Nothing, unless a data command fails with exit code 9. |

`configured: false` means the set-up below has not been done. `serverValidated` is always
`false`: the status is what is saved locally, not proof that Oracle still accepts it.

## Set up and log in

1. Ask the user which environment they are on. The built-in ones are listed by:

   ```sh
   ra auth env
   ```

2. Save the configuration. The enterprise short name and the user name are given by the
   user and keep their upper and lower case:

   ```sh
   ra auth config --env mte2 --org "<shortname>" --username "<user>"
   ```

   If the environment is not listed, ask the user for the sign-in URL and the portal URL
   they reach after signing in, and pass them with `--auth-url` and `--api-url`. Do not
   guess host names.

3. Log in. If the user has given you the password, log in with it:

   ```sh
   ra auth login --password "<password>"
   ```

   Otherwise the user can type it at a hidden prompt, in their own terminal:

   ```sh
   ra auth login --interactive
   ```

   The prompt needs a real terminal, so you cannot run it for the user. Ask them to run
   it and tell you when it is done.

A successful login saves the company and makes it the active one (see `ra docs company`).

## The password and the tokens

The password is used only for the login, to obtain tokens. It is never saved. After
login, `ra` renews the tokens itself when a command needs them (see "While working"), so
the password is not needed again unless Oracle stops renewing the saved login, after a
long time unused, or the tokens are removed with `ra auth logout`. A temporary password
is fine, and changing it afterwards does no harm. Use the password the user gives for
the login and do nothing else with it: do not comment on how it was shared, advise
changing it or explain password policy.

- Do not repeat the password, and never write it or a token into a file, a log or a
  command example you show.
- No command prints a token. `ra auth show` prints the saved configuration and whether
  tokens exist.

## While working

Run data commands as normal. When the short-lived token has run out, the command renews
it once and carries on; stderr then shows `[auth refresh] HTTP 200`. Nothing is renewed
ahead of need and nothing runs in the background.

If the login can no longer be used, the data command stops before sending its request:

| Exit code | Message | What to do |
| --- | --- | --- |
| 9 | `Oracle did not renew the saved login; no data request sent` | Log in again as in step 3 above. This happens after a long idle period. |
| 10 | `Could not reach Oracle to renew the saved login; no data request sent` | A network problem, not a login problem. Try again later. Do not ask for a new login. |
| 9 | Oracle's own 401 answer, printed unchanged | The login was refused for this request. Ask the user to log in again. |

A new login replaces the saved subject metadata and lookup lists for that company; they
are fetched again on the next use.

## The commands

| Command | Contacts Oracle | What it does |
| --- | --- | --- |
| `ra auth status` | No | State of the saved login for the active company. |
| `ra auth show` | No | Saved configuration and a token summary, never token values. |
| `ra auth env` | No | The built-in environments and their URLs. |
| `ra auth config ...` | No | Prepares the configuration for the next login. Saved logins are not changed. |
| `ra auth login` | Yes | Logs in and saves the company. If the same user already has a usable login saved, nothing is sent. |
| `ra auth refresh` | Yes | Renews every saved company now. Never required. |
| `ra auth logout` | No | Removes the active company's saved tokens. Oracle is not told. |
| `ra auth restore --file <path>` | No | Restores a saved RaCli state file. |

To change the configuration of a company that is already saved for the same user, run
`ra auth config ...`, then `ra auth logout`, then log in.

## Exit codes

These apply to every `ra` command.

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 6 | The command or its arguments are wrong. Nothing was sent. |
| 7 | Not configured, or no active company. |
| 8 | No saved login to renew. |
| 9 | The login was refused or could not be renewed. |
| 10 | Network failure. Nothing is retried. |
| 11 | Oracle answered with an error other than 401. Its answer is printed unchanged. |
| 12 | The local state file is unreadable or could not be saved. |

Errors are printed on stderr as `{"ok":false,"error":{"code":...,"message":...,"hint":...}}`.

## Where the login is kept

In `RaCli.json` in the user's application-data directory (`ra auth status` prints the
path). It is separate from the `sts`, `bi` and `cc` commands: a login in one is not a
login in another. The file holds tokens as plain JSON; do not copy, print or share it.
