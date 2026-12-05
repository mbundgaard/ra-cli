# People and Point of Sale settings

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).

## People search

The user searched People for a text. The UI supports searching by name, username, or email and displayed two matching active entries, one of them with the System Administrator enterprise role.

```http
POST /{org}/enterprise/v1/users/globalsearch
```

Latest captured request at the time of inspection:

```json
{
  "search": "<search text>",
  "status": 1,
  "federationFilter": 0,
  "applicationAccess": {},
  "sortBy": "firstName.asc",
  "limit": 24,
  "offset": 2
}
```

Several search requests were observed. `offset: 2` is the latest observed value, not a recommended initial offset. The exact status and federation numeric mappings are unverified.

Supporting reads included:

```http
GET /{org}/enterprise/v1/users/locations
GET /{org}/enterprise/v1/users/posLanguages
GET /{org}/enterprise/v1/users/posRoles
GET /{org}/enterprise/v1/users/posLocations
GET /{org}/enterprise/v1/roles
GET /{org}/enterprise/v1/revenuecenters
GET /{org}/enterprise/v1/permissions/ra
POST /config/sim/v2/hierarchy/getHierarchyFLM
```

Other observed UI status checks:

```http
GET /{org}/enterprise/v1/users/checkInventoryStatus
GET /{org}/enterprise/v1/users/checkPeopleAuditReportStatus
GET /flmsupport/v1/flmVersion
```

The people-audit status check returned 204; its business semantics were not investigated.

## Opening one person

The profile loaded via:

```http
GET /{org}/enterprise/v1/users/getUserByOpUserId/{user-id}
GET /{org}/enterprise/v1/users/getIDMUserMigrationStatus
```

The first request used a UUID-style identifier. The real value is omitted because it is unnecessary for documenting the API shape.

The UI offered Application Settings and Point of Sale tabs. Visible field labels included names, username, language, country, time zone, email, enterprise role, enterprise level, and revenue center.

POS-related reads observed during profile loading included:

```http
POST /config/sim/v2/employees/getRoles
POST /config/sim/v2/employees/getClasses
POST /config/sim/v2/employees/getEmployees2
POST /config/sim/v2/setup/getDataExtensions
POST /config/sim/v2/employees/getEMCVisibility
POST /config/sim/v2/employees/getEmployeeRoles
POST /config/sim/v2/employees/getPropertiesFLM
```

These returned 200. Request/response schemas were not captured into these notes.

## Switching to Point of Sale

After the user switched tabs, the UI had Point of Sale selected and loaded:

```http
GET /flm/
POST /config/sim/v2/employees/getUserInformation
GET /flm/js/application/ebo/view.html
```

The user-information request returned 200. The `/flm/` interface is embedded in or loaded by this portal experience; its detailed architecture has not been investigated.

## Conclusions and boundaries

The People screen combines enterprise identity data and Simphony employee/configuration data from different API families. Several read operations use POST, so method alone is insufficient to classify an operation as mutating.

An Update button was visible, but no update was performed by the assistant. No save/update request appeared in the inspected tab-switch traffic. These observations are not a full audit of every possible action in the session.

Personal email addresses, profile contents, and credentials are intentionally not included.
