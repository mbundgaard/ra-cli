import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, tokens } from './helpers.mjs';
import { journalOf, readDefinition, readPart, receiptOf } from '../dist/check-detail.js';

// Part 2 of checks: one found check. Invented checks only.
const REPORTS = '/test-enterprise/reports/v1/reports';
const cells = (values, formats = {}, extra = {}) => ({ attr: { ...Object.fromEntries(values.map((value, index) => [`col-${index}`, value])),
  formatting: Object.fromEntries(Object.entries(formats).map(([index, dataType]) => [`col-${index}`, { dataType }])), ...extra } });
const grid = rows => ({ type: 3, typeProperty: 'grid', data: { rawData: rows } });
const table = (headings, rows) => ({ type: 3, typeProperty: 'table', data: { tableHeader: Object.fromEntries(headings.map((heading, index) => [`col-${index}`, heading])), rawData: rows } });
const title = values => ({ type: 4, typeProperty: 'dynamicTitle', data: { rawData: [cells(values)] } });
const reply = topics => ({ reportId: 1, reportName: 'Synthetic', searchParams: [], topicReport: topics });
const NONE = { reportMsg: 'No information is available for the selected range', code: 'QE020' };

// A fixed-width tape with trailing spaces and CR LF line ends, as Oracle sends it.
const TAPE_LINES = ['SYNTHETIC CAFE      ', '  1 Synthetic Soup  4.50', '                    ', 'TOTAL               4.50'];
const TAPE = TAPE_LINES.join('\r\n') + '\r\n';

const component = (id, componentTitle) => ({ componentId: id, componentTitle });
const definitions = {
  CheckDetail_RPTGRP: { report: { reportId: '119', reportTitle: 'Check Detail', reportComponents: [{ components: [component('801', 'Check Header'), component('802', 'Check Line Items'), component('803', null)] }] } },
  CheckJournalReport_RPTGRP: { report: { reportId: '118', reportTitle: 'Check Journal', reportComponents: [{ components: [component('811', 'Journal Details'), component('812', 'Journal Entries')] }] } },
  CheckCustomerView_RPTGRP: { report: { reportId: '117', reportTitle: 'Check View', reportComponents: [{ components: [component('821', 'Check')] }] } },
};
const parts = {
  801: reply([grid([
    cells(['Check Journal', 'View Journal'], {}, { drilldown: { 'col-1': {} } }),
    cells(['Check Number', '4021.0'], { 1: 'integer' }),
    cells(['Check Opened Date and Time', '2026-01-31 12:00:15.0'], { 1: 'date-time' }),
    cells(['Check Duration', '0.0033333333333333335'], { 1: 'hour-min-sec' }),
    cells(['Location', 'Synthetic Harbour'])])]),
  802: reply([table(['Count', 'Name', 'Amount'], [cells(['1', 'Synthetic Soup', '4.5']), { ...cells(['1', 'Synthetic Bread', '0']), children: [cells(['1', 'Synthetic Butter', '0'])] }])]),
  803: reply([]),
  811: reply([title(['Journal Details for Check', '4021.0']), grid([cells(['Check Employee', 'Synthetic Server'])])]),
  812: reply([table(['Journal Type', 'Journal Entry Information'], [cells(['Transaction', TAPE])])]),
  821: reply([title(['Check', '4021.0']), table([''], [cells([TAPE])])]),
};

async function server(t, override = () => undefined) {
  const runs = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const rest = req.url.slice(REPORTS.length + 1), send = value => res.end(JSON.stringify(value));
    if (req.method === 'GET' && definitions[rest]) return send(definitions[rest]);
    const run = /^generate\/(\d+)\/(\d+)$/.exec(rest);
    if (run && req.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      runs.push({ part: run[2], body });
      const replaced = override(run[2]);
      return send(replaced ?? parts[run[2]]);
    }
    res.writeHead(404); res.end('{"code":"SYNTHETIC_MISSING"}');
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, runs };
}
const REF = ['--location', '1001', '--date', '2026-01-31', '--check', '900000001'];
const BODY = { additionalParams: { busdate: '2026-01-31 00:00:00.0', locid: '1001', guestcheckid: '900000001' } };
const data = output => JSON.parse(output.stdout).data;

test('a check part is read into fields and rows, links left out, fixed-width text kept exactly', () => {
  assert.deepEqual(readDefinition(definitions.CheckDetail_RPTGRP, 'CheckDetail_RPTGRP').parts.map(part => part.id), ['801', '802', '803']);
  assert.throws(() => readDefinition({ report: {} }, 'CheckDetail_RPTGRP'), /unexpected form/);
  assert.deepEqual(readPart(parts[801], 'Check Header'), [{ title: 'Check Header', fields: {
    'Check Number': '4021', 'Check Opened Date and Time': '2026-01-31 12:00:15', 'Check Duration': '0:00:12', Location: 'Synthetic Harbour' } }]);
  assert.deepEqual(readPart(parts[802], 'Check Line Items')[0].rows, [
    { Count: '1', Name: 'Synthetic Soup', Amount: '4.5' }, { Count: '1', Name: 'Synthetic Bread', Amount: '0' }, { Count: '1', Name: 'Synthetic Butter', Amount: '0' }]);
  assert.deepEqual(readPart(parts[803], ''), []);
  // Check notes, a kind of content not seen yet: kept as lines, not dropped.
  assert.deepEqual(readPart(reply([{ type: 7, typeProperty: 'notes', data: { rawData: [cells(['Synthetic note one']), cells(['Synthetic note\r\ntwo lines\r\n'])] } }]), 'Check Information'),
    [{ title: 'Check Information', lines: ['Synthetic note one', 'Synthetic note', 'two lines'] }]);
  assert.deepEqual(readPart(reply([table(['Adjustment Type', 'Name'], [cells([' ', 'Synthetic Soup'])])]), 'x')[0].rows, [{ 'Adjustment Type': '', Name: 'Synthetic Soup' }]);
  assert.deepEqual(readPart(NONE, 'Check Header'), [{ title: 'Check Header', message: NONE.reportMsg, code: 'QE020' }]);
  assert.deepEqual(journalOf([...readPart(parts[811], 'Journal Details'), ...readPart(parts[812], 'Journal Entries')]),
    { fields: { 'Check Employee': 'Synthetic Server' }, entries: [{ type: 'Transaction', lines: TAPE_LINES }] });
  assert.deepEqual(receiptOf(readPart(parts[821], 'Check')), { title: 'Check 4021', lines: TAPE_LINES });
  assert.throws(() => receiptOf(readPart(parts[801], 'Check')), /without its text/);
});

test('checks show, journal and receipt print a check as data, running every part with the three values', async t => {
  const s = await server(t);
  const show = await s.run(['checks', 'show', ...REF, '--quiet']);
  assert.equal(show.code, 0, show.stderr);
  const shown = data(show);
  assert.deepEqual(shown.check, { location: '1001', date: '2026-01-31', check: '900000001' });
  assert.equal(shown.title, 'Check Detail');
  assert.deepEqual(shown.sections.map(section => section.title), ['Check Header', 'Check Line Items']);
  assert.equal(shown.sections[0].fields['Check Number'], '4021');
  assert.deepEqual(s.runs.map(run => run.part), ['801', '802', '803']);
  for (const run of s.runs) assert.deepEqual(run.body, BODY);
  const journal = await s.run(['checks', 'journal', ...REF, '--quiet']);
  assert.equal(journal.code, 0, journal.stderr);
  assert.deepEqual(data(journal).entries, [{ type: 'Transaction', lines: TAPE_LINES }]);
  assert.deepEqual(data(journal).fields, { 'Check Employee': 'Synthetic Server' });
  const receipt = await s.run(['checks', 'receipt', ...REF, '--quiet']);
  assert.equal(receipt.code, 0, receipt.stderr);
  assert.deepEqual(data(receipt).lines, TAPE_LINES);
});

test('show refuses a check that does not exist after the first part, never an empty success', async t => {
  const s = await server(t, () => NONE);
  const show = await s.run(['checks', 'show', ...REF]);
  assert.equal(show.code, 6); assert.equal(show.stdout, '');
  assert.match(show.stderr, /No check 900000001 at location 1001 on business date 2026-01-31/);
  assert.deepEqual(s.runs.map(run => run.part), ['801']);
  const missing = await s.run(['checks', 'receipt', '--location', '1001', '--date', '2026-01-31']);
  assert.equal(missing.code, 6); assert.match(missing.stderr, /--location, --date and --check/);
  const wrongDate = await s.run(['checks', 'journal', '--location', '1001', '--date', '31-01-2026', '--check', '9']);
  assert.equal(wrongDate.code, 6);
  assert.deepEqual(s.runs.map(run => run.part), ['801']);
});

test('a check without a stored receipt or journal is not called missing: found false, exit 0', async t => {
  // As seen on a second company: show reads the check, the receipt part answers no information.
  const s = await server(t, part => part === '821' || part === '811' ? NONE : undefined);
  const show = await s.run(['checks', 'show', ...REF, '--quiet']);
  assert.equal(show.code, 0, show.stderr);
  const receipt = await s.run(['checks', 'receipt', ...REF]);
  assert.equal(receipt.code, 0, receipt.stderr);
  assert.deepEqual(data(receipt), { company: data(show).company, check: data(show).check, found: false,
    message: 'Oracle has no receipt for this check: either none is stored for it, or there is no such check. ra checks show with the same three values tells which.' });
  assert.match(receipt.stderr, /Oracle has no receipt for this check/);
  assert.doesNotMatch(receipt.stderr, /No check/);
  const journal = await s.run(['checks', 'journal', ...REF, '--quiet']);
  assert.equal(journal.code, 0, journal.stderr); assert.equal(journal.stderr, '');
  assert.equal(data(journal).found, false); assert.match(data(journal).message, /^Oracle has no journal for this check/);
  // Only the first part was asked for, each time: no second request to find out more.
  assert.deepEqual(s.runs.map(run => run.part), ['801', '802', '803', '821', '811']);
});

test('a part answered with another message is shown, and the exit says so', async t => {
  const s = await server(t, part => part === '802' ? { reportMsg: 'Database Query Error', code: 'QE019' } : undefined);
  const show = await s.run(['checks', 'show', ...REF, '--quiet']);
  assert.equal(show.code, 11);
  assert.deepEqual(data(show).sections[1], { title: 'Check Line Items', message: 'Database Query Error', code: 'QE019' });
});

test('a dry run of show names the requests and sends nothing', async t => {
  const s = await server(t);
  const dry = await s.run(['checks', 'show', ...REF, '--dry-run']);
  assert.equal(dry.code, 0, dry.stderr); assert.equal(s.calls.length, 0);
  assert.equal(new URL(data(dry).requests[0].url).pathname, `${REPORTS}/CheckDetail_RPTGRP`);
  assert.deepEqual(data(dry).requests[1].body, BODY);
});
