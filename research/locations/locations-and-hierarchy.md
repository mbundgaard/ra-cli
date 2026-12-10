# Locations and hierarchy

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from an earlier working folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> The numbers in the example are invented.
>
> Kept as the first record. These requests are Oracle's Configuration and Content API, which the R&A server does not serve to RaCli's login. The area was closed for RaCli on 2026-12-05 and opened again on 2026-12-10 with Reporting and Analytics' own requests: see `hierarchy-research.md` beside this file and the noun `hierarchy` (`docs/HIERARCHY-NOTES.md`). What is known about locations across the nouns, and where the location reference is kept, is in "Locations across the nouns" in `docs/API-ACTIVITY-NOTES.md`. Where the two differ, the notes are right.

The user opened/fetched locations after inspecting People. The captured navigation included:

```http
GET /LEBO/admin/orgLocation/orgLocationMain.action
```

This returned 200. Subsequent hierarchy requests included:

```http
POST /config/sim/v2/hierarchy/getHierarchy
```

Observed body:

```json
{
  "include": "*, locRef, parentLocRef"
}
```

Two calls with this selection were observed, both returning 200.

A subsequent zones request was:

```http
POST /config/sim/v2/hierarchy/getZones2
```

Observed body:

```json
{
  "include": "*,options,optionsExt,emcModules",
  "langIds": "2554",
  "limit": 1000
}
```

It returned 200. The meaning of language ID `2554` has not been verified.

## Interpretation

Locations/hierarchy use the Simphony configuration API family, rather than report generation. The requested fields `locRef` and `parentLocRef` are relevant candidates for understanding location hierarchy relationships, but response contents and mapping to report IDs have not yet been analyzed.

Do not assume these references equal Reporting and Analytics internal location IDs. Previously, one location used business location reference `101` and reporting internal location ID `5001`; the translation between configuration and reporting identifiers remains to be traced.

At inspection time the browser had returned to System under Administration. The network history confirms the location/hierarchy requests even though the location screen was no longer current.
