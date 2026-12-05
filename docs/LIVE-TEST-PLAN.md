# Foundation acceptance plan

Do not expand features until these narrow milestones are verified.

1. Local tests and installed-package checks pass.
2. Authorized user configures an explicit RA environment/enterprise and logs in locally.
   Confirm company key, ID-token presence, expiry and no credential output.
3. Run `auth refresh` once while unexpired. Verify rotation persists and no password is needed.
   Do not repeatedly retry on an uncertain outcome or persistence failure.
4. Use `ra subjects list` and `ra subjects show` and select one or two actual subjects. Agree one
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

Status 2026-12-04, one MTE2 company, through the TypeScript CLI: steps 1 and 2 passed.
Step 3 passed before and after ID-token expiry, with no password; each refresh returned a
new refresh token and it was persisted. The ID token lasts 15 minutes; the refresh token's
lifetime is not known.
Step 4's metadata read passed through `ra subjects list` and `show`. Step 5 passed
through `ra subjects query` for daily totals, fixed-period totals, guest checks and
transaction details, with every filter class; see `SUBJECTS-NOTES.md`. The figures are
Oracle's and are not checked. Steps 6 and 7 wait for the report work (see REPORTS-NOTES.md).
Step 8 is not done.
Keep all live query files/results outside the repository; never commit credentials or tenant data.
