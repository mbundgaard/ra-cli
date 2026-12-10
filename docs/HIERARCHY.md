# Hierarchy

Every customer has one organisational hierarchy: **levels** (the enterprise, regions,
districts) and **locations** (the restaurants), each placed under a parent level. In the
portal it is Portal Admin > Organizational Structure (Levels, Locations, Relationships).
A portal user is given one level, or one location, and sees the locations under it.

`ra hierarchy` reads that hierarchy and what a user is given of it. Use it when a user
cannot see a location, when a location is missing from reports, or to find a location's
IDs and reference. This guide is written for an agent using the `ra` command. How it
works inside is in HIERARCHY-NOTES.md in the source repository.

Every command was run against a live system on one company, by a Hierarchy
Administrator at the enterprise level. What could not be checked is under "What is not
known".

Everything here only reads. Nothing in the hierarchy or in a user can be changed with
`ra`: a fix is made in the portal (see "What to tell the user").

## The steps

```sh
ra hierarchy access                      # why the logged-in user does not see some locations
ra hierarchy access --user <user>        # the same for another portal user
ra hierarchy tree                        # the levels, with counts; problems flagged
ra hierarchy list                        # every location with its IDs, status and parent
ra hierarchy list --outside <levelId>    # the locations not under a level
ra hierarchy show <id>                   # one location or level
```

The commands run against the active company and need a saved login: see
`ra docs company` and `ra docs auth`. Each sends two to five read requests, one at a
time, without retries. `--dry-run` shows them and sends nothing.

## "My user is at the enterprise level but cannot see some locations"

Run one command:

```sh
ra hierarchy access
```

```json
{ "who": "the logged-in user",
  "user": { "opUserId": "11111111-1111-4111-8111-111111111111", "userName": "Synthetic_User", "active": true, "lockedFlag": false,
            "orgLevelId": 1001, "orgLevelName": "Synthetic Enterprise", "roleId": 9, "roleName": "Synthetic Admin",
            "hierarchyAdminRoleFlag": true, "funcAdminRoleFlag": true, "revCenterSelect": "0", "revenueCenterIds": [], "reportingHierarchyId": 0, "isFederated": false },
  "level": { "id": "1001", "name": "Synthetic Enterprise", "type": "level", "path": [], "topLevel": null },
  "counts": { "locations": 6, "underLevel": 3, "outsideLevel": 3, "reportingList": 3, "underLevelNotInReportingList": 0 },
  "outsideReasons": { "under another top level": 1, "no parent": 2, "inactive": 1 },
  "outside": [
    { "id": "2004", "name": "Synthetic Lab", "locRef": "9001", "status": "Active", "parentId": "1010", "parentName": "Synthetic Test", "topLevel": { "id": "1010", "name": "Synthetic Test" }, "inReportingList": false, "reasons": ["under another top level"] },
    { "id": "2005", "name": "Synthetic New", "locRef": "201", "status": "Active", "parentId": null, "parentName": null, "topLevel": null, "inReportingList": false, "reasons": ["no parent"] },
    { "id": "2006", "name": "Synthetic Old", "locRef": "202", "status": "Inactive", "parentId": null, "parentName": null, "topLevel": null, "inReportingList": false, "reasons": ["no parent", "inactive"] }
  ],
  "underLevelNotInReportingList": [], "outsideButInReportingList": [], "reportingListUnmatched": [],
  "hierarchy": { "topLevels": [ ... ], "parentlessLocations": 2, "warnings": [ ... ] },
  "summary": "3 of 6 locations are not under the user's level Synthetic Enterprise, so the user does not see them: 1 under another top level, 2 no parent, 1 inactive. ..." }
```

Read `summary` first, then `outside`. Each location the user does not get has one or
more reasons:

| Reason | What it means |
| --- | --- |
| `no parent` | The location is placed under no level. It is under nobody's level, so no user sees it, however high their level. Typical for a location newly added from Simphony that was never placed. |
| `under another top level` | The hierarchy has more than one level without a parent, and this location hangs under one that is not the user's. A user at "the enterprise" level does not see it. |
| `under another branch` | It is under the same top level as the user, but not under the user's level: a user at a district does not see the next district. This is how the hierarchy is meant to work. |
| `inactive` | Oracle lists the location as Inactive. Given beside the reasons above. |

`counts.underLevel` is what the user should see by the hierarchy. For the logged-in user
the command also reads the list of locations the login can actually read data for (the
list behind `ra subjects lookup locations`) and pairs it with the hierarchy by name:

- `inReportingList` on each location of `outside`: whether the login sees it after all.
- `underLevelNotInReportingList`: locations under the user's level that the login still
  does not see; reason `inactive`, or `not known`.
- `outsideButInReportingList`: locations the login sees although they are not under its
  level. Expected empty.
- `reportingListUnmatched`: names in that list that match no location of the hierarchy,
  or a name two locations share.

The role does not limit locations: Oracle's role has no location or level of its own.
`hierarchyAdminRoleFlag` and `funcAdminRoleFlag` say whether the user's role is the
Hierarchy Administrator or a Functional Administrator; by Oracle's guide they decide who
may assign levels to others, not what the user sees. `reportingHierarchyId` 0 means the
organisation's default reporting hierarchy. What `revCenterSelect` "0" with an empty
`revenueCenterIds` means was not established; very likely all revenue centres.

### Another user

```sh
ra hierarchy access --user Synthetic_Other          # by the user name they sign in with
ra hierarchy access --user 22222222-2222-4222-8222-222222222222   # by opUserId
```

A user name is looked up with the portal's People search, which finds active people
only, and must match one person's whole user name (upper and lower case alike). The
output is the same, without the comparison with the reporting list: that list is the
logged-in user's own, and another user's cannot be read. The login's role needs the
right to view people.

The user part holds what names the user and what decides their access. No first or
last name, e-mail address or other personal field is printed.

### What to tell the user

`ra` changes nothing. By Oracle's guide every location must be placed under a level,
and there should be exactly one top level, the enterprise, with everything else under
it. A location is placed in the portal: Portal Admin > Organizational Structure >
Relationships, select the location, Edit, choose its parent level, Save. A top level
is put under the enterprise the same way. Whether a location under another top level
(often a test level) should be moved is the customer's decision; ask.

After a change the reporting hierarchy (Warehouse Admin > Reporting Hierarchies) may need
the same placement: by Oracle's guide, reports and iQuery are not aligned when the two
differ. `ra` cannot read the reporting hierarchy's levels.

## The tree

```sh
ra hierarchy tree
ra hierarchy tree --locations     # each level's own locations too
```

```json
{ "counts": { "levels": 5, "locations": 6, "topLevels": 3, "parentlessLocations": 2, "inactive": 1 },
  "warnings": [ "3 levels have no parent. By Oracle's guide there should be one top level ...", "2 locations have no parent level. ..." ],
  "tree": [
    { "id": "1001", "name": "Synthetic Enterprise", "locRef": "Enterpri", "locations": 3, "direct": 1, "inactive": 0, "levels": [
      { "id": "1002", "name": "Synthetic Region", "locRef": "Region", "locations": 2, "direct": 0, "inactive": 0, "levels": [ ... ] } ] },
    { "id": "1010", "name": "Synthetic Test", "locRef": "Test", "locations": 1, "direct": 1, "inactive": 0, "levels": [], "flag": "another top level beside Synthetic Enterprise (1001); ..." },
    { "id": "1020", "name": "Synthetic Empty", "locRef": "Empty", "locations": 0, "direct": 0, "inactive": 0, "levels": [], "flag": "..." }
  ],
  "parentlessLocations": [ { "id": "2005", "name": "Synthetic New", "locRef": "201", "status": "Active" }, ... ] }
```

`locations` counts every location under a level, `direct` those placed directly under
it. The top level with the most locations comes first; every other top level carries a
`flag`. `parentlessLocations` are the locations under no level. `warnings` is empty when
the hierarchy follows Oracle's guide.

## The list

```sh
ra hierarchy list
ra hierarchy list --outside 1001      # not under level 1001
ra hierarchy list --name harbour      # name contains the text
ra hierarchy list --ref 101           # the location with this location reference
```

One location per line:

```json
{ "id": "2002", "name": "Synthetic Hill", "locRef": "102", "reportingId": "502", "status": "Active", "parentId": "1003", "parentName": "Synthetic District", "topLevelId": "1001", "path": ["Synthetic Enterprise", "Synthetic Region", "Synthetic District"] }
```

`count` is the locations printed, `of` all locations. `status` is Active or Inactive.
`path` runs from the top level down to the parent; it is empty, and `parentId` and
`topLevelId` null, for a location without a parent.

## Three IDs for one location

| Field | What it is | Who takes it |
| --- | --- | --- |
| `id` | The hierarchy ID (Oracle's `orgLevelId`). Levels have one too. | `ra hierarchy show`, `--outside`; API accounts (`ra api-accounts bi options` lists the same IDs) |
| `reportingId` | The location ID of reports and data (Oracle's `locationId`). | `ra reports`, `ra subjects`, `ra checks` |
| `locRef` | The location reference, the customer's own short code. | The Transaction Services log of `ra api-activity` names locations by it |

In `list`, `reportingId` is found by name in the list of locations the login can read
data for. It is `null` for a location that list does not hold, which is a location the
login does not see (and every location without a parent). `show` gives it from Oracle
directly, as `unit.locationId`, for every location.

So `ra hierarchy list --ref <locRef>` translates a location reference from the API log
into the name and the reporting ID in one step. Do not take a reference for a location
number or an ID, even when it looks like one.

## One location or level

```sh
ra hierarchy show 2005
```

```json
{ "id": "2005", "type": "location",
  "unit": { "orgLevelId": 2005, "orgLevelName": "Synthetic New", "orgLocationRef": "201", "orgLevelType": "Location", "status": "Active", "parentOrgLevelId": 0,
            "locationId": 504, "organizationId": 3, "sourceName": "Simphony", "sourceVersion": "19.9.1", "numUws": 0, "timeZoneId": "160", ... },
  "path": [],
  "warning": "1 location has no parent level. ..." }
```

`<id>` is the hierarchy ID. It is checked against the hierarchy first: a number that is
no level or location there is refused, and if it is a location reference, the refusal
says whose. A level shows its own fields (`orgLevelType` "Level", `country`, `region`,
labour settings), `locations` (how many under it) and its child `levels`. `parentOrgLevelId`
0 means no parent. Only fields Oracle was seen to send are passed on; `timeZoneId`,
`countryId` and the other IDs are Oracle's and are not translated.

## When Oracle refuses

A refusal stops the command with Oracle's HTTP status and message on stderr, exit code
11, and nothing else is sent. 401 means the saved login is no longer accepted: run
`ra auth login`. 403 (`CAN_NOT_FIND_THE_USER_PERMISSION`) means the login's role may not
read that list. The whole hierarchy is read from the list Oracle offers for Business
Intelligence API accounts, so a role without the right to view API accounts, or a
company without that account type, may be refused `tree`, `list`, `show` and `access`;
this has not been seen yet. `--user` needs the right to view people.

## What is not known

- Whether a user below the top level gets the whole hierarchy or only their part of it.
  Only a Hierarchy Administrator at the enterprise level was tried.
- The reporting hierarchy's levels: no request found returns them. `ra` compares with the
  list of locations a login sees, not with that hierarchy.
- Whether an inactive location under a user's level is seen. On the company tried, the
  inactive locations were also without a parent.
- What `revCenterSelect` "0" and an empty `revenueCenterIds` mean.
- The People search finds active people only (status 1 is the portal's default); an
  inactive user is not found by name. Give the opUserId instead.
