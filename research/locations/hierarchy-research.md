# The organisational hierarchy and a user's location access

> Research of 10 December 2026 on one company in MTE5, through RaCli's own session code
> (bearer token only, no cookies), before the noun `hierarchy` was built. Company,
> location, level and person values are left out; counts are kept. It became the noun
> `hierarchy`: what RaCli verified is in `docs/HIERARCHY-NOTES.md`, which is right where
> the two differ. See the [research index](../README.md).

## The question

A portal user assigned at the enterprise level could not see several locations. What
can Reporting and Analytics' own requests show about the hierarchy, the locations and a
user's access?

## The requests

31 read requests, one at a time, more than a second apart: 30 GET and one POST that is a
read (the People search).

| Request | Status | What it holds |
| --- | --- | --- |
| `GET enterprise/v1/profile` | 200 | The logged-in user: level (`orgLevelId`, `orgLevelName`), role, admin flags, revenue centres, reporting hierarchy, personal fields. |
| `GET enterprise/v1/permissions/ra` | 200 | 106 permissions with their privileges: what the login may do. |
| `GET enterprise/v1/users/locations` | 200 | Every level and location as `orgLevelId`, `orgLevelName`; no parents. |
| `GET enterprise/v1/biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | 200 | The whole hierarchy: levels and locations with parents. |
| `GET enterprise/v1/apiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | 200 | Only the subtree of the user's level. |
| `GET enterprise/v1/cncapiaccounts/getAllLocationsAndHierarchies` | 403 | `CAN_NOT_FIND_THE_USER_PERMISSION`. |
| `GET reports/v1/reports/locOrgHierarchy/50` | 200 | The reporting hierarchy, flat: the user's locations by reporting ID. |
| `GET reports/v1/checkSearch/locations` | 200 | The user's locations by reporting ID. |
| `GET query-service/v1/locations` | 200 | The user's locations by reporting ID. |
| `GET enterprise/v1/roles`, `GET enterprise/v1/roles/{roleId}` | 200 | Roles with admin flags and the roles each administers; no location or level. |
| `GET enterprise/v1/users/getUserByOpUserId/{opUserId}` | 200 | A user, as the profile. |
| `POST enterprise/v1/users/globalsearch` | 200 | The People search. |
| `GET enterprise/v1/users/posLocations` | 200 | Simphony's location list (names by language, `hierUnitId`). |
| `GET enterprise/v1/revenuecenters` | 200 | Revenue centre masters. |
| `GET enterprise/v1/navigationmenu/rna` | 200 | The side menu; the hierarchy screens are legacy portlets. |
| `GET /LEBO/admin/orgLocation/orgLocationMain.action` | 500 | Oracle's general error page: the legacy pages need a browser session. |
| `GET enterprise/v1/locations` | 200 | Every location with status and parent. |
| `GET enterprise/v1/locations/{id}` (9 times) | 200 | One location or level in full, with `locationId`, the reporting ID. |
| `GET enterprise/v1/levels` | 403 | `CAN_NOT_FIND_THE_USER_PERMISSION`. |
| `GET enterprise/v1/enterprises`, `GET enterprise/v1/orglevels` | 404 | Guessed; not there. |

## What it showed

- 59 locations and 6 levels. Three levels had no parent (one empty), five locations had
  no parent.
- The user (a Hierarchy Administrator at the enterprise level) saw 52 locations in every
  user-scoped list, the same IDs and names in each: exactly the locations under the
  enterprise level.
- The 7 others were exactly the 7 outside it: three active without a parent, two active
  under a second top level, two inactive without a parent. Their details differed from a
  visible location's only in the parent.
- Roles hold no location or level. What a user sees is decided by where locations hang.
- Three hierarchies exist: the organisational one (Portal Admin), the reporting
  hierarchies (Warehouse Admin; only seen flat) and Simphony's zones (refused).

The portal's own page code for People, Roles and Organizational Structure was not
available; the paths came from the October notes, the permission names and three
guesses.
