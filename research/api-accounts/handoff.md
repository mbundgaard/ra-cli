# API accounts: RA CLI research handoff

> Research of 17 November 2026, brought in from the export portal's repository, where it was written as a handoff to the RA CLI: that is this repository. "This repository" and "the export portal" in the text mean the export portal, and `.local` paths are in its working folder on the research machine. See the [research index](../README.md).
>
> Kept as the first record. Reading is now the noun `api-accounts` (`types`, `list`, `show`, `options`); `docs/API-ACCOUNTS-NOTES.md` holds what RaCli itself verified and answers what is left open here for reading: the bearer-only login, the response schemas of list, account, features, scopes and locations for three types, and how an account is named. Where the two differ, the notes are right. Nothing that creates or changes an account is built or has been sent; the section "What the writes will need" of the notes carries the create research forward.

Observed through the user's authenticated Camoufox portal session on 2026-11-17.
Related research: [API activity](../api-activity/handoff.md).

## Follow-up evidence

See [RA CLI follow-up](../enterprise-api/portal-code-followup.md) for code-derived create routes/bodies,
validation, location encodings, BI scope expansion and account-list filtering. Subsequent
[sanitized live references](../enterprise-api/live-reference/README.md) verify exact scope IDs and
sampled list/detail schemas. Backend create effects remain unverified; no create was submitted.

## Scope

The user requested account listing/detail research and emphasized that **creating an account through Add API Account must also be considered for CLI support**. The assistant opened the listing, selected Business Intelligence API, searched, opened an existing account, and later opened Add API Account. No create form was submitted by the assistant; no account was edited/deleted and no credentials were revealed/reset or details emailed.

Creation support is a requirement, not a verified API implementation contract. Do not create a real account just to discover that contract without explicit approval of its parameters and effects.

## Observed reads

Host: `https://simphony-home.mte5.oraclerestaurants.com`.
Tenant prefix: `/{org}/enterprise/v1/`. Use approved CLI environment/company selection rather than hardcoding these.

- `GET apiaccounts/getAvailableFeatures` — 200.
- `GET biapiaccounts/getAvailableFeatures` — 200.
- `GET cncapiaccounts/getAvailableFeatures` — 403 in this session. Do not bypass it or infer global unavailability.
- `GET biapiaccounts/getAllLocationsAndHierarchies` — 200; also observed with a `type` query parameter.
- `GET biapiaccounts?type=...` — 200 after selecting BI and searching. Exact BI type value not recorded in the initial sanitized summary.
- `GET biapiaccounts/clientScope?type=...` — 200.
- `GET biapiaccounts/{id}?type=...` — 200 when opening an existing account.
- Later session traffic also included `GET apiaccounts/getAllLocationsAndHierarchies?type=locations` and `GET apiaccounts?type=STS`, both200.

Visible search fields: Account Name, Type, Enterprise Location or Level. The type selector offered Simphony Transaction Services and Business Intelligence API. Search without a type showed a required-selection validation message. Do not treat an unselected type/empty table as evidence that there are no accounts.

Visible list columns: **Account Name, Type, Status, Active Tokens**. The observed BI search displayed13 data rows. This is session evidence, not a limit/default/completeness guarantee. Pagination controls and page-size selection exist; network pagination semantics and response bodies have not been inspected.

## Existing-account detail view

Observed field/control labels, without recording values:

- Type, Status (Active/Inactive), Account name, Email.
- Enterprise Short Name, Authentication Server, Application Server, Client ID.
- Location Authorization Scope, Level, Locations.
- Data Access Permissions: Totals And Definitions / Definitions Only, plus labels Sales And Operations, Kitchen Performance, Cash Management, Employee Performance, Labor General, Fiscal, Extensibility, Employee Time Card Details and Pay Rates.
- Tabs: Details, Redirect URLs, Delete.
- Actions: Send Details, Edit Locations, Save, Save and Close.

These labels establish UI presence only, not wire field names or permission bit meanings. Do not map them to payload fields without schema evidence. Save/Delete/Send Details were not used by the assistant.

## Add API Account — inspected, not submitted

Opened the **Add API Account** button. The initial form showed:

| Field/control | Observation |
|---|---|
| Type | Required combobox |
| Account name | Required input |
| Email | Required input |
| Enterprise Short Name | Displayed configuration label |
| Authentication Server | Displayed configuration label |
| Application Server | Displayed configuration label |
| Client ID | Displayed configuration label |
| Redirect URLs | Form section |
| Default URL | Required input |
| Add Redirect URL | Adds an additional redirect input; not exercised |
| Add | Submission button; **not clicked** |
| Close | Close action |

Requiredness above comes from visible input `required`/`aria-required` attributes, not a server-side rejection test. No native maxlength attribute was present on the inspected required inputs; this does not imply unlimited values. Type-specific changes, name/email/URL rules, password/bootstrap behavior, generated client IDs, default permissions, and notification side effects remain unverified.

**Do not infer a create POST route or JSON body from the list GET route.** Next investigate the UI's submission code or an explicitly approved create operation. Keep credentials and generated secrets out of diagnostics and ordinary list/detail output.

## STS scope follow-up — observed in the creation form

After STS was selected, additional visible controls appeared:

- **Location Authorization Scope:** `All` or `Selected`. The UI showed `2 locations selected` during inspection; location identities and form values were not extracted.
- **Client Scope:** `Both`, `Local`, `Cloud`.

Additional captured GET requests all returned200:

```http
GET /{org}/enterprise/v1/apiaccounts/getConnectionValues
GET /{org}/enterprise/v1/apiaccounts/clientScope?type=STS
GET /{org}/enterprise/v1/apiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy
```

These correspond to request IDs `r448`, `r449`, `r452`. The earlier location list also used `type=locations`.
The client-scope choices and location-authorization controls are distinct and both matter for creation.
Their exact wire values, defaults, validation and create-payload field names are not established by labels
or successful metadata calls. No create submission was performed by the assistant.

## BI scope follow-up — current creation form

The user emphasized that BI must retain both dimensions rather than reuse the STS scope model.
The current BI form confirms these labels:

- **Location Authorization Scope:** `Level` or `Locations` (the user described level or location).
- **Data Access Permissions:** `Totals And Definitions` and `Definitions Only`.
- The currently displayed permission checkbox set contains `Sales And Operations`, `Kitchen Performance`,
  `Cash Management`, `Employee Performance`, `Labor General`, `Fiscal`, `Extensibility`, and
  `Employee Time Card Details and Pay Rates`.

The UI says **Totals**, not Tables. Eight enabled, unchecked permission checkboxes were observed in the
current form; that is an observation, not a guarantee of default behavior across types/accounts.
The options/availability under each access-mode choice still need independent inspection: do not assume
both choices expose identical options or derive wire scope values from their labels. No access-mode or
permission selection was changed by this inspection, and no create request was submitted.

## Remaining work before CLI implementation

1. Read the RA CLI repository's current account/auth/command conventions; do not implement in the export portal.
2. Inspect response schemas and capture sanitized fixtures for list/detail/features/scopes.
3. Verify category/type mapping and search/pagination query parameters.
4. Verify CLI authentication/permissions rather than embedding browser session cookies.
5. Inspect create-form code for the exact endpoint, request shape, validation and failure/uncertainty handling. Inspect both supported account types without submitting.
6. Obtain explicit authorization before creating a real account, changing permissions, sending details or modifying redirects.
7. Treat account creation as non-idempotent unless the API proves otherwise: no automatic replay after timeout/unknown outcome. Establish safe reconciliation.
8. Separate read-only commands from create/update/delete/credential operations. Do not silently invoke preference, account or token mutations during discovery.

This document contains no account identifiers, email addresses, client IDs, tokens, cookies or account response bodies. Raw browser network logs can contain credentials and must remain private. No RA CLI changes or Git publication accompany this document.
