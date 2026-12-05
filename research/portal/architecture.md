# Portal architecture and navigation

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).

## Hosts and organization context

- Login entry: `https://ors-idm.mte5.oraclerestaurants.com/`
- Portal/API host: `https://simphony-home.mte5.oraclerestaurants.com`
- Observed organization route prefix: `/{org}`, the company's enterprise short name
- Signed-in landing page: `/{org}/portal/`

The login entry led to `/oidc-ui/`. After login, the browser reached the organization-specific portal.

## Frontend routes versus API routes

User-provided Tender Media link:

```text
https://simphony-home.mte5.oraclerestaurants.com/portal/?ojr=reports%2FmyReports%2F50
```

Decoded `ojr` value:

```text
reports/myReports/50
```

`50` matches the report ID in `/{org}/reports/v1/reports/50` and `/{org}/reports/v1/reports/generate/50/{sectionId}`.

The URL is a frontend route, not a report-data endpoint. It does not encode the observed date/location selections. How a bare `/portal/` link resolves organization context has not been separately tested.

Observed guest-check drill-down route sequence:

```text
reports/guestChecks
reports/guestChecks/AllChecksOpsDetail_RPTGRP
.../rpt1;id=CheckDetail_RPTGRP
.../rpt2;id=CheckJournalReport_RPTGRP
```

Frontend assets and `oj-*` elements indicate Oracle JET components. Backend implementation details are not visible from those assets alone.

## API families observed

| Prefix | Observed purpose |
| --- | --- |
| `/{org}/reports/v1/` | Report definitions, filters, check searches, report generation |
| `/{org}/enterprise/v1/` | People, roles, permissions, API activity, session renewal, metrics |
| `/config/sim/v2/` | Simphony employee, hierarchy, and POS configuration reads |
| `/flm/` | Embedded interface loaded by Point of Sale settings |
| `/flmsupport/v1/` | FLM version information |

The UI assembles screens from multiple API calls. A single report can generate several independent section requests; a person screen combines enterprise identity and POS configuration requests.

These are observed portal-facing APIs. Their existence does not establish that they are documented, externally supported, or stable integration contracts.
