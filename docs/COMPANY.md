# Saved companies

A **company** is one saved login: an enterprise, in one environment, for one user. The
`company` noun lists the saved companies and chooses which one the data commands use.
This guide is written for an agent using the `ra` command.

Every data command runs against the **active company**. There is no option to name
another company on a single command; select it first.

## The key

A company is identified by its exact key:

```
<enterprise short name>@<sign-in host name>
```

for example `ACME@idm.example.com`. Take the key from `ra company list` and use it as it
is. There is no shorthand, and the short name keeps its upper and lower case.

## The commands

```sh
ra company list             # every saved company, which one is active, token status
ra company status           # the active company only
ra company select "<key>"   # make another saved company the active one
ra company delete "<key>"   # remove a saved company and its tokens
```

None of them contacts Oracle. The token status shown is what is saved locally. It is not
proof that Oracle still accepts the login.

## Typical tasks

**Which company am I working on?** Run `ra company status`. The curated subject commands
(`ra subjects list`, `find`, `show`) also print it as `company` in their output.

**Work on another company that is already saved.** Run `ra company list`, then
`ra company select "<key>"` with the exact key. Nothing is sent to Oracle and no login is
needed. Check with the user before switching if they did not name the company: the next
query returns that company's data.

**Add a company.** A company is added by logging in to it: `ra auth config ...` and then
`ra auth login` (see `ra docs auth`). A successful login saves the company and makes it
the active one. The companies already saved are kept.

**Remove a company.** `ra company delete "<key>"` removes the saved login and what was
saved for it. Confirm with the user first; the command does not ask. Oracle is not told,
so nothing is revoked there. If the deleted company was the active one, no company is
active afterwards and none is chosen for you: select another or log in.

## What belongs to a company

- Its login (tokens), configuration and user name.
- The saved subject metadata and the saved locations and revenue centres lists
  (see `ra docs subjects`). They are kept per company, so switching company never mixes
  one company's subjects or IDs with another's.

Location IDs and other lookup IDs belong to one company. After switching, look them up
again; do not reuse IDs from another company.

## When something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| `No active RA company; log in or use ra company select <exact-key>` (exit 7) | Nothing is selected, for example after a delete. | Select a saved company, or log in. |
| `Unknown exact company key; run ra company list` (exit 6) | The key is not exactly as saved. | Copy the key from `ra company list`. |
| The list is empty | No login has been saved. | See `ra docs auth`. |

The saved companies are separate from those of the `sts`, `bi` and `cc` commands.
