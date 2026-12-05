# iQuery plugin: offline query-protocol research

> Static research into Oracle's Excel iQuery plugin, brought in from the SimphonyExport repository, where it has been since that repository's first commit of 6 November 2026. "The current dataset API", "the backend" and the recommendations in section 9 are about SimphonyExport's export portal, not RaCli. The plugin files and the decompiled output were not copied. `docs/SUBJECTS-NOTES.md` records which of these request shapes RaCli has tested live; where the two differ, the notes are right. See the [research index](../README.md).

## Scope, evidence and conclusion

This is static research of the supplied local plugin binaries in `references/iQuery`, not a live
Oracle protocol test. Existing global ILSpyCmd **9.1.0.7988** was used; no tool installation, product
build, plugin execution/login, Oracle call, endpoint probe, credential/state/customer-file access or
original-binary modification was performed. Root `AGENTS.md` and its required project documents were
read. No nested `AGENTS.md`/`CLAUDE.md` was found in the plugin directory. Full decompilation and IL
artifacts remain private in ignored `.local/iquery-research/`; this document contains only sanitized
protocol descriptions and small synthetic shapes, not full proprietary source.

**The plugin constructs substantially more query syntax than the current dataset API exposes:**
relational comparisons/null tests, explicit AND/OR tokens, ordered sorting, metadata-driven
aggregates, lookup-backed numeric-ID sets, date-time and fixed-period/business-hour ranges.
**That proves client-emitted shapes, not server evaluation semantics or compatibility with every
current dataset.** Boolean precedence, implicit grouping/HAVING, completeness and several value
semantics remain unknown. No export pipeline or API extension was implemented.

### Assembly ownership: the two user-identified files

- `MICROSClientControls.dll` contains six WinForms wrappers: `MButton`, `MComboBox`, `MDataGrid`,
  `MLabel`, `MRadioButton`, `MTextBox`, plus `IMTranslatable`. They supply presentation/translation
  keys, not filter models, request builders or serializers.
- `iQueryPlugin2007.dll`: `iQueryPlugin2007.ThisAddIn.onClickEvent` creates
  `iQueryCOMObject.iQueryCOMClass`, invokes `createDialog`, then calls `AddResultsToExcel`.
  This is the Excel integration layer, not the native query builder.
- **`iQuery.dll`** contains `iQuery.MainForm.createQueryMetaData`, `addAdHocFilters`, `getSorts`,
  the metadata adapter and `com.micros.iquery.measures.*` selection panels.
- **`RestClient.dll`** contains the native request/filter/order models, enum definitions,
  JSON serialization and `Oracle.RA.Rest.IQueryApi.Execute` HTTP dispatch.
- `iQueryAddIn.exe` type inventory contains `Oracle.RA.OpenID.Process`/`Program`; it is not the
  discovered query-construction implementation. No authentication helper was executed.

All four investigated DLLs declare assembly version **20.2.0.184**. Evidence is tied to these supplied
binaries, not all Oracle/plugin versions. SHA-256:

| Assembly | SHA-256 |
|---|---|
| iQuery.dll | `f271d2c493f2eabc45a88aeffe8e38105ea449536f324c5442f056eef5dbc244` |
| RestClient.dll | `afdd92569cd43f594edd3036d79695a482678dba27adaa3c2197273830e7f07f` |
| MICROSClientControls.dll | `5bbd7bff546f5566ef42225bd7ebbe4a3d2864750fdb93c01b2765de9f6b9f2b` |
| iQueryPlugin2007.dll | `b0a681c543e2f9640cce403141167c3200fb92c7e09abd639bd0e4fdef8e1a6b` |

### Citation convention and evidence map

`IQ`, `RC`, `XL`, `CC` below refer to the full ILSpy C# outputs
`iQuery.decompiled.cs`, `RestClient.decompiled.cs`, `Plugin.decompiled.cs`,
`Controls.decompiled.cs` in the private investigation folder. Line numbers locate this investigation's
output; assembly + namespace/type + method/property is the durable citation if a decompiler changes
line layout. Outputs can be reproduced with `ilspycmd --disable-updatecheck <assembly>` redirected
inside that folder; this only decompiles, it does not run plugin code.

| Topic | Assembly/type/method | Private source anchor |
|---|---|---|
| Controls only | MICROSClientControls, `com.micros.common.components.*` | CC:24–327 |
| Excel launch and output | iQueryPlugin2007, `ThisAddIn.onClickEvent`, `AddResultsToExcel` | XL:91–210 |
| Native query builder | iQuery, `iQuery.MainForm.createQueryMetaData` | IQ:3206–3295 |
| Relational filters and sorts | same, `addAdHocFilters`, `getSorts` | IQ:3307–3376 |
| Operator display vs native tokens | same, constructor | IQ:1619–1643 |
| Column/filter/aggregate UI | same, `addColumns`, `hasAnyAggregates`, `createFilterPanels`, `createFilterString` | IQ:2977–3110,3561–3577 |
| Validation and subject-specific requirement | same, `validatePanels`, `checkCACustomer` | IQ:3161–3204,4745–4775 |
| Run vs save behavior | same, `btnRun_Click`, save branch, `getFilterForReportParam` | IQ:3297–3305,4643–4670,4681–4743 |
| State round trip | same, `getState`, `setState`, `selectColumn`, `saveFile` | IQ:3849–3869,3887–3896,3918–4007,4058–4078 |
| Metadata adaptation | iQuery, `iQuery.MetaData.getTypeAsInt`, `getMeasures`, `getColumns` | IQ:5123–5227 |
| Lookup-driven panel selection | iQuery, `com.micros.iquery.measures.FilterPanelFactory.CreateFilterPanel` | IQ:8409–8546 |
| Numeric lookup selections | iQuery, `CheckListBoxPanel.GetSelection/getSelectedKeys`, `LocationPanel` constructor | IQ:8339–8368,10572–10628 |
| Date/date-time | iQuery, `DatePanel`, `DateTimePanel`, `CalendarPanel.GetSelection` | IQ:7798–7811,8786–8949,8972–9123 |
| Fixed periods/hours | iQuery, `FixedPeriodPanel` constructor, `GetSelection`, `HasGroup` | IQ:9225–9255,9342–9348,9440–9467 |
| Postprocessing | iQuery, `com.micros.iquery.util.Util.formatDataTable`, conversion helpers | IQ:7261–7283,7546–7640 |
| Excel formats/headers | iQuery, `iQueryCOMObject.iQueryCOMClass.getHeader/getNumberFormat/getElementAt` | IQ:840–910 |
| HTTP routes, ID bearer, execute | RestClient, `Oracle.RA.Rest.IQueryApiUri`, `IQueryApi.ResetToken/Execute` | RC:46–246,329–339,435–442 |
| Actual POST JSON serializer | RestClient, `Oracle.RA.Rest.PostRequest.SerializeJsonIntoStream/CreateHttpContent` | RC:792–829 |
| Native models/state serializer | RestClient, `Oracle.RA.Rest.Report.QueryReport`, `ReportColumn`, `ReportFilterList`, `ReportOrder` | RC:835–961 |
| Filter models/parser | RestClient, `Oracle.RA.Rest.Report.Filters.*` | RC:964–1129 |
| Native enum names | RestClient, `Oracle.RA.Rest.Enums.ComparisonOperator/LogicalOperator/OrderDirection` | RC:1229–1250 |
| Metadata/aliases | RestClient, `Oracle.RA.Rest.Data.Column/MetadataVO/Subject` | RC:1494–1565 |

The comparison/direction enum fields were also checked in IL output; their names and integer backing
values are real metadata, not inferred from UI labels. Wire serialization uses names, not those integers.

## 1. Execution path and exact request envelope

The local UI path is:

`ThisAddIn.onClickEvent` → `iQueryCOMClass.createDialog` → `MainForm.btnRun_Click` →
`createQueryMetaData(..., reportParams:false)` → `ServiceController.executeQuery` → `IQueryApi.Execute`.

`IQueryApiUri.GetReportExecuteUriSegment` supplies **POST `/query-service/v1/reports/execute`**.
Metadata is GET `/query-service/v1/metadata`; version GET appends `/version`.
`IQueryApi.ResetToken` explicitly takes `id_token` for the Bearer header. It does not use the
access token as a fallback. The existing backend's ID-token-only query transport agrees with this.
`IQueryApi.Execute` sends the `QueryReport` object and deserializes the response as `List<object[]>`.
No company path segment is inserted into this query-service route.

The actual POST serializer, not just a saved-state helper, uses camelCase property naming,
`NullValueHandling.Ignore`, `StringEnumConverter`, compact UTF-8 without BOM and application/json.
Null properties are omitted; empty lists remain arrays; ordinary nonnullable zero-valued indices
are not omitted. `FilterConverter.CanWrite=false`: default model serialization writes the outbound
filters; the converter is for reading polymorphic state.

Illustrative native envelope with synthetic identifiers, **not a runnable dataset**:

```json
{
  "subjectName": "<metadata subject>",
  "columns": [{"name": "<selected column>", "index": 0}],
  "filters": [
    {"index": 0, "filters": []},
    {"index": 100, "filters": [
      {"filterName": "relationalFilter", "columnName": "<other column>",
       "index": 0, "logic": "AND", "comparison": "GREATER_THAN", "data": "12"}
    ]}
  ],
  "orders": [{"name": "<selected column>", "index": 0, "direction": "ASC"}]
}
```

The plugin always creates regular group index0, even if empty; the current backend may omit filters
entirely. This is a construction difference, not evidence that the backend's omission is invalid.
No dispatch or compatibility test was performed. Plugin HTTP timeout/error-body behavior is not a
recommended backend policy; retain bounded transport, sanitized failures and no automatic retry.

## 2. Columns, output order, aggregation and grouping

`createQueryMetaData` iterates the current column-table row order, includes checked rows, and assigns
`index=list.Count`: contiguous zero-based indices in selected-output order. Up/down buttons call
`moveRow`/`ColumnTable.swapRow`. Each native selection has only `name`, nullable `index`, optional
`aggregate`; **no alias, title, expression, output type, number format or computed-field property**.
The UI has one selection row per metadata column, not an evidenced facility for selecting the same
source column several times with different aggregates.

Aggregate options come from **root metadata aggregates intersected with each column's aggregate
allowlist**, compared case-insensitively (`hasAnyAggregates`, `ColumnVO.DoesSupportAggregate`,
`createFilterString`). The request emits the selected **root metadata spelling unchanged**, not a
hardcoded operation enum. This can carry names beyond sum/count/avg/min/max if supplied by metadata;
no additional supported names or server meanings are established by this binary alone.

The plugin allows the blank aggregate option. Its `setOperation` selection helper has an incidental
SUM-related default using the first aggregate slot. That UI behavior is not a provider requirement,
not proof that slot1 is always SUM, and must not become an automatic backend default.
Current backend lowercasing/five-operation restriction/explicit-aggregate policy are deliberate
application policies, not the complete plugin protocol.

**Do not equate `isMeasure` with a complete SQL measure/dimension model.** Here `getMeasures` selects
isMeasure=true columns for special lookup/date filter panels; `addColumns` places isMeasure=false
columns in Other filters. Aggregate availability is independently read from aggregate lists, not
inferred from numeric type or isMeasure alone. Hidden type7 columns are excluded from normal output
selection but may participate in the metadata-driven panel path.

No explicit `groupBy`, grouping sets, rollups, subtotal, HAVING, aggregate-filter target or filter-on-
aggregate property exists in the inspected request models/builder. Selecting dimensions together with
aggregates may imply server grouping, but **the actual grouping key and aggregation/filter evaluation
order are not implemented in this client and are unproven**. The hidden FixedPeriodPanel “Group by
hour” checkbox has a `HasGroup` accessor, but no call serializing it into `QueryReport` was found.
Other panel `isGroup()` methods concern filter-panel behavior, not a native GROUP BY declaration.

## 3. Filters: emitted shapes versus semantics

All filters inherit `filterName`, `columnName`, integer `index`, nullable `logic`.

| Native discriminator | Additional fields/value representation | Evidence strength |
|---|---|---|
| `stringFilter` | `filterItems`: string array | Model/parser; concrete `ICareProgramCodePanel.GetSelection` emits selected display names rather than numeric keys. Earlier RA source independently documents generic string membership. |
| `longFilter` | `filterItems`: Int64 JSON-number array | Concrete generic checklist and location/menu/RVC panels; target is the supplied metadata column, not inferred from a type called long. |
| `intFilter` | `filterItems`: Int32 array | Constants and `FilterConverter.ReadJson` support `SetFilter<int>`; no ordinary UI construction path found. |
| `doubleFilter` | `filterItems`: double array | Constants/parser support `SetFilter<double>`; no ordinary UI construction path found. Not evidence for generic numeric-range semantics. |
| `dateRangeFilter` | string `start`, `end` | Date/Calendar/TransactionDate panels emit `yyyy-MM-dd`. |
| `dateTimeRangeFilter` | string `start`, `end` | DateTimePanel emits `yyyy-MM-dd HH:mm:ss`, with a space and no zone/offset. |
| `fpRangeFilter` | string `start`, `end` | FixedPeriodPanel emits selected quarter-hour indices+1; concrete bounds1..96. Not a decimal/floating-point range. |
| `busHrRangeFilter` | string `start`, `end` | Same panel's hour branch emits indices0..23 and explicitly targets `busHour`. |
| `relationalFilter` | string enum `comparison`, optional string `data` | Concrete `MainForm.addAdHocFilters`; enum definitions and actual serializer verified. |

### Relational operations and input representation

Exact native comparison tokens are:

`EQUAL`, `NOT_EQUAL`, `GREATER_THAN`, `GREATER_THAN_EQ`, `LESS_THAN`, `LESS_THAN_EQ`,
`LIKE`, `IS_NULL`, `IS_NOT_NULL`.

Data is a **string even for numeric comparisons**. For IS_NULL/IS_NOT_NULL, the builder leaves Data
null, so `data` is omitted. It is not serialized as the string "null" or JSON null. No separate
negation/NOT, BETWEEN, IN comparison enum, regex or aggregate expression is present. Set filters
are separate discriminators.

The UI labels LIKE as “starts with”, but `addAdHocFilters` sends entered text without adding a wildcard.
The server's wildcard/escape/case/collation behavior is unknown. Do not advertise safe prefix/contains
semantics from that label alone. Numeric/date culture handling and duration text validation are UI
behavior, not a fully typed server contract. Empty numeric Other-filter data becomes "0"; empty
ordinary date data becomes "1900-01-01" and date text passes through `Util.ConvertDate`. These are
unsafe silent UI defaults to copy into a future explicit-input API.

Other-filter candidates are !isMeasure; `addAdHocFilters` additionally skips `ColumnVO.ID != null`.
This is evidence of the plugin's candidate policy, **not** proof Oracle forbids every other relational
target or permits comparisons on every candidate type. No generic HAVING builder was found.

### Boolean groups and indices

- Regular panel filters: group index0, sequential filter indices starting0; normally omit logic.
- Other/ad-hoc filters: group **index100**; seven UI slots. Each included filter's index is the
  **slot index**, so holes are possible; logic explicitly AND or OR from that slot's radio buttons.
- Columns and sorts use their own independent contiguous index sequences, not filter indices.
- `ReportFilterList` has only index and filters; no group-level logic, parentheses or nested children.

This proves a flat group/token representation. It does **not** establish whether a logic token joins
its preceding/following neighbor, first-token behavior, precedence for mixed AND/OR, combination
between groups0/100, omitted-logic defaults or whether group100 has special server meaning. No
server evaluator is supplied. Do not expose a general nested Boolean tree or flatten user parentheses
into this structure without further evidence. Seven filters/three sorts are UI capacities, not verified
Oracle limits. Current backend16-filter policy is separate.

## 4. Metadata, lookup selections and temporal semantics

`RestClient.Data.Column` contains Type/Format/Name/Lookup/IsMeasure/Aggregates/TransKey. Subject has
ID/Name/Copies/Columns/permissions. Metadata has version/iQueryVersion/transPrefix/aggregates/subjects/
allSubjectAreaAailable. No generic operator list, required-filter schema, paging capability or sortability
flag is modeled. Unknown provider fields may exist; this client does not make them executable authority.
`MetadataVO.normalize` copies columns by first case-insensitive subject-name match in one pass; keep
the backend's stronger ambiguity/cycle/missing-copy defenses.

### Concrete lookup bindings

`FilterPanelFactory` switches on the uppercase **lookup string**, not simply the metadata type:

| Lookup | Constructed panel and actual selection |
|---|---|
| `LOC.NAME` | LocationPanel → `IQueryApi.GetLocations` → `/query-service/v1/locations`, `Lookup<long>.ID` → `longFilter` on the passed metadata column. |
| `RVC.NAME`, `MENU.NAME`, `FAM.GRP`, `MAJ.GRP`, `ORDER.NAME`, `ORDER.CHANNEL.NAME` | Corresponding checklist panels → fixed revenuecenters/menuitems/familygroups/majorgroups/ordertypes/orderchannels endpoints, numeric lookup IDs. |
| `BUS.DATE` | CalendarPanel if ColumnVO.Cardinality>0, otherwise DatePanel. The inspected `MetaData.getColumns` does not populate Cardinality from provider metadata, so this branch does not establish discoverable date-cardinality requirements. |
| `OPT.BUS.DATE` | DatePanel.setOptional, or subject/column-specific TransactionDatePanel.setOptional. |
| `BUS.TIME` | DateTimePanel, unzoned date-time bounds. |
| `BUS.HOUR`, `FX.PRD` | FixedPeriodPanel with separate quarter-hour/hour modes. |
| `CAT.GRP...` | CategoryGroupPanel, category lookup for the subject, selected numeric IDs through longFilter. |

Additional explicit gift/loyalty/finance lookup switches exist in the factory (IQ:8476–8543), using
fixed `LookupCategory` values, not arbitrary caller-provided URLs. `Lookup<T>.ParseLookup` reads an
`items` envelope with ID/name entries. Numeric location ID is **not** a string locNum business code or
a display name. This establishes a defensible route for specific lookup-bound ID selections; it still
does not justify longFilter for every metadata.integer or a metadata type literal `long`.

Exceptions matter: `ICareProgramCodePanel` uses selected names in stringFilter despite loading numeric
lookup entries (IQ:10355–10438). `CustomersInRadiusPanel.GetSelection` unusually sends two **strings**
through a discriminator named longFilter (IQ:8722–8744). Thus neither a lookup's existence nor the
filter discriminator alone proves universal ID/value conversion. Do not generalize that special case.

### Date/time, periods and requiredness

- DatePanel defaults to yesterday and normally cannot select All; optional lookup makes All visible
  and selected, causing HasSelection=false. Date validation disallows reversed/future days in the UI.
- CalendarPanel defaults today and applies its local calendar-selection constraints. These are UI
  defaults, not evidence every dataset requires the same date policy.
- DateTimePanel combines separate date/time controls, emitting seconds without timezone. End control
  defaults23:59:59, start00:00:00. Neither timezone nor server end-bound inclusivity is established.
- FixedPeriodPanel builds96 quarter-hour choices (display starts00:00,00:15,...; displayed ends :14/:29/
  :44/:59), emits string bounds1..96 and defaults the full range. Business-hour mode emits0..23.
  This proves partial-period selection construction and units in this UI, not current server boundary,
  business-day rollover/DST semantics or a rule pairing every period column with a particular date.
  The hour branch's hardcoded `busHour` requires extra care before a generic public mapping.
- `validatePanels` invokes each instantiated panel's validators. `checkCACustomer` additionally requires
  a selection on firstTransBusDate or lastTransBusDate for one named customer-summary subject.
  These are concrete application-requiredness rules, not a generic provider parameter-discovery API.
- The run builder includes selected/isGroup panels; it does not synthesize the separate CLI's
  transactional subject-name recipe. A metadata-driven UI can collect several date/period/location
  inputs, but that is not a universally sufficient execution plan or a provider permission grant.

## 5. Sorting and result shaping

`MainForm.getSorts` emits `orders:[{name,index,direction}]`, with direction **ASC/DESC**, contiguous
indices0..n-1, and selected-column names. UI has three chained sort slots, prevents duplicates, and
adds/removes candidates as columns are selected/deselected. No sort-by-arbitrary-expression,
aggregate-specific order expression, nullsFirst/nullsLast, collation, case policy or stable tie-breaker
is modeled. Server behavior for sorting an aggregated column is not proved.

No native aliases/output headings are sent. The plugin appends a localized aggregate description to
local `ColumnVO.DisplayName` and translates headers. Row arrays are positional; the caller's selected
columns/headers provide the output schema, not per-cell property names returned by Oracle.

### Oracle response versus Excel/postprocessing

`MainForm.btnRun_Click` calls `Util.formatDataTable` **after** execute returns. That code mutates row
values: null→DBNull, busHour/qtrHr→local display strings, certain temperature fields→a conversion
helper, date/date-time strings→current-culture display strings; failed date parsing becomes DBNull.
The temperature helper even returns its initialized zero for its US branch in this binary; it is not a
safe model for a new export transformation. These quirks reinforce that display behavior must not be
mistaken for native query semantics.

`iQueryCOMClass.getElementAt` returns strings/empty text. `getNumberFormat` returns Excel text,
integer, two-decimal or local date formats; even decimal4 columns use a two-decimal display format.
`ThisAddIn.AddResultsToExcel` applies NumberFormat/NumberFormatLocal, translated headers and
Excel date corrections after populating the worksheet. Those are **not request-side rounding,
output-type coercion, aliases, timezone conversion or null-replacement capabilities**.

A future export should preserve raw response types/nulls/precision until explicitly configured
postprocessing. Output aliases, culture-invariant numeric/date formatting, unit conversions,
column duplication/reordering, destination null policy and computed values belong to a separate
backend transformation contract unless a new Oracle-side capability is independently established.
Silent invalid-date→null conversion and culture-dependent stringification should not be copied.

## 6. Serialization, saved definitions and round-trip limitations

`QueryReport.SerializeJson` and `ParseState` use camelCase/null omission/string enums; ParseState
also registers `FilterConverter` to reconstruct known concrete filter types. The converter recognizes
all nine discriminators above, accepts a legacy `filter` wrapper, and returns null for an unknown name.
That is not permission to accept arbitrary native JSON publicly or safely ignore unknown filters.

`MainForm.getState` embeds serialized query JSON alongside program/metadata-version and subject
state. Local file save uses `createQueryMetaData(...,reportParams:false)`. Server-report save uses
`reportParams:true` and can replace non-date applet filters with a relational GREATER_THAN sentinel
against int.MinValue, intended for the report-parameter path. **That saved report query is not
necessarily the exact executed selection.** Never persist such sentinel substitution as a faithful
export query or silently substitute it for explicit user choices.

UI `setState` is not a guaranteed lossless arbitrary-query round trip:

- It resolves panels by column, restores values via comma-delimited GetValuesAsString/setKeys,
  rebuilds relational slots and sort slots, then later regenerates indices/groups.
- `selectColumn` finds names/aggregates but does not apply ReportColumn.Index or reorder the table.
  Stored requested column order is not demonstrated to survive a UI reload.
- It does not reconstruct arbitrary nested groups or retain unknown operators, and fixed UI capacities
  constrain restoration. Fixed-period GetSelection versus legacy setKeys indexing also differs.

A future export definition therefore needs its own versioned, typed, validated friendly query spec;
plugin saved state should be treated as evidence, not an export storage format or losslessness claim.
No customer saved-query file was opened to reach these conclusions.

## 7. Query-capability matrix

“Client-built” means this inspected plugin constructs it; “model-only” means DTO/parser evidence.
Neither means newly live-verified backend support.

| Capability | Plugin evidence | Current dataset API | Oracle-side uncertainty / implication |
|---|---|---|---|
| Ordered explicit column selection | Client-built; indices0-based | Supported,1..64 unique names | Result width checked; semantic completeness unproved. |
| Metadata-approved aggregates | Client-built; root spelling, blank allowed | sum/count/avg/min/max allowlist intersection, lowercase; conservative omission policy | No grouping/null/count-distinct semantics established. |
| String membership | Client-built special path; generic support also documented by RA source | stringIn on exact string | No general lookup-name coercion. |
| Lookup numeric-ID membership | Client-built explicit lookup bindings | longIn always unsupported422 | Binding/options authority required; not generic integer membership. |
| Int/double membership | Model-only parser support | Unsupported | Native DTO alone insufficient for broad type mapping. |
| Date-only ranges | Client-built | dateRange on exact date | Bounds/timezone/business calendar not live-proven. |
| Date-time ranges | Client-built via BUS.TIME | Unsupported | Explicit unzoned format; zone/inclusivity unknown. |
| Fixed-period/business-hour ranges | Client-built via lookup panel | Unsupported | Verified UI units; not arbitrary numeric ranges or date dependencies. |
| Relational equality/inequalities | Client-built Other filters | Unsupported | String data; candidate/type/locale behavior needs constrained policy. |
| Null tests | Client-built, data omitted | Unsupported | Server target/aggregation stage unknown. |
| LIKE | Client-built, labeled starts-with | Unsupported | Wildcard/escape/case semantics unknown. |
| AND/OR flat tokens/groups | Client-built | No caller Boolean grammar | Precedence/defaults/group combination unknown; no nested tree proof. |
| Ordered sorting | Client-built3 slots; ASC/DESC | Unsupported | Null/tie/aggregate-sort semantics unknown;3 not a native limit. |
| Explicit GROUP BY / HAVING | No request property/builder found | Unsupported | Do not invent SQL grouping/HAVING. |
| Aliases/computed columns/output formatting | No native builder; local Excel transformations | Unsupported as query features | Separate explicit postprocessing. |
| DISTINCT/top/limit/offset/paging/continuation | No query fields or execute-loop construction found | Unsupported | Whole list materialized; completeness/native caps unknown. |
| Cross-subject joins/subqueries/unions | No request model/builder found | Unsupported | One subjectName; lookup is not join syntax. |
| Output null policy/rounding | Local display conversion/formatting only | Raw typed rows | Provider aggregate/null behavior unproved. |
| Required-parameter discovery | UI lookup rules and one named subject check | No generic discovery | Provider requiredness stays unknown unless separately established. |

Negative findings apply to the inspected client, not a declaration that Oracle has no other features.
`BaseRequest.QueryParameters` exists generically, but `IQueryApi.Execute` sets none; it is not paging
evidence. The response is one list of row arrays without a continuation/total-count contract. Excel
row count and returned200 do not prove all matching rows were delivered.

## 8. Comparison with earlier research and current planner

`docs/DATASET-PARAMETER-RESEARCH.md` remains the record of the **other RA project's** narrower source
coverage. Its lack of relational/order/Boolean syntax is not a statement that the plugin lacks them.
This new independent binary inspection supplies exact order fields/enums, relational filter tokens,
explicit logic, lookup bindings, period units and date-time format that the CLI did not establish.
It does **not** resolve provider Boolean/grouping semantics or turn CLI-required dates/location into
universal native requiredness. Earlier cautions about long-ID namespaces and fpRange meaning remain.

Current `src/backend/ExportPortal.Functions/QueryRunPlanning.cs:15–61,80–117` still accepts only
columns and optional filters: dateRange/stringIn are usable; longIn syntax is parsed but rejected by
planning; orders/Boolean/period/date-time/relational inputs are not accepted. No source was changed.
Keep the existing ID-token/scope/generation checks, native request bounds, one-dispatch/no-retry
uncertainty and strict row-width validation regardless of future feature expansion.

## 9. Future export-query-spec implications — recommendations only

The objective can be to push supported projection/filter/aggregate/sort work into Oracle so the result
is close to final output, then separately transform and deliver it. **No export definition storage,
scheduler, pipeline, destination or third-party push was implemented or authorized here.**

1. **Persist a versioned friendly query spec, not native JSON or plugin state.** Keep canonical dataset
   identity/binding, ordered exact metadata columns and explicit allowed aggregates. Resolve native
   subjectName/indices/discriminators internally when compiling a complete plan. Revalidate schema,
   scope, capability policy and connection authority at execution; saved metadata is not a grant.
2. **Add supported sorting as a distinct explicit extension.** A friendly ordered array with metadata
   column plus asc/desc can compile to proven native name/index/ASC|DESC. Initially restrict to selected
   columns, reject duplicates and bound length by application policy. Do not promise stable paging,
   null ordering or aggregate ordering before verification.
3. **Expose supported parameter capabilities separately from provider metadata.** Per-column
   parameterSupport can distinguish current backend operators, lookup binding/options availability,
   value format/units, source-only versus verified semantics and providerRequiredness=unknown.
   Report isMeasure/aggregates/lookup descriptively; do not relabel them as provider requiredness.
4. **Add explicit lookup-bound ID/date-time/period operators only with exact bindings.** Numeric IDs
   may be public canonical decimal strings to avoid JavaScript precision loss, then converted to Int64
   JSON numbers internally. No arbitrary lookup URLs or type-wide longIn inference. Require explicit
   bounds/units, never inject yesterday/1..96/1900-01-01/0 or silently choose busHour/date columns.
5. **Stage relational support conservatively.** Equality/ordered comparisons and null tests now have
   source-backed wire grammar, but need explicit metadata target/type/culture policy and tests first.
   Keep values typed publicly while converting to the verified native string form; omit data only for
   null tests. Do not expose LIKE prefix semantics or HAVING based on UI labels alone.
6. **Do not offer arbitrary Boolean composition yet.** Verify token direction, mixed precedence,
   omitted logic and group0/100 combination before introducing public OR/groups. Until then reject
   unsupported Boolean requests; do not silently flatten them or claim a default AND interpretation.
7. **Keep output transformation separate and explicit.** Store ordered output mappings/aliases,
   computed fields, null policy, precision/format/locale, unit/date transformations independently from
   Oracle selections. Output alias is not native name. Multiple outputs can reference one received
   column without inventing duplicate native selections. Fail explicitly on conversion errors rather
   than silently replacing invalid values with null or reusing Excel heuristics.
8. **Treat completeness and query recipes as unresolved execution planning constraints.** No verified
   paging/distinct/top protocol or generic transaction-requiredness model exists here. Future slicing
   is multiple independently receipted requests, not pagination or a retry of an unknown run. Do not
   export a result as complete merely because Oracle returned200. Larger native limits, semantic
   validation and destination behavior require separate decisions/evidence.

### Coverage and remaining evidence gaps

Covered: priority assembly roles and call chain; actual POST serializer/auth/route; column order;
aggregate choices and isMeasure usage; all modeled filter discriminators and concrete construction
paths; exact comparison/logic/sort enums; group/index shapes; temporal/lookup bindings; UI-requiredness;
query save/restore divergences; Excel-only formatting/null/value conversions; negative searches for
aliases/groupBy/HAVING/distinct/top/paging/computed fields; current planner/prior-research comparison.

Still unknown: live acceptance of any expanded feature on the current Oracle service, Boolean group
semantics, implicit aggregate grouping/HAVING/null behavior, LIKE escaping, timestamp timezone/bound
semantics, complete required-input recipes, server limits/completeness, sort ties/nulls and portability
across plugin/server versions. No builds/tests/live executions are claimed for this read-only research.
