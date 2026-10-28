# Foundation acceptance plan

Do not expand features until these narrow milestones are verified.

1. Local tests and installed-package checks pass.
2. Authorized user configures an explicit RA environment/enterprise and logs in locally.
   Confirm company key, ID-token presence, expiry and no credential output.
3. Run `auth refresh` once while unexpired. Verify rotation persists and no password is needed.
   Do not repeatedly retry on an uncertain outcome or persistence failure.
4. Use `scripts/iquery-smoke.mjs metadata` and select one or two actual subjects. Agree one
   location and one business date. Construct query files from real metadata; transactional
   subjects can require open/close dates and quarter-hour constraints. Do not guess fields.
5. Execute each query once; confirm structure and business scope. Empty data is not populated
   data coverage. Do not claim numerical reconciliation.
6. Run `reports show` and `reports filters` for one known RA report.
7. Supply an exact, reviewed parameter file and generate one report section. No All locations
   or automatically expanded sections. Determine whether audit/performance metadata is required
   from actual evidence; do not silently add fabricated values.
8. Configure/select a second company only when authorized; verify state separation. Mock
   coverage of multi-company isolation is not permission to query other companies live.

Current live evidence is limited to the prior Python proof of iQuery report-list/metadata
and RA report-definition access. The TypeScript scaffold and renewal behavior are not live-verified.
Keep all live query files/results outside the repository; never commit credentials or tenant data.
