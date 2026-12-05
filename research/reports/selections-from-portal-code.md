# Public frontend location/RVC/order/daypart/menu mapping research

> Research of 5 November 2026 into Oracle's public portal JavaScript on MTE2, brought in from the earlier RA-Test folder. The script and excerpt files it names are Oracle's code and were not copied. `docs/REPORTS-NOTES.md` holds what RaCli verified live; where the two differ, the notes are right. See the [research index](../README.md).

Read-only findings. No report API requests, login, generation, backend edits, or builds performed. The helper was fetched once with credential-free requests.Session(trust_env=False), allow_redirects=False, from the approved origin:
`https://simphony-home.mte2.oraclerestaurants.com/portal/js/jet-composites/ra-modules/1.0.0/min/report-group-utils/resource/reportUtils.js` (HTTP 200, 130731 bytes).

Evidence files: `reportUtils.js` here and shared `../oj-rna-bundle.js`. Positions below are zero-based decoded Unicode character offsets, not byte offsets or line numbers. Excerpt files insert newlines after semicolons without changing source expressions.

## Authoritative bindings, not inferred from observed metadata

`reportUtils.js`, `getFilterObj` at 53164 and `loopFilterString` after 56900 explicitly bind searchId strings:

| searchId | native selection |
|---|---|
| 1 | businessDateSelection (date research owned by report-discovery) |
| 2 | locationSelection |
| 3 | rvcSelection |
| 4 | orderTypeSelection |
| 5 | menuItemSelection |
| 6 | dayPartSelection |
| 11 | customizedParamSelection |
| 13 | orderChannelSelection |

`loopFilterString` retains only a selection whose matching searchId occurs in report.searchParams (plus userPrefsAdvancedSelection). Therefore a report's actual descriptor membership matters. ID11 is a custom descriptor family, not an unknown fixed standard enum; its own customizedParams/rawData/form handling needs separate support.

## Source-proven explicit selections

All examples below describe frontend map construction, NOT a promise that arbitrary IDs will run or a complete final POST body. Values and labels must come from approved tenant/report-scoped options; do not reuse configuration or iQuery IDs.

### Location

Native shape: `{locationHid: hierarchy, locationIdList: [[id,...]]}`.

`reportUtils.filterDataProcessing` around 46500 selects a nonempty hierarchy matching session profile reportingHierarchyId, or default reportingHierarchyIsDefault when profile is zero; if not found, selects first remaining hierarchy. It flattens the selected rawData through optionDataMap(rawData,"locationName"). optionDataMap at 44284 maps option.id to value and option.locationName to label without translating the ID namespace.

Basic report-group handler around oj-rna 378806 writes defaultLocHierarchy and `[selectedDropdownValue]` into locationIdList[0]. Advanced apply around 896800-898500 uses selected hierarchy and includes entries with `type === 0`, pushing their `id`. UI selection-storage IDs are stringified around 895648; this does not establish that all incoming option IDs must be numbers or must be strings.

Advanced PowerSelection is a UI sentinel, not an ID to send. The All branch puts literal `"All"` in locationIdList but selects hierarchy using profile/default logic. Do not silently substitute All for absent inputs, nor assume all-hierarchies semantics.

### Revenue center

Native shape: `{revCenterHid: hierarchy, revCenterIdList:[[id,...]], revCenterSelectionName:[[label,...]], revCenterSelectionText:[[label,...]]}`.

`filterDataProcessing` around 48300 selects first nonempty revenueCenterHierarchyId and maps allRvcRawData using optionDataMap(...,"revenueCenterName"). Basic handler around oj-rna 385700 writes selected dropdown ID unchanged, label from mapRvc, and defaultRvcHierarchy. Advanced apply around 933000-936500 uses chosen hierarchy, type-zero selected IDs, and findRvcItem option labels for multiselect.

All is branch-dependent: basic handler clears revCenterHid to empty string and writes `[["All"]]`, while advanced logic may retain a hierarchy and special-case hierarchy values `"-1"` / `"0"`. A universal hierarchy-independent RVC All converter is NOT established.

Location changes invoke a location-scoped RVC option retrieval (oj-rna around 382773). An unscoped list is not proof a particular selected location permits that RVC.

### Order type

Native shape: `{orderTypeIdList:[[id,...]], orderTypeSelectionName:[[label,...]], orderTypeSelectionText:[[label,...]]}`.

`optionDataMap` maps raw id/title. Basic handler around oj-rna 387000 writes selected value unchanged and corresponding label. Advanced apply around 913900 writes selected ID array and corresponding labels. reportUtils.ordertypePostDataMapping at 72881 implements index-zero assignment and wraps scalars, but retains arrays for multiselect. Literal All has explicit frontend branches; empty-selection-to-All is UI behavior, not authorization to invent a public default.

### Daypart — IDs DIFFER FROM DROPDOWN VALUES

`filterDataProcessing` around 51400 consumes dayPartFilter directly as label/value objects (not optionDataMap). createHashMap at 25795 constructs value-to-label map. Basic dayPartChanged around oj-rna 390560 maps selected dropdown value through mapDayPart, lowercases the resulting LABEL, then writes it into all three lists:

`dayPartsIdList:[[lowercaseLabel]], dayPartsSelectionName:[[lowercaseLabel]], dayPartsSelectionText:[[lowercaseLabel]]`.

Advanced apply around 879147 likewise maps each selected dropdown ID through hashMapDayPart, lowercases each label, and writes those label arrays (not numeric option IDs) into dayPartsIdList[0]; name/text remain nested arrays. Exact literal `"All"` is retained by the All branch, not lowercased. Daypart list labels and culture behavior must be validated; numeric config daypart IDs alone are insufficient converter input.

### Menu items and groups

Native shape contains hierarchyValue, menuitemFilterType, menuItemIdList, menuItemSelectionName, menuItemSelectionText.

Advanced menu apply around oj-rna 42398 sets list index zero from finalSelectedIdList / finalSelectedLabelsList, then maps selected group kind:

| UI group kind | menuitemFilterType | hierarchyValue |
|---|---|---|
| majorGroups | majorGroupID | "-1" |
| familyGroups | familyGroupID | "-2" |
| menuItemHierarchy | categoryGroupID | currentMenuItemHierarchyValue() |
| menuItems | "" | "" |

Menu selection-tree extraction around oj-rna 27230 is more complex than arbitrary ID copying: it strips a UI suffix with split("_")[0], handles parent/allLabel/child selection, and maps `"-1"` to literal All. Do NOT apply that split to arbitrary public IDs. Use verified option identities and matching selection kind; complete tree expansion / lazy pagination / All semantics are not fully verified by this review. `postMapMenuItemData` at reportUtils 73600 defaults null hierarchy to -1 and an empty filter type to majorGroupID in one helper path, but that is NOT authority for a global menu default (the explicit-menuItems path above intentionally uses empty strings).

## Choice retrieval protocols visible in source, NOT CALLED

- `reportUtils.getAllLocations`, 56257: serviceURL + `reports/locOrgHierarchy/` + reportId; method POST if GLOBAL_CONFIG.useTranslationAPI else GET.
- `reportUtils.getAllRvc`, 120211: serviceURL + `reports/rvcHierarchy/` + reportId; method POST under that feature flag else GET; locationIdList payload can scope results.
- `processLocRvcHierarchy`, 73432: stores hierarchy records and selects first nonempty rawData with type != 1. Exact type enum beyond that exclusion is not established.
- Location objects expose reportingHierarchyId/reportingHierarchyLabel/reportingHierarchyIsDefault/rawData; RVC objects expose revenueCenterHierarchyId/revenueCenterHierarchyLabel/rawData. Do not conflate these with unrelated IDs from config/iQuery.

These paths are source evidence only. This research authorization did not permit probing them. Approved retrieval, response validation, boundedness, authority and permission semantics remain implementation work.

## Follow-up: exact explicit-All maps and custom descriptor mapping

Single-slot explicit All assignments verified in oj-rna:

- ID2, around 379325: `locationSelection:{locationHid:RESOLVED_REPORTING_HIERARCHY_ID,locationIdList:[["All"]]}`. The hierarchy is resolved from profile/default hierarchy data; no constant empty/-1/0 value proven. A definition-only planner cannot assume it.
- ID3, basic handler around 386200: `rvcSelection:{revCenterHid:"",revCenterIdList:[["All"]],revCenterSelectionName:[["All"]],revCenterSelectionText:[["All"]]}`.
- ID4, around 387000: `orderTypeSelection:{orderTypeIdList:[["All"]],orderTypeSelectionName:[["All"]],orderTypeSelectionText:[["All"]]}`.
- ID5, SINGLE/noncompare explicit-All handler around 911200-911700: `menuItemSelection:{hierarchyValue:"-1",menuItemIdList:[["All"]],menuItemSelectionName:[["All"]],menuItemSelectionText:[["All"]],menuitemFilterType:"majorGroupID"}`. Direct assignments guarded by buttonComputedToggle()==="all".
- ID6, around 391101: `dayPartSelection:{dayPartsIdList:[["All"]],dayPartsSelectionName:[["All"]],dayPartsSelectionText:[["All"]]}`.

Custom11: reportUtils.loadOptionData at 72129 returns descriptor.customizedParams.postData unchanged; defaultParams argument is unused. ID11 branch at 114522 assigns it to customizedParamSelection and exposes customizedParams.rawData as the form model. oj-rna dynamic-form createFinalPostObj around 510950 iterates group.formFields and builds output[field.name]=field.value. For type==="dropdown" and a nonstring, nonnull value, it uses Array.from(value).join(",") instead. Custom Apply around 874119 assigns this object to customizedParamSelection. This establishes a path to normalized descriptor-specific fields and choices without public opaque JSON, but no report30-specific fields were inspected here and no generic custom All is proven. Do not silently copy postData/defaults as user selections.

## Follow-up: actual public config, hierarchy-context transport, and envelope

Root `../bundle.js` config module around 73300 defines getConfig with useTranslationAPI:true. AppController around 857311 imports ra-common/utils-lib/utils/config as d, and assigns GLOBAL_CONFIG=JSON.parse(d.getConfig()) at 871024. This resolves the public code path to POST for per-report helper calls. A separate dashboard preload uses GET locOrgHierarchy/10021; do not substitute that dashboard-specific route/method.

- POST serviceURL + reports/locOrgHierarchy/{reportId}: helper at 56257 passes a JavaScript object `{}` as ajax data, content type application/json. Root hgbuRest.ajax at 74988 forwards data directly into $.ajax, with default processData. Thus this is an empty object form-serialized to an empty request body, NOT verified literal JSON bytes `{}`.
- POST serviceURL + reports/rvcHierarchy/{reportId}: helper at 120211 passes JSON.stringify({locationIdList:[]}), or supplied selected location IDs. Literal JSON payload is verified here.

Location hierarchy envelope is a TOP-LEVEL ARRAY, not items/count: processLocRvcHierarchy at 73432 loops response.length, retains hierarchy records, and selects records whose rawData.length>0 and type!==1 for initial rawData. `filterDataProcessing` at 46700 reads reportingHierarchyId, reportingHierarchyLabel, reportingHierarchyIsDefault, rawData. optionDataMap at 44284 reads flat rawData entries id/locationName. RVC equivalents are revenueCenterHierarchyId/revenueCenterHierarchyLabel and flat id/revenueCenterName entries. Exact identity number/string types/ranges and complete type enum are not proven by these consumers.

Do not confuse hierarchy metadata with a separate advanced tree endpoint: oj-rna around 568900-569700 constructs trees from flat reports/locfilter rows: wraps each row in attr, uses row.id and row.parentId for linkage; type1 gets children, type0 is a selectable location. This does not establish a children envelope for locOrgHierarchy.

Another legitimate frontend All path exists: reportUtils.settingDefaultSystemValues around 79784 sets locationHid to empty string when defaultParams[0] is All and isLocationFilterEnabled() is true; call around 91269 confirms argument binding. This DEFAULT-initialization branch differs from explicit-All change-handler resolution. Resolving hierarchy context is a conservative explicit planner policy, not a claim the frontend never uses empty locationHid.

A server policy selecting a unique eligible hierarchy automatically, requiring explicit locationHierarchyId when multiple exist, and rejecting absent/nonmatching/ambiguous context avoids guessing a human session profile. This is proposed product behavior, not source-proven Oracle default semantics. Transport/parser byte/depth/item/string/time limits likewise must be explicit engineering limits, not Oracle facts.

## Safe support boundary / recommendations (not Oracle facts)

Friendly descriptors can identify standard parameter kinds from verified searchId bindings. To become runnable, explicit location/RVC/order selections require verified option sources and IDs; dayparts additionally require verified label mapping; menu requires verified selection kind and hierarchy. Descriptors should expose display labels and friendly choices rather than public native JSON, with server-owned native conversion.

Unknown descriptors, unavailable options, requiredness/preselection/max constraints not understood, advanced/compare/All modes without complete verified semantics should be unsupported/nonrunnable, not filled with guessed defaults. getFilterObj changes array skeletons based on defaultParams.length, so the frontend's comparison slots cannot simply be collapsed into universal single-slot semantics without an explicit supported subset.

The new evidence resolves several input-shape uncertainties. It does NOT establish executable component membership, execution permission, audit/session mandatory context, result bounds/pagination/completeness, or full final POST serialization. No broad runnable claim is made.
