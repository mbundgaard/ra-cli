import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { summarizeSubjects, describeSubject } from '../dist/subjects.js';
import { parseNames, namesFor } from '../dist/subject-names.js';
import { FILTER_SYNTAX, OPERATORS, LOOKUP_KINDS, classify } from '../dist/filters.js';

// Synthetic metadata only. Deliberately unsorted, with a copy, an unresolvable copy,
// omitted columns, mixed-case lookups and fields the curated view must drop.
const metadata = { version: '1.00', aggregates: ['sum', 'count'], subjects: [
  { id: 7, name: 'Synthetic Checks', columns: [{ name: 'a', type: 'string', numericNullsAsEmpty: false }], permissions: ['x'] },
  { id: 2, name: 'Synthetic Totals (Copy)', copies: 'synthetic totals', permissions: ['x'] },
  { id: 1, name: 'Synthetic Totals', permissions: ['x'], columns: [
    { name: 'locName', type: 'string', lookup: 'LOC.NAME', isMeasure: true, numericNullsAsEmpty: false },
    { name: 'locNum', type: 'string', lookup: 'LOC.POS.REF', altFieldName: 'other', numericNullsAsEmpty: false },
    { name: 'busDate', type: 'date', lookup: 'bus.date', isMeasure: true },
    { name: 'financialWeek', type: 'string', lookup: 'FIN.WEEK' },
    { name: 'financialQuarter', type: 'string', lookup: 'FIN.QUARTER' },
    { name: 'financialYear', type: 'string' },
    { name: 'qtrHr', type: 'period-start', lookup: 'FX.PRD', format: 'FIXED_PRD', isMeasure: true },
    { name: 'hours', type: 'integer', format: 'hour-min-sec', transKey: 't', aggregates: ['COUNT', 'SUM', 'MAX'] },
    { name: 'partial', type: 'decimal2', aggregates: ['COUNT', 'MEDIAN'] },
    { name: 'foreign', type: 'decimal2', aggregates: ['MEDIAN'] },
  ] },
  { id: 9, name: 'Orphan Copy', copies: 'Missing Subject' },
] };
const columns = [
  { name: 'locName', type: 'string', filter: 'id', lookup: 'locations' },
  { name: 'locNum', type: 'string', filter: 'text' },
  { name: 'busDate', type: 'date', filter: 'businessDate' },
  { name: 'financialWeek', type: 'string', filter: 'text' },
  { name: 'qtrHr', type: 'period-start', filter: 'quarterHour', format: 'FIXED_PRD' },
  { name: 'hours', type: 'integer', filter: 'integer', format: 'hour-min-sec', aggregatable: true },
  { name: 'partial', type: 'decimal2', filter: 'decimal', aggregates: ['count'] },
  { name: 'foreign', type: 'decimal2', filter: 'decimal' },
];
const omitted = ['financialQuarter', 'financialYear'];
const legend = names => Object.fromEntries(names.map(name => [name, FILTER_SYNTAX[name]]));
const filters = legend(['businessDate', 'quarterHour', 'id', 'text', 'integer', 'decimal']);
const requires = ['busDate range'];
const summary = [
  { id: 1, name: 'Synthetic Totals', columns: 8 },
  { id: 2, name: 'Synthetic Totals (Copy)', columns: 8, copyOf: 'synthetic totals' },
  { id: 7, name: 'Synthetic Checks', columns: 1 },
  { id: 9, name: 'Orphan Copy', columns: null, copyOf: 'Missing Subject' },
];
// Synthetic display names in the report builder's shape, with fields RaCli ignores.
const names = { count: 3, items: [
  { subjectAreaId: 1, subjectAreaName: 'Synthetic Totals Shown', subjectAreaAlias: 'Synthetic Totals', dataPermissionsRequired: ['x'], columns: [
    { columnId: 10, columnAlias: 'locName', columnName: 'Synthetic Location', columnDataType: 'string', transKey: null, parameter: true, aggregate: false },
    { columnId: 11, columnAlias: 'hours', columnName: ' Synthetic Hours ', transKey: 't' },
    { columnId: 12, columnAlias: 'partial', columnName: null },
    { columnId: 13, columnAlias: 'financialYear', columnName: 'Synthetic Year' }] },
  { subjectAreaId: 2, subjectAreaName: 'Synthetic Totals (Copy)', subjectAreaAlias: 'Synthetic Totals (Copy)', columns: [{ columnAlias: 'locName', columnName: 'Synthetic Copy Location' }] },
  { subjectAreaId: 7, subjectAreaName: 'Something Else', subjectAreaAlias: 'Something Else', columns: [{ columnAlias: 'a', columnName: 'Synthetic A' }] },
] };
async function withTokens(t, handler) {
  const s = await setup(t, handler);
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return s;
}

test('subjects summary orders by ID, counts usable columns and resolves only unambiguous copies', () => {
  assert.deepEqual(summarizeSubjects(metadata), summary);
  const ambiguous = { subjects: [{ id: 1, name: 'Twin', columns: [] }, { id: 2, name: 'TWIN', columns: [] }, { id: 3, name: 'Copy', copies: 'twin' }] };
  assert.equal(summarizeSubjects(ambiguous)[2].columns, null);
  const column = { name: 'a', type: 'string' };
  for (const bad of [null, [], {}, { subjects: {} }, { subjects: [null] }, { subjects: [{ id: '1', name: 'x' }] },
    { subjects: [{ id: 1, name: ' ' }] }, { subjects: [{ id: 1, name: 'x', columns: {} }] }, { subjects: [{ id: 1, name: 'x', copies: 5 }] },
    { subjects: [], aggregates: 'sum' }, { subjects: [], aggregates: [1] },
    ...[{}, null, { ...column, name: '' }, { name: 'a' }, { ...column, lookup: 5 }, { ...column, format: '' }, { ...column, aggregates: 'SUM' }, { ...column, aggregates: [1] }]
      .map(broken => ({ subjects: [{ id: 1, name: 'x', columns: [broken] }] }))]) {
    assert.throws(() => summarizeSubjects(bad), /unexpected shape/);
  }
});

test('each column gets one filter class from Oracle\'s flag, lookup key and type, or none', () => {
  const flagged = (type, lookup) => classify({ type, lookup, flagged: true }), plain = (type, lookup) => classify({ type, lookup, flagged: false });
  // Flagged columns take only their own control's filter.
  assert.deepEqual(flagged('date', 'BUS.DATE'), { filter: 'businessDate' });
  assert.deepEqual(flagged('date', 'opt.bus.date'), { filter: 'businessDate' });
  assert.deepEqual(flagged('period-start', 'FX.PRD'), { filter: 'quarterHour' });
  assert.deepEqual(flagged('integer', 'FX.PRD'), { filter: 'quarterHour' });
  assert.deepEqual(flagged('bus-hour', 'BUS.HR'), { filter: 'businessHour' });
  assert.deepEqual(flagged('bus-hour', 'BUS.HOUR'), { filter: 'businessHour' });
  for (const [key, list] of [['LOC.NAME', 'locations'], ['RVC.NAME', 'revenuecenters'], ['MENU.NAME', 'menuitems'], ['FAM.GRP', 'familygroups'],
    ['MAJ.GRP', 'majorgroups'], ['ORDER.NAME', 'ordertypes'], ['ORDER.CHANNEL.NAME', 'orderchannels']]) {
    assert.deepEqual(flagged('string', key), { filter: 'id', lookup: list }); assert.ok(LOOKUP_KINDS.includes(list));
  }
  for (const [type, key] of [['string', 'CAT.GRP1'], ['string', undefined], ['date', undefined], ['integer', 'UNKNOWN.KEY']]) assert.deepEqual(flagged(type, key), {});
  // Unflagged columns are filtered by type, whatever their lookup key.
  assert.deepEqual(plain('string', 'MENU.NAME'), { filter: 'text' });
  assert.deepEqual(plain('string', 'LOC.NAME'), { filter: 'text' });
  assert.deepEqual(plain('integer', 'MAJ.GRP.POS.REF'), { filter: 'integer' });
  assert.deepEqual(plain('decimal2'), { filter: 'decimal' }); assert.deepEqual(plain('decimal4'), { filter: 'decimal' });
  assert.deepEqual(plain('date'), { filter: 'date' }); assert.deepEqual(plain('date', 'LOC.OPEN.DATE'), {});
  assert.deepEqual(plain('date-time'), { filter: 'dateTime' });
  for (const type of ['period-start', 'bus-hour', 'future-type']) assert.deepEqual(plain(type), {});
  assert.deepEqual(Object.keys(OPERATORS).sort(), Object.keys(FILTER_SYNTAX).sort());
});

test('subject detail is curated: filters, formats and aggregates kept; omitted columns only named', () => {
  assert.deepEqual(describeSubject(metadata, 1), { id: 1, name: 'Synthetic Totals', requires, aggregates: ['sum', 'count'], columns, omitted, filters });
  assert.deepEqual(describeSubject(metadata, 2), { id: 2, name: 'Synthetic Totals (Copy)', copyOf: 'synthetic totals', requires, aggregates: ['sum', 'count'], columns, omitted, filters });
  assert.deepEqual(describeSubject(metadata, 7), { id: 7, name: 'Synthetic Checks', aggregates: ['sum', 'count'], columns: [{ name: 'a', type: 'string', filter: 'text' }], filters: legend(['text']) });
  assert.deepEqual(describeSubject({ subjects: [{ id: 1, name: 'x', columns: [{ name: 'n', type: 'integer', aggregates: ['SUM'] }, { name: 'p', type: 'period-start' }] }] }, 1),
    { id: 1, name: 'x', aggregates: [], columns: [{ name: 'n', type: 'integer', filter: 'integer' }, { name: 'p', type: 'period-start' }], filters: legend(['integer']) });
  assert.throws(() => describeSubject({ subjects: [{ id: 1, name: 'x', columns: [{ name: 'n', type: 'integer', isMeasure: 'yes' }] }] }, 1), /unexpected shape/);
  assert.throws(() => describeSubject(metadata, 9), /copy source cannot be resolved/);
  assert.throws(() => describeSubject(metadata, 5), /not in the metadata/);
  assert.throws(() => describeSubject({ subjects: [{ id: 1, name: 'a', columns: [] }, { id: 1, name: 'b', columns: [] }] }, 1), /unexpected shape/);
});

test('display names are read strictly and matched by subject ID and name', () => {
  const index = parseNames(names);
  assert.deepEqual([...index.keys()], [1, 2, 7]);
  assert.equal(namesFor(index, 1, 'synthetic totals').displayName, 'Synthetic Totals Shown'); // By alias, case aside.
  assert.deepEqual([...namesFor(index, 1, 'Synthetic Totals Shown').columns], [['locName', 'Synthetic Location'], ['hours', 'Synthetic Hours'], ['financialYear', 'Synthetic Year']]);
  assert.equal(namesFor(index, 7, 'Synthetic Checks'), undefined); // Same ID, other subject: no names.
  assert.equal(namesFor(index, 9, 'Orphan Copy'), undefined); assert.equal(namesFor(undefined, 1, 'Synthetic Totals'), undefined);
  // Two different names for one column in one subject area: neither is used.
  const twice = parseNames({ items: [{ subjectAreaId: 1, subjectAreaName: 'x', columns: [{ columnAlias: 'a', columnName: 'A' }, { columnAlias: 'a', columnName: 'B' }, { columnAlias: 'b', columnName: 'C' }, { columnAlias: 'b', columnName: 'C' }] }] });
  assert.deepEqual([...twice.get(1).columns], [['b', 'C']]);
  for (const bad of [null, [], {}, { items: {} }, { items: [null] }, { items: [{ subjectAreaId: '1', subjectAreaName: 'x', columns: [] }] },
    { items: [{ subjectAreaId: 1, subjectAreaName: ' ', columns: [] }] }, { items: [{ subjectAreaId: 1, subjectAreaName: 'x' }] },
    { items: [{ subjectAreaId: 1, subjectAreaName: 'x', subjectAreaAlias: 5, columns: [] }] },
    { items: [{ subjectAreaId: 1, subjectAreaName: 'x', columns: [] }, { subjectAreaId: 1, subjectAreaName: 'y', columns: [] }] },
    ...[null, {}, { columnAlias: '' }, { columnAlias: 'a', columnName: 5 }].map(column => ({ items: [{ subjectAreaId: 1, subjectAreaName: 'x', columns: [column] }] }))]) {
    assert.throws(() => parseNames(bad), /unexpected shape/);
  }
});

test('subject detail carries the display names where Oracle gives them, and nothing else changes', () => {
  const index = parseNames(names), plain = describeSubject(metadata, 1), named = describeSubject(metadata, 1, index);
  assert.equal(named.displayName, 'Synthetic Totals Shown');
  assert.deepEqual(named.columns.map(column => column.displayName), ['Synthetic Location', undefined, undefined, undefined, undefined, 'Synthetic Hours', undefined, undefined]);
  assert.deepEqual(named.columns.map(({ displayName, ...rest }) => rest), plain.columns); // Same columns, same order.
  assert.deepEqual(Object.keys(named.columns[0]), ['name', 'displayName', 'type', 'filter', 'lookup']);
  assert.deepEqual({ ...named, displayName: undefined, columns: plain.columns }, { ...plain, displayName: undefined });
  // A copy uses its own subject area's names; the same name is not repeated as a display name.
  const copy = describeSubject(metadata, 2, index);
  assert.equal(copy.displayName, undefined); assert.equal(copy.columns[0].displayName, 'Synthetic Copy Location');
  assert.deepEqual(describeSubject(metadata, 7, index), describeSubject(metadata, 7)); // ID 7 names another subject.
});

test('subjects show prints one column per line from one metadata read and one names read; bad IDs stay offline', async t => {
  const s = await withTokens(t, (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.headers.authorization, 'Bearer synthetic-id');
    res.end(JSON.stringify(req.url.endsWith('/selfServiceReports/subjectAreas') ? names : metadata));
  });
  const result = await s.run(['subjects', 'show', '2']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(s.calls, ['/query-service/v1/metadata', '/test-enterprise/reports/v1/selfServiceReports/subjectAreas']);
  assert.match(result.stderr, /\[ra subjects show\] HTTP 200\n\[ra subjects show names\] HTTP 200/);
  const output = JSON.parse(result.stdout);
  assert.equal(output.ok, true); assert.equal(output.command, 'subjects show');
  assert.match(output.data.company, /^test-enterprise@/); assert.equal(output.data.metadata.from, 'oracle'); assert.equal(output.data.names.from, 'oracle');
  assert.deepEqual(output.data.subject, describeSubject(metadata, 2, parseNames(names)));
  assert.equal(output.data.guidance.length, 5);
  assert.match(output.data.guidance[0], /start with a few/); assert.match(output.data.guidance[2], /name:sum/);
  const lines = result.stdout.split('\n');
  assert.ok(lines.includes('        { "name": "locName", "displayName": "Synthetic Copy Location", "type": "string", "filter": "id", "lookup": "locations" },'));
  assert.ok(lines.includes('        { "name": "locNum", "type": "string", "filter": "text" },'));
  assert.ok(lines.includes('        { "name": "partial", "type": "decimal2", "filter": "decimal", "aggregates": [ "count" ] },'));
  assert.ok(lines.includes('      "requires": [ "busDate range" ],'));
  assert.ok(lines.includes('      "aggregates": [ "sum", "count" ],'));
  assert.ok(lines.includes('      "omitted": [ "financialQuarter", "financialYear" ],'));
  assert.ok(lines.some(line => line.startsWith('        "businessDate": "range <yyyy-MM-dd>')));
  assert.doesNotMatch(result.stdout, /isMeasure|numericNullsAsEmpty|transKey|altFieldName|permissions|LOC\.|FIN\./);
  const missing = await s.run(['subjects', 'show', '5']);
  assert.equal(missing.code, 6); assert.equal(missing.stdout, '');
  for (const bad of ['0', '-1', '1.5', 'abc', '01']) assert.equal((await s.run(['subjects', 'show', bad])).code, 6);
  assert.equal((await s.run(['subjects', 'show', '2', '--dry-run'])).code, 0);
  assert.equal(s.calls.length, 2); // One read each; the unknown ID was answered from the saved metadata.
});

test('subjects list reads metadata once with the bearer only and prints one subject per line', async t => {
  const s = await withTokens(t, (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.headers.authorization, 'Bearer synthetic-id');
    assert.equal(req.headers.cookie, undefined);
    res.end(JSON.stringify(metadata));
  });
  const result = await s.run(['subjects', 'list']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(s.calls, ['/query-service/v1/metadata']);
  assert.match(result.stderr, /\[ra subjects list\] HTTP 200/);
  const output = JSON.parse(result.stdout);
  assert.equal(output.ok, true); assert.equal(output.command, 'subjects list');
  assert.equal(output.data.count, 4); assert.deepEqual(output.data.subjects, summary);
  assert.match(output.data.company, /^test-enterprise@/);
  assert.ok(result.stdout.split('\n').includes('      { "id": 9, "name": "Orphan Copy", "columns": null, "copyOf": "Missing Subject" }'));
  assert.equal((await s.run(['subjects', 'list', '--quiet'])).stderr, '');
});

test('subjects list --raw delivers the metadata bytes verbatim', async t => {
  const raw = '{ "subjects":[ {"id":9007199254740993,"name":"Synthetic"} ] }\r\n';
  const s = await withTokens(t, (_req, res) => { res.end(raw); });
  const result = await s.run(['subjects', 'list', '--raw']);
  assert.equal(result.code, 0, result.stderr); assert.equal(result.stdout, raw);
});

test('subjects list dry run is offline', async t => {
  const s = await withTokens(t);
  const result = await s.run(['subjects', 'list', '--dry-run']);
  assert.equal(result.code, 0, result.stderr); assert.equal(s.calls.length, 0);
  const data = JSON.parse(result.stdout).data;
  assert.equal(data.networkSent, false); assert.equal(data.metadata, 'would be fetched from Oracle');
  assert.equal(data.requests.length, 1); assert.equal(data.requests[0].method, 'GET');
  assert.ok(data.requests[0].url.endsWith('/query-service/v1/metadata'));
});

test('subjects list keeps Oracle errors verbatim and withholds unusable bodies', async t => {
  let reply;
  const s = await withTokens(t, (_req, res) => { res.writeHead(reply.status); res.end(reply.body); });
  const before = await fs.readFile(s.store.file, 'utf8');
  reply = { status: 403, body: '{ "code":"SYNTHETIC_DENIED" }\n' };
  let result = await s.run(['subjects', 'list']);
  assert.equal(result.code, 11); assert.equal(result.stdout, reply.body);
  reply = { status: 401, body: 'denied' };
  result = await s.run(['subjects', 'list']);
  assert.equal(result.code, 9); assert.equal(result.stdout, 'denied');
  for (const body of ['private-not-json', '{"subjects":"private-shape"}']) {
    reply = { status: 200, body };
    result = await s.run(['subjects', 'list']);
    assert.equal(result.code, 11); assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /private/);
  }
  assert.equal(s.calls.length, 4); // One request per command: no retries.
  assert.equal(await fs.readFile(s.store.file, 'utf8'), before);
});

test('subjects lookup delivers one fixed list verbatim; unknown lists stay offline', async t => {
  const raw = '{"items":[{"id":9007199254740993,"name":"Synthetic A"},{"id":2,"name":"Synthetic B"}],"count":2}';
  const s = await withTokens(t, (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.headers.authorization, 'Bearer synthetic-id');
    res.end(raw);
  });
  for (const list of LOOKUP_KINDS) {
    const result = await s.run(['subjects', 'lookup', list]);
    assert.equal(result.code, 0, result.stderr); assert.equal(result.stdout, raw);
  }
  assert.deepEqual(s.calls, LOOKUP_KINDS.map(list => `/query-service/v1/${list}`));
  for (const bad of ['metadata', 'reports/execute', '../x', 'Locations', '']) assert.equal((await s.run(['subjects', 'lookup', bad])).code, 6);
  const dry = await s.run(['subjects', 'lookup', 'menuitems', '--dry-run']);
  assert.equal(dry.code, 0); assert.ok(JSON.parse(dry.stdout).data.url.endsWith('/query-service/v1/menuitems'));
  assert.equal(s.calls.length, LOOKUP_KINDS.length);
});
