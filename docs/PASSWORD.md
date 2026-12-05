# Setting a password from Oracle's link

Oracle mails a link when an account must get a password: after an API account is created
("Set your API account password") and after a reset was asked for ("Reset your
password"). The link opens a page on Oracle's login service where the new password is
typed. `ra password set` does what that page does, without a browser.

This guide is written for an agent using the `ra` command. How it works inside, and what
has and has not been seen to work, is in PASSWORD-NOTES.md in the source repository.

It works for any account the link belongs to, a person's or an API account's, and it is
the one `ra` command that **needs no saved login**: the link is the authority. No saved
company is used or changed.

The noun is in progress. It was verified live on 2026-12-05 with one reset link for one
API account in one environment: the check, a refused password, the set, and the link
refused once used. A "set" link (after an account is created) has not been run through
the command yet, nor the hidden prompt on a real terminal.

## The link

It looks like one of these two, on the login service of the user's environment:

```
https://<login host>/oidc-ui/?root=setpwd&token=<token>      after an account is created
https://<login host>/oidc-ui/?root=resetpwd&token=<token>    after a reset was asked for
```

The link is a key to the account until it is used: treat it like a password. Do not
write it into a file, a note, a commit or a reply. Once the password is set, it is used
up.

`ra password` does not ask Oracle for a link. A new account's link comes by mail when
the account is created (`ra api-accounts bi create`). For a reset of an API account,
`ra api-accounts <type> reset-password` has Oracle mail a link to the account's own address
(see `ra docs api-accounts`); a person asks for one on Oracle's sign-in page ("Forgot
password"). The link goes to the account's mailbox, never to `ra`: the user hands it over.

## The commands

```sh
ra password set --link "<link>" --check                   # 1. whose link is it; sets nothing
ra password set --link "<link>"                           # 2. the user types the new password
ra password set --link "<link>" --password-file <file>    #    or it is read from a file
```

Always put the link in quotes. A shell cuts an unquoted link off at the `&`, and the
command then says the link has no token.

What the command does, in order:

1. Reads the link. Anything but the two forms above is refused, with the reason.
2. Checks the host. The new password is sent to the host in the link, so a forged link
   would hand the password to a stranger. The host must be a login service `ra` knows:
   a built-in environment (`ra auth env`) or the login service of a saved company
   (`ra company list`). Any other host is refused, named, and nothing is sent to it.
3. Asks Oracle whose link it is, and shows the account name, its email address and the
   organisation. This sets nothing and does not use up the link. `--check` stops here.
4. Takes the new password (below).
5. Sets it, with one request that is never repeated.

`--dry-run` shows the two requests with the token replaced by `<token>`, reads no
password and sends nothing.

## Handing over the new password

The new password must never enter the conversation, and it is never a command-line
argument: there is no `--password` option. It must have 12 to 128 characters, as on
Oracle's own page; anything else is refused before it is sent. Oracle's other rules
(for example no recent password, no common password) are checked by Oracle. Three ways:

- **The user types it.** The user runs the command in their own terminal, without
  `--password-file`. The command shows whose account it is, then asks for the password
  twice at a hidden prompt. This is the way for a person's account. You cannot run the
  prompt for the user: give them the command line and ask them to tell you when it is
  done.
- **`--password-file <file>`.** The file holds the password alone on one line, as UTF-8
  text. One line end after it is allowed. A file that begins or ends with a space, has
  several lines, or is in another encoding is refused before anything is sent (Windows
  PowerShell's `>` writes UTF-16: use `Set-Content -Encoding utf8` or let the user type
  it). The file is not deleted by `ra`; delete it when done, or keep it where the user
  keeps such secrets.
- **`--password-stdin`.** The password is read from a pipe, with the same rules as a file.

Oracle's policy wants upper case, lower case, a digit and a symbol, and no dictionary
words. A random 20-character password of those four kinds was accepted.

For an API account, whose password no person types, the user may let you make a
password without seeing it: generate it straight into a file in the user's chosen
place, never print it, and pass the file with `--password-file`. Tell the user where
the file is.

## Reading the result

Success (exit code 0):

```json
{ "ok": true, "command": "password set",
  "data": { "passwordSet": true, "link": "set", "loginHost": "<login host>", "loginHostKnownFrom": "built-in environment mte2",
            "account": { "userName": "<account>", "emailAddress": "<address>", "orgName": "<organisation>", "isDenyListPwdPolicyEnabled": true },
            "oracle": { "status": true }, "note": "The password is set and the link is used up. ..." } }
```

`link` is `set` or `reset`. `account` holds what Oracle says about the link, under
Oracle's names; a field Oracle leaves empty is absent. `isDenyListPwdPolicyEnabled` is
passed on as Oracle sends it; what it changes has not been established, but its name
suggests that Oracle refuses passwords from a list of common ones.

## After the password is set

Oracle mails a confirmation to the account's own email address by itself, titled "Your
password was reset" (seen for an API account, after a reset link). It says that the
account's password was reset, with the date and time, repeats the account's connection
details (account name, enterprise short name, authentication server, application server,
client ID), and tells the reader to reset the password and notify the administrator if
they did not make the change. It holds no link and no password.

So whoever reads that mailbox learns of every set, also one made with `ra`. Tell the
user to expect it, so it is not taken for a warning. Nothing needs to be done with it.

## When it is refused

Errors are on stderr as `{"ok":false,"error":{"code":...,"message":...,"hint":...}}`.
Where Oracle answered, its answer is printed on stdout first, unchanged, unless it holds
the token or the password; then it is withheld and the hint says so.

| Exit | Message begins | Meaning and what to do |
| --- | --- | --- |
| 6 | `This is not a link ra can use` | The text is not one of the two forms, or its token is not of the form Oracle's tokens have. Check that the whole link was copied, in quotes. Nothing was sent. |
| 6 | `... has N characters; Oracle requires 12 to 128` | Choose another password. Nothing was set; the link can still be used. |
| 6 | `The link points to <host>, which is not a login service ra knows` | See "A host ra does not know" below. Nothing was sent. |
| 6 | `There is no terminal to type the new password at` | Use `--password-file` or `--password-stdin`, or let the user run it. Nothing was sent. |
| 6 | `The password file ...`, `Standard input ...` | The password could not be taken as it is; the message says why. Nothing was sent. |
| 6 | `The two entries differ` | Nothing was set; run it again. |
| 11 | `This link is not valid or has been used` | Oracle does not know the link (HTTP 500 `RESOURCE_FETCH_FAILED`, or HTTP 401 `AUTHORIZATION_INVALID` "Token is invalid", depending on the environment): it was mistyped, already used, or replaced by a newer one. Ask for a new link. |
| 11 | `Oracle refused the new password: it breaks the rules <key> (<Oracle's sentence>); ...` | Oracle's password policy refused it. Each rule is named by Oracle's key with Oracle's own sentence, for example `minUpperCase (Must have at least 1 uppercase character.)`. Keys seen: `passwordContainsDenyList` (no dictionary words), `minCharacters` (at least one symbol, despite the name), `minNumerals`, `minUpperCase`; and in Oracle's page code `numPasswordsInHistory` (used recently). The password was not set and the link can still be used: run the command again with a password that meets the rules. |
| 11 | `Oracle did not accept the request to set the password (HTTP 400 ...)` | Not a refusal of the password: Oracle's own words follow. Run with `--check` to see whether the link still works, and report the message. |
| 11 | `Oracle did not accept the link`, `Oracle did not set the password` | An answer not seen before. Run with `--check` to see whether the link still works. |
| 11 | `Oracle answered HTTP 200 without confirming` | Ask the user to try to sign in with the new password. |
| 10 | `Oracle's login service did not answer when asked about the link` | Network failure before anything was set. Run it again. |
| 10 | `Whether the password was set is not known` | The password was sent and no answer came. **Do not run the command again first**: ask the user to try to sign in with the new password. Only if that fails, ask for a new link. |

Nothing is ever retried.

## A host ra does not know

If the user's environment is a built-in one or a saved company, its login host is
known, and a link to any other host is suspect. Do not go on with it.

If the user's environment is neither, ask the user for the address of the page where
they sign in to Oracle, from their own bookmark or records and **not from the link**.
If its host is the host the command named, run the command again with
`--auth-url https://<that host>`. The link must then point to exactly that host.

## What is not possible

- Asking Oracle for a link with `ra password`. See "The link" above.
- Changing a password with the old one, or setting a password without a link.
- Reading Oracle's password rules beforehand. Oracle says which rule a password breaks
  when it refuses one.
- Using a link twice. Once the password is set, the link is used up: Oracle then
  answers it as not valid (seen: HTTP 401 `AUTHORIZATION_INVALID`). A refused password
  or a refused request does not use it up (seen: a link survived three failed attempts).
