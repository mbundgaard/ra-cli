# Feedback

`ra feedback send` sends a remark from the user to the author of `ra`: a problem, a
wish, a question, praise. It goes to the author's Feedback service and is read by the
author, nobody else. This guide is written for an agent using the `ra` command. How it
works inside is in FEEDBACK-NOTES.md in the source repository.

**Nobody answers through `ra`.** The service only receives. A question that needs an
answer, or a problem the user needs solved, goes to support@muneris.dk or to an issue at
https://github.com/mbundgaard/ra-cli/issues.

`ra` sends nothing to its author on its own: no usage reports, no error reports, no
reminders. This command is the only thing that does, and only when it is run.

## When to offer it

Offer it, and let the user decide. Never send feedback on your own initiative.

- The user is stuck on something that looks like the tool's fault: a refusal that makes
  no sense, an answer the guide does not explain, a command that does not do what its
  guide says.
- The user wishes for something `ra` cannot do.
- The user says what they think of `ra`, good or bad.

Do not offer it for a problem with Oracle or with the customer's data, for a wrong
password, or for anything the guides already answer.

## Before sending

1. Write the text with the user, in general terms. Say what was run and what happened:
   the noun and verb, the options that matter, the exit code and the error's code or
   message, the `ra` version. Not the data.
2. **Leave out everything that belongs to the customer or the user:** customer and
   company names, locations, people, account names, figures, addresses, IDs of any kind,
   links, passwords, tokens, password links from mails, payloads and answers from Oracle.
   Write "a location" rather than its name, "a check ID" rather than the ID.
3. Show the user the exact text, and send it only when they agree. `--dry-run` prints
   the exact body that would be sent.

A good text reads like this:

> checks find: with --date spanning the end of a month, exit 11 and
> RESOURCE_FETCH_FAILED, while each month on its own works. ra 0.1.0.

## Sending

```sh
ra feedback send --message "<text>" --category bug --dry-run   # shows the body, sends nothing
ra feedback send --message "<text>" --category bug             # sends it
ra feedback send --message-file remark.txt --category idea     # the text from a file
```

| Option | What it does |
| --- | --- |
| `--message <text>` | The text. Quote it whole. |
| `--message-file <file>` | Read the text from a UTF-8 file, or from standard input with `-`. Easier than quoting for longer or multi-line text. |
| `--category <c>` | `bug`, `idea`, `question`, `praise` or `other` (the default). `test` is for testing the command; the author ignores it. |
| `--submission-id <id>` | The ID of an earlier attempt that failed, to send the same remark again. See below. |
| `--dry-run` | Print the exact body and send nothing. |
| `--timeout <s>` | Seconds to wait, 30 by default. The service sleeps when idle and can take several seconds to answer the first time. |

The text may be at most about 30,000 characters. The command refuses a text that looks
like it holds a token, a password, a private key or a link with a token in it, and says
what it found without repeating it. That catches only the obvious: what is in the text
is your responsibility and the user's.

## What is sent

One JSON body, and nothing else:

| Field | Value |
| --- | --- |
| `schemaVersion` | `1` |
| `product` | `ra-cli` |
| `productVersion` | The installed version of `ra` |
| `category` | As given |
| `message` | The text, unchanged |
| `submittedAtUtc` | When it was sent, in UTC |
| `submissionId` | A new random ID, or the one given with `--submission-id` |
| `os` | `windows`, `macos`, `linux` or `other` |
| `nodeMajor` | The Node version's first number, such as `22` |

Nothing about the company, the environment, the login, Oracle, the computer, its folders
or the user is sent. The command does not read the saved login and works without one.
The HTTP request carries only the headers HTTP needs, a content type and a fixed
`User-Agent` naming `ra`. The service also records when it received the remark and an
address that belongs to its own hosting, not the user's.

## The answer

A remark is stored when the service answers HTTP 204. The output then repeats what was
sent:

```json
{ "stored": true, "status": 204, "url": "https://feedback.muneris.cloud/",
  "body": { "schemaVersion": 1, "product": "ra-cli", "productVersion": "0.1.0", "category": "bug", "message": "...",
            "submittedAtUtc": "2026-01-31T12:00:00Z", "submissionId": "3f6c1e0a-9a0b-4f0e-8f43-2f6d6c0f6a11", "os": "linux", "nodeMajor": 22 } }
```

Anything else means the remark was **not stored**, and the text is never lost: the
error repeats it under `details`, with the submission ID and the file it came from.

| Exit | What happened | What to do |
| --- | --- | --- |
| 11, HTTP 503 | The service's storage is unavailable for the moment. | Try again later, with the same text and `--submission-id <the ID>`. |
| 10 | No answer in time, or no connection. The remark may or may not have been stored. | Check the connection; try again with `--submission-id <the ID>`. |
| 11, HTTP 413 | Too large for the service. | Shorten the text. |
| 11, HTTP 400 | The service refused the request as malformed. | Do not send it again unchanged; tell the author through support. |
| 11, HTTP 404 or a redirect | The address does not take feedback. | Check `RA_FEEDBACK_URL` (below). |
| 6 | The command line or the text was refused before anything was sent. | The message says why. |

`ra` never sends twice by itself. When you send again after a failure, give the
`submissionId` the error printed: if the first attempt was stored after all, the author
can then see that the two are the same remark.

## The address

The service is at `https://feedback.muneris.cloud`. The environment variable
`RA_FEEDBACK_URL` replaces it, for example for a test of the command. It must be an
`https` address with no path. Redirects are not followed.

## What is not possible

- **Reading feedback back**, or an answer to it. The service only receives.
- **Attachments**: text only, no files or screenshots.
- **Sending anything automatically.** There is no option that makes `ra` report on its
  own.
