# Hierarchy: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is
[HIERARCHY.md](HIERARCHY.md). The research behind it is in
`research/locations/hierarchy-research.md`; where it differs from this file, this file is
right.

## Decisions

From the owner and the coordinator's brief of 2026-12-10:

- Read only. RaCli reads the organisational hierarchy and a user's location access, and
  never changes either. This revisits the ruling of 2026-12-06 that locations and
  hierarchies belong to the Configuration and Content API's tool: that ruling was about
  `config/sim/v2`, which the R&A server does not serve to RaCli's login. Everything here
  is Reporting and Analytics' own `enterprise/v1`, plus the iQuery list of locations.
- The noun is `hierarchy` (owner, 2026-12-10), with `list`, `tree`, `show` and `access`.
- The point of the noun is one case: "my user is at the enterprise level but cannot see
  several locations: why?" `access` answers it in one command.
- Only requests the research sent and judged are built (`read()` builds them and refuses
  anything else). No cache: every command reads afresh. The answers are small (under
  15 KB on the company tried).

## The requests

| Request | Used by | Answer |
| --- | --- | --- |
| `GET /{org}/enterprise/v1/biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | list, tree, show, access | Array of every level (`type` 1) and location (`type` 0): string `id`, `locationName`, `locRef`, number `type`, `numTotalLocations`, `selectedLocations`, array `selectedState`, and string `parentId`, `parentLabel` except on a unit without a parent. |
| `GET /{org}/enterprise/v1/locations` | list, tree, access | `{items, count}`: every location with number `orgLevelId` (the same ID as `id` above), `orgLevelName`, `orgLocationRef`, number `parentOrgLevelId` (0 = none), `parentOrgLevelName` (absent without a parent), `status` (`Active`, `Inactive`), `orgLevelType` (`Location`). No levels. |
| `GET /{org}/enterprise/v1/locations/{orgLevelId}` | show | One location: the fields above and number `locationId` (the reporting ID), `organizationId`, `sourceName`, `sourceVersion`, `compLocation`, `numUws`, string `timeZoneId`, Oracle's IDs for country, currency, calendar, cost tier, region, master group, tax override, flags for labour, inventory and iCare, `agentLanguage`, sometimes `enableConfigurationMode` and address fields. For a level's ID it answers the level: `orgLevelType` `Level`, `country`, `region`, labour fields, `franchiseParentOrgLevelId`. |
| `GET /{org}/enterprise/v1/profile` | access | The logged-in user. |
| `GET /{org}/enterprise/v1/users/getUserByOpUserId/{opUserId}` | access --user | Any user: the profile's fields without `calendarLimits` and `defaultLandingPage`, with `userRetryStatus`. |
| `POST /{org}/enterprise/v1/users/globalsearch` | access --user <user name> | A read: the portal's People search. Body `{search, status: 1, federationFilter: 0, applicationAccess: {}, sortBy: "firstName.asc", limit: 24, offset: 0}`. `{items, limit, count, offset, errorMessages}`; an item has `userName` and `opUserId` beside personal fields, which RaCli does not pass on. |
| `GET /query-service/v1/locations` | list, access | `{items: [{id, name}], count}`: the locations the login can read data for, by reporting ID. The list behind `subjects lookup locations`, read here without its cache. |

The user fields passed on are `opUserId`, `userName`, `active`, `lockedFlag`,
`orgLevelId`, `orgLevelName`, `roleId`, `roleName`, `hierarchyAdminRoleFlag`,
`funcAdminRoleFlag`, `revCenterSelect`, `revenueCenterIds`, `reportingHierarchyId` and
`isFederated`. Not passed on: `userId`, first and last name, e-mail address, language,
country, time zone, `calendarLimits` and the rest.

### Why these, and not others

- **The whole hierarchy comes from the BI account family.** It is the only answer found
  that holds the levels with their parents. `apiaccounts/...?type=locationHierarchy` (the
  STS family) held only the subtree of the user's level on the company tried, so it
  cannot show what is outside. `users/locations` lists every level and location, but
  without parents. `enterprise/v1/levels` was refused (403, `CAN_NOT_FIND_THE_USER_PERMISSION`)
  to a Hierarchy Administrator; `enterprise/v1/orglevels` and `enterprises` do not exist
  (404). `cncapiaccounts/getAllLocationsAndHierarchies` is Simphony's zone tree, and was
  refused (403) on the company tried. The legacy page `/LEBO/admin/orgLocation/...`
  answered 500 without a browser session.
- **Status comes from `enterprise/v1/locations`**; the hierarchy answer has none.
- **The reporting ID is paired by name.** No list answer pairs `orgLevelId` with
  `locationId`; only `locations/{id}` does, one location per request. `list` and `access`
  pair the hierarchy with the iQuery list by name, and pair only a name that occurs once
  on each side. On the company tried, all names of that list matched, each once, and the
  reporting IDs agreed with `locationId` for the two locations read by `show`.
- **The list of what the login sees is the iQuery one.** On the company tried, the
  reports list (`reports/v1/reports/locOrgHierarchy/{reportId}`), the guest check list
  (`checkSearch/locations`) and the iQuery list held the same IDs and names. The iQuery
  list needs no report ID and no guest check privilege. Earlier, on another company, the
  reports list held one location fewer than the other two (`API-ACTIVITY-NOTES.md`).
- **Roles are not read.** `GET enterprise/v1/roles/{roleId}` answers `roleId`,
  `roleName`, `status`, the admin and template flags, `inMotionAccess`,
  `isRoleAvailiablilityonEmployee`, `isPowerUser` and `rolesAccessAssigned` (the roles it
  administers): no location or level. The profile already carries the admin flags.
- **Who sees what** follows Oracle's guide (`rause/c_org_hierarchy.htm`,
  `t_hierarchy_relationship.htm`, `t_locations_creating.htm`): a person sees the
  locations related to their level; every location must be assigned to a level; only one
  level should have no parent. `access` puts each location outside the user's level into
  one of three cases (no parent; under another top level; under another branch) and adds
  "inactive". It does not claim more than the data shows: a location under the level
  that the login still does not see gets "not known" unless it is inactive.

### How the model is built

`model()` takes the hierarchy, adds any location that only `enterprise/v1/locations`
holds, and indexes children by parent. A parent ID of 0 or none means no parent; a
parent missing from the hierarchy is treated as none. Paths stop on a cycle. Top
levels are sorted by the number of locations under them, most first; ties by ID.

## What was verified live

On 2026-12-10, on the company of the research (MTE5, a Hierarchy Administrator at the
enterprise level), with the built commands (`node bin/ra.js hierarchy ...`): ten runs,
27 read requests to Oracle and one renewal of the ID token, all answered 200. Each
command sends its requests one after another; runs were 1.5 seconds apart. Every verb
and every option form that reaches Oracle was run:

| Run | Requests | Result |
| --- | --- | --- |
| `access` | 4 | 59 locations, 52 under the user's level, 7 outside: 2 "under another top level", 5 "no parent", 2 of them also "inactive". The reporting list held 52, all paired by name, none under the level missing, none outside seen, none unmatched. The same answer as the research found by hand. 1.7 s with the renewal. |
| `tree` | 2 | 6 levels, 3 top levels (52, 2 and 0 locations; the two smaller flagged), 5 parentless locations (2 inactive), two warnings. |
| `list` | 3 | 59 locations, 57 Active and 2 Inactive; 52 with a `reportingId`, 5 without a parent, paths up to 4 levels. For the two locations whose `locationId` was read in the research, `reportingId` was that `locationId`. |
| `list --outside <the user's level>` | 3 | The same 7 as `access`, none with a `reportingId`. |
| `list --ref <a reference>` | 3 | The one location with that reference. |
| `show <a parentless location>` | 2 | 23 fields, `locationId` as in the research, the parentless warning. |
| `show <a top level>` | 2 | A level: 17 fields, 2 locations, the top level warning. |
| `show <a location reference>` | 1 | Refused (exit 6) after the hierarchy alone, naming the location the reference belongs to. |
| `access --user <opUserId>` | 3 | The logged-in user read as another: the same counts and reasons, no reporting comparison. |
| `access --user <user name>` | 4 | The People search found the user; then as above. 2.4 s. |

The user part of every `access` output held the 14 fields listed above and no name or
e-mail address. Not run live: a refusal (the tests cover it), `tree --locations` and
`list --name`, which only filter what was read.

## The research behind it

On 2026-12-10, on one company in MTE5, as a Hierarchy Administrator at the enterprise
level, 31 read requests through RaCli's own session code (bearer token only): 30 GET and
the People search. The company had 59 locations and 6 levels. The hierarchy had three
levels without a parent (one empty) and five locations without a parent. Every list
scoped to the user (reports, guest checks, iQuery, the STS hierarchy list) held exactly
the 52 locations under the user's level; the 7 others were the 7 outside it: three
active without a parent (the newest IDs, present in Simphony's own location list), two
active under a second top level, two inactive without a parent. Their detail differed
from a visible location's only in the parent. Times: 160 to 440 ms for most, 0.9 s for
the first `locations/{id}`, 1.5 s for the People search.

## Not verified

- A login below the top level, or without the Hierarchy Administrator role: whether the
  BI hierarchy list is then whole, and whether it is refused.
- A company without Business Intelligence API accounts.
- A user found by name other than the logged-in one; an inactive user (the search with
  `status` 1 finds active people only, by the portal's default; the mapping of the other
  status values is not known).
- The meaning of `revCenterSelect` and an empty `revenueCenterIds`.
- `users/posLocations` (Simphony's list; `totalResults` larger than its items) is not
  used.

## No customer data

The guide's and the tests' examples are invented ("Synthetic …" names, made-up IDs).
Counts in this file are kept; names, IDs and references of the company are not.
