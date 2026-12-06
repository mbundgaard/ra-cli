# Feedback: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is
[FEEDBACK.md](FEEDBACK.md).

## The contract

The owner's shared Feedback service, described for callers in its own guide ("Using the
Feedback service", in the service's repository, read on 2026-12-06). What RaCli relies on:

- `POST /` on `https://feedback.muneris.cloud`, any nonempty UTF-8 body, stored exactly
  as sent. Only the root path takes feedback. A `GET`, `HEAD` or `PUT` to `/` also
  answers 204 but stores nothing, so only a POST that answers 204 is a success.
- 400 malformed, 413 too large, 503 storage unavailable (try later), 404 wrong path.
- Limits on the body: 98,304 UTF-8 bytes and 32,768 UTF-16 code units. Since no
  character takes more than three UTF-8 bytes per code unit, the second limit is always
  reached first; both are checked anyway.
- No deduplication: every accepted POST is a row. The client makes a `submissionId` and
  reuses it on a retry.
- The service also stores the headers (credential-like ones redacted), the content type,
  its receipt time and a source address that belongs to its hosting.
- It sleeps when idle; a timeout of about 30 seconds is advised.
- No test environment: a test is a real row, marked with `category` `test` and a message
  saying it is safe to ignore.

## Decisions

From the coordinator's brief of 2026-12-06, and how they were built:

- **Only when asked.** `ra feedback send` is the only code that contacts the service.
  Nothing else in `ra` calls it, and there is no option that makes `ra` report by itself.
- **What is sent** is the service's body convention (`schemaVersion` 1, `product`
  `ra-cli`, `productVersion`, `category`, `message`, `submittedAtUtc` to the second,
  `submissionId`) plus `os` (the family: `windows`, `macos`, `linux`, `other`) and
  `nodeMajor` (a number). The module does not import the state store, so it cannot read
  the saved login; the tests run it on an empty state folder and check that nothing is
  read or written there.
- **The text** comes from `--message` or `--message-file` (UTF-8, a BOM dropped, `-` for
  standard input). Exactly one of them. Empty text and text that is not valid Unicode are
  refused.
- **Categories**: `bug`, `idea`, `question`, `praise`, `other` (the default, since the
  convention always carries a category) and `test`, which the guide reserves for testing
  the command.
- **Secrets**: a short list refuses the obvious (a private key, a JWT, a bearer token, a
  link with `token=`, `code=`, `key=`, `sig=`, `secret=` or `password=` in it, and
  `password=`, `secret=`, `api_key=`, `token=` and the like as `name=value` or as a JSON
  field). The error names the kind of thing found and never repeats it. Words such as
  "token" or "password" in ordinary sentences pass.
- **The address** is `RA_FEEDBACK_URL`, else `https://feedback.muneris.cloud`. It goes
  through `validateUrl` in `transport.ts`, as every address in `ra` does: https only, or
  http on loopback (for the tests); no user, no fragment. A path or a query is refused,
  and the request goes to the origin's root. `transport.ts` follows no redirects; a 3xx
  is reported as not stored.
- **One request, no retries.** Only 204 is a success. Every other answer ends with exit
  11, a timeout or a network error with exit 10. The error names what the service's
  guide says the status means and what to do, and carries the text, its file and the
  submission ID under `details`, so nothing the user wrote is lost. A second attempt
  passes `--submission-id`; the error says so where trying again can help (503, a
  timeout, an unknown 5xx) and says it will not help for 400, 404, 413 and redirects.
- **The user sees what is sent.** `--dry-run` prints the whole body (the exact compact
  JSON that would be sent is `JSON.stringify` of it) and its size; a real send prints the
  same body with the status. The test compares the printed body with the bytes the mock
  service received.
- **Headers**: only `Content-Type: application/json; charset=utf-8`, the fixed
  `User-Agent` of `transport.ts` and those HTTP adds (host, length, connection,
  `Accept-Encoding: identity`). No cookie, no authorization.

## What was verified live

On 2026-12-06, one POST to `https://feedback.muneris.cloud/` through the finished
command, from Windows with Node 22, with `RA_FEEDBACK_URL` unset:

```sh
node bin/ra.js feedback send --message "Integration test of ra feedback send (RaCli 0.1.0); safe to ignore." --category test
```

The service answered HTTP 204 within about two seconds, and the command printed
`stored: true` with the body it sent (`submissionId`
`8a922969-370e-4ae4-8cc5-4867a75734c3`, `submittedAtUtc` `2026-12-06T19:47:50Z`). The
second POST the brief allowed was not needed and not sent. Nothing went to Oracle.

## Not verified

- Every answer but 204: 400, 404, 413, 503, a redirect and a timeout were seen only
  from the mock service in the tests.
- That the stored row holds the body as sent: the service cannot be read back.
- macOS and Linux (`os` is computed from `process.platform`; the tests cover the
  mapping).
- The first answer of a service that has been asleep for long: the live send took about
  two seconds.
