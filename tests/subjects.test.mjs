import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { summarizeSubjects, describeSubject } from '../dist/subjects.js';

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
    { name: 'qtrHr', type: 'period-start', lookup: 'FX.PRD', format: 'FIXED_PRD' },
    { name: 'hours', type: 'integer', format: 'hour-min-sec', transKey: 't', aggregates: ['COUNT', 'SUM', 'MAX'] },
    { name: 'partial', type: 'decimal2', aggregates: ['COUNT', 'MEDIAN'] },
    { name: 'foreign', type: 'decimal2', aggregates: ['MEDIAN'] },
  ] },
  { id: 9, name: 'Orphan Copy', copies: 'Missing Subject' },
] };
const columns = [
  { name: 'locName', type: 'string', role: 'location' },
  { name: 'locNum', type: 'string' },
  { name: 'busDate', type: 'date', role: 'businessDate' },
  { name: 'financialWeek', type: 'string' },
  { name: 'qtrHr', type: 'period-start', role: 'quarterHour', format: 'FIXED_PRD' },
  { name: 'hours', type: 'integer', format: 'hour-min-sec', aggregatable: true },
  { name: 'partial', type: 'decimal2', aggregates: ['count'] },
  { name: 'foreign', type: 'decimal2' },
];
const omitted = ['financialQuarter', 'financialYear'];
const summary = [
  { id: 1, name: 'Synthetic Totals', columns: 8 },
  { id: 2, name: 'Synthetic Totals (Copy)', columns: 8, copyOf: 'synthetic totals' },
  { id: 7, name: 'Synthetic Checks', columns: 1 },
  { id: 9, name: 'Orphan Copy', columns: null, copyOf: 'Missing Subject' },
];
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

test('subject detail is curated: roles, formats and aggregates kept; omitted columns only named', () => {
  assert.deepEqual(describeSubject(metadata, 1), { id: 1, name: 'Synthetic Totals', aggregates: ['sum', 'count'], columns, omitted });
  assert.deepEqual(describeSubject(metadata, 2), { id: 2, name: 'Synthetic Totals (Copy)', copyOf: 'synthetic totals', aggregates: ['sum', 'count'], columns, omitted });
  assert.deepEqual(describeSubject(metadata, 7), { id: 7, name: 'Synthetic Checks', aggregates: ['sum', 'count'], columns: [{ name: 'a', type: 'string' }] });
  assert.deepEqual(describeSubject({ subjects: [{ id: 1, name: 'x', columns: [{ name: 'n', type: 'integer', aggregates: ['SUM'] }] }] }, 1),
    { id: 1, name: 'x', aggregates: [], columns: [{ name: 'n', type: 'integer' }] });
  assert.throws(() => describeSubject(metadata, 9), /copy source cannot be resolved/);
  assert.throws(() => describeSubject(metadata, 5), /not in the metadata/);
  assert.throws(() => describeSubject({ subjects: [{ id: 1, name: 'a', columns: [] }, { id: 1, name: 'b', columns: [] }] }, 1), /unexpected shape/);
});

test('subjects show prints one column per line from a single metadata read; bad IDs stay offline', async t => {
  const s = await withTokens(t, (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.headers.authorization, 'Bearer synthetic-id');
    res.end(JSON.stringify(metadata));
  });
  const result = await s.run(['subjects', 'show', '2']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(s.calls, ['/query-service/v1/metadata']);
  const output = JSON.parse(result.stdout);
  assert.equal(output.ok, true); assert.equal(output.command, 'subjects show');
  assert.match(output.data.company, /^test-enterprise@/);
  assert.deepEqual(output.data.subject, describeSubject(metadata, 2));
  assert.equal(output.data.guidance.length, 2);
  assert.match(output.data.guidance[0], /start with a few/); assert.match(output.data.guidance[1], /businessDate/);
  const lines = result.stdout.split('\n');
  assert.ok(lines.includes('        { "name": "locName", "type": "string", "role": "location" },'));
  assert.ok(lines.includes('        { "name": "partial", "type": "decimal2", "aggregates": [ "count" ] },'));
  assert.ok(lines.includes('      "aggregates": [ "sum", "count" ],'));
  assert.ok(lines.includes('      "omitted": [ "financialQuarter", "financialYear" ]'));
  assert.doesNotMatch(result.stdout, /isMeasure|numericNullsAsEmpty|transKey|altFieldName|permissions|LOC\.|FIN\./);
  const missing = await s.run(['subjects', 'show', '5']);
  assert.equal(missing.code, 6); assert.equal(missing.stdout, '');
  for (const bad of ['0', '-1', '1.5', 'abc', '01']) assert.equal((await s.run(['subjects', 'show', bad])).code, 6);
  assert.equal((await s.run(['subjects', 'show', '2', '--dry-run'])).code, 0);
  assert.equal(s.calls.length, 2); // Only the two valid, non-dry-run reads reached the server.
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
  assert.equal(data.networkSent, false); assert.equal(data.method, 'GET');
  assert.ok(data.url.endsWith('/query-service/v1/metadata'));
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
