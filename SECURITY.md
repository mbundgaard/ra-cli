# Security policy

## Reporting a vulnerability

Please report security issues privately to **support@muneris.dk**, with the subject
`ra security report`. Do not open a public issue containing exploit details, credentials
or customer data.

Include the affected version (`ra --version`), the platform and Node version, a minimal
reproduction with invented data, and the potential impact. Never send a live password, a
token, a password link from Oracle's mail or a saved `RaCli.json`. We will coordinate
investigation and disclosure; no fixed response time is guaranteed.

## Supported versions

Security fixes target the latest release. There is no commitment to backport fixes to
older versions.

## Security boundaries

- **Passwords** are used only for the login they were typed for and are never saved,
  printed or logged. `ra auth login --interactive` reads the password at a hidden prompt.
  `ra auth login --password` exists, but a password argument can be seen in shell history
  and process listings. `ra password set` never takes a password as an argument: only a
  hidden prompt, `--password-file` or `--password-stdin`.
- **Saved logins** are plain JSON in `RaCli.json` in the user's own application data
  folder (`ra auth status` prints the path); on Unix the file is created readable by its
  owner only. It holds the ID and refresh tokens of every saved company. Protect the
  folder, its backups and the disk; never share the file. A complete recovery copy
  written after a failed save holds the same secrets. Logging out or deleting a company
  removes the tokens locally only; Oracle is not told.
- **Where credentials go.** The password and the tokens are sent only to the sign-in
  service of the company's configuration: a built-in environment (`ra auth env`) or an
  address the user gave with `--auth-url`. Do not configure an address you have not
  checked. HTTPS certificates are always verified; there is no way to turn that off. No
  redirect is followed and no request is repeated.
- **Password links.** `ra password set` sends the new password to the host in Oracle's
  link only if it is a login service `ra` knows, or the one the user names with
  `--auth-url`. The link, its token and the password are never printed or saved; an answer
  from Oracle that contains any of them is withheld.
- **Renewal.** A data command renews the active company's 15-minute ID token with the
  saved refresh token when it has run out, and saves the rotated tokens. Nothing runs in
  the background and nothing is renewed ahead of need. Do not use two copies of the same
  `RaCli.json` at once: each renewal makes the other copy's refresh token stale.
- **Customer data in output.** Query results, reports, guest checks and above all the
  stored requests and responses of `ra api-activity` (which can hold tokens, card data
  and guest data) are the customer's data. Answers above 16 KiB or 500 lines, report PDFs
  and `--out` files are saved as files: keep them private and delete them when done.
  `--dry-run` sends nothing but can show request bodies.
- **Changes at Oracle.** The `ra api-accounts` commands that change an account send
  nothing without `--confirm` and never send a request twice. `delete` cannot be undone.
- **No telemetry.** `ra` sends nothing anywhere but to the Oracle services of the saved
  configuration: no update checks and no usage data. The one exception is
  `ra feedback send`, which sends the user's own remark to the author's Feedback service
  when it is run, and nothing about the company, the login or Oracle.
- Dependency, package or release compromise should be reported through the private
  channel above.

If a secret is accidentally published, revoke or rotate it at once: change the password,
and log in again so the old tokens are no longer used. Deleting a file or rewriting
history is not a substitute.
