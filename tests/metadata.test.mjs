import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setup, form, tokens } from './helpers.mjs';
import { readCachedMetadata, writeCachedMetadata, readCachedNames, writeCachedNames, readCachedList, writeCachedList, dropSaved, SAVED_MAX_AGE, SAVED_LISTS } from '../dist/metadata.js';
import { LOOKUP_KINDS } from '../dist/filters.js';
import { findSubjects } from '../dist/subjects.js';
import { parseNames } from '../dist/subject-names.js';

// Synthetic metadata only.
const metadata = { aggregates: ['sum'], subjects: [
  { id: 3, name: 'Synthetic Tips Total', columns: [{ name: 'busDate', type: 'date', lookup: 'BUS.DATE', isMeasure: true }, { name: 'amount', type: 'decimal2', aggregates: ['SUM'] }] },
  { id: 1, name: 'Synthetic Checks', columns: [{ name: 'tipAmt', type: 'decimal2', aggregates: ['SUM'] }, { name: 'srvcChrgTip', type: 'decimal2' }, { name: 'chkNum', type: 'integer' }, { name: 'financialYear', type: 'string' }] },
  { id: 2, name: 'Synthetic Checks (Copy)', copies: 'Synthetic Checks' },
  { id: 4, name: 'Synthetic Other', columns: [{ name: 'code', type: 'string' }] },
] };
// Synthetic display names, in the shape of the report builder's subject areas.
const names = { count: 3, items: [
  { subjectAreaId: 1, subjectAreaName: 'Synthetic Checks', subjectAreaAlias: 'Synthetic Checks', dataPermissionsRequired: [], columns: [
    { columnId: 1, columnAlias: 'tipAmt', columnName: 'Synthetic Tip Amount' }, { columnId: 2, columnAlias: 'chkNum', columnName: 'Synthetic Check Number' }] },
  { subjectAreaId: 2, subjectAreaName: 'Synthetic Checks (Copy)', subjectAreaAlias: 'Synthetic Checks (Copy)', columns: [{ columnAlias: 'chkNum', columnName: 'Synthetic Check Number' }] },
  { subjectAreaId: 3, subjectAreaName: 'Synthetic Gratuity Total', subjectAreaAlias: 'Synthetic Tips Total', columns: [{ columnAlias: 'amount', columnName: 'Synthetic Gratuity' }] },
] };
const NAMES = '/test-enterprise/reports/v1/selfServiceReports/subjectAreas';
const DAY = 86_400_000;
// Serves metadata (or the names) on GET and one row on POST; counts all.
async function server(t, reply = () => ({ body: JSON.stringify(metadata) }), namesReply = () => ({ body: JSON.stringify(names) })) {
  const s = await setup(t, async (req, res) => {
    if (req.method === 'POST') { for await (const _ of req) { /* drain */ } res.end('[[1]]'); return; }
    const answer = req.url === NAMES ? namesReply() : reply(); res.writeHead(answer.status ?? 200); res.end(answer.body);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  const key = (await s.store.loadCompanies()).activeCompany;
  const files = async () => (await fs.readdir(path.join(s.directory, 'subjects')).catch(() => [])).filter(name => name.endsWith('.json'));
  return { ...s, key, files };
}
const data = result => JSON.parse(result.stdout).data;

test('metadata is fetched once, saved per company and reused without the network', async t => {
  const s = await server(t);
  const first = await s.run(['subjects', 'show', '1']);
  assert.equal(first.code, 0, first.stderr); assert.equal(data(first).metadata.from, 'oracle'); assert.equal(data(first).names.from, 'oracle');
  assert.deepEqual(s.calls, ['/query-service/v1/metadata', NAMES]);
  const [file] = (await s.files()).filter(name => name.endsWith('.metadata.json')); assert.ok(file); assert.equal((await s.files()).length, 2);
  const saved = await fs.readFile(path.join(s.directory, 'subjects', file), 'utf8');
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(s.directory, 'subjects', file.replace('.metadata.', '.names.')), 'utf8')).content, names);
  assert.deepEqual(JSON.parse(saved).content, metadata); assert.equal(JSON.parse(saved).company, s.key);
  assert.doesNotMatch(saved, /synthetic-id|synthetic-refresh/); // Schema only, never credentials.
  for (const args of [['subjects', 'show', '3'], ['subjects', 'list'], ['subjects', 'find', 'tip']]) {
    const again = await s.run(args);
    assert.equal(again.code, 0, again.stderr); assert.equal(data(again).metadata.from, 'cache');
    assert.equal(data(again).metadata.fetchedAt, data(first).metadata.fetchedAt);
    assert.match(again.stderr, /subject metadata from cache, fetched .*--refresh fetches it again/);
    if (args[1] !== 'list') assert.match(again.stderr, /display names from cache, fetched .*--refresh fetches them again/);
    else assert.equal(data(again).names, undefined); // list does not read the names.
  }
  assert.equal((await s.run(['subjects', 'list', '--quiet'])).stderr, '');
  assert.equal((await s.run(['subjects', 'show', '1', '--quiet'])).stderr, '');
  assert.equal(s.calls.length, 2);
  // The saved copies also work when the saved login has lapsed: no request, no renewal.
  await s.store.mutate(async profile => { profile.tokens = { ...tokens(), obtainedAt: '2000-01-01T00:00:00.000Z' }; });
  assert.equal((await s.run(['subjects', 'show', '1'])).code, 0); assert.equal(s.calls.length, 2);
});

test('--refresh, --raw and a query use the saved metadata as documented', async t => {
  const s = await server(t);
  await s.run(['subjects', 'list']);
  const refreshed = await s.run(['subjects', 'list', '--refresh']);
  assert.equal(data(refreshed).metadata.from, 'oracle'); assert.equal(s.calls.length, 2);
  const raw = await s.run(['subjects', 'list', '--raw']); // Always live, verbatim.
  assert.equal(raw.stdout, JSON.stringify(metadata)); assert.equal(s.calls.length, 3);
  const query = await s.run(['subjects', 'query', '3', '--columns', 'amount:sum', '--filter', 'busDate range 2026-01-31']);
  assert.equal(query.code, 0, query.stderr); assert.equal(query.stdout, '{"columns":["amount:sum"],"rows":[[1]]}\n');
  assert.deepEqual(s.calls.slice(3), ['/query-service/v1/reports/execute']); // No metadata read.
  await s.run(['subjects', 'query', '3', '--columns', 'amount:sum', '--filter', 'busDate range 2026-01-31', '--refresh']);
  assert.deepEqual(s.calls.slice(4), ['/query-service/v1/metadata', '/query-service/v1/reports/execute']);
  const dry = await s.run(['subjects', 'show', '1', '--dry-run']);
  assert.equal(data(dry).metadata.from, 'cache'); assert.equal(data(dry).names, 'would be fetched from Oracle');
  assert.deepEqual(data(dry).requests, [{ method: 'GET', url: s.url + NAMES }]);
  assert.equal(s.calls.length, 6); // Neither list nor query read the names.
  await s.run(['subjects', 'show', '1']); assert.deepEqual(s.calls.slice(6), [NAMES]);
  assert.deepEqual(data(await s.run(['subjects', 'find', 'x', '--dry-run'])).requests, []);
  const refreshed2 = await s.run(['subjects', 'show', '1', '--refresh']);
  assert.equal(data(refreshed2).names.from, 'oracle'); assert.deepEqual(s.calls.slice(7), ['/query-service/v1/metadata', NAMES]);
});

test('show and find work as before when the names cannot be had, and say so', async t => {
  let answer;
  const s = await server(t, undefined, () => answer);
  const cases = [[{ status: 403, body: '{"code":"SYNTHETIC_DENIED"}' }, /Oracle answered HTTP 403/], [{ status: 500, body: 'private-error' }, /Oracle answered HTTP 500/],
    [{ body: 'private-not-json' }, /non-JSON body/], [{ body: '{"items":"private-shape"}' }, /unexpected shape/], [{ body: '{"items":[{"subjectAreaId":"1"}]}' }, /unexpected shape/]];
  for (const [reply, reason] of cases) {
    answer = reply;
    for (const args of [['subjects', 'show', '1'], ['subjects', 'find', 'tip']]) {
      const result = await s.run(args);
      assert.equal(result.code, 0, result.stderr);
      const output = JSON.parse(result.stdout); // One document: Oracle's refusal is not printed.
      assert.match(output.data.names.missing, reason); assert.doesNotMatch(result.stdout, /private|displayName/);
      assert.match(result.stderr, /display names missing: .*; shown without them/);
    }
  }
  assert.deepEqual((await s.files()).filter(name => name.includes('.names.')), []); // Nothing unreadable is saved.
  const quiet = await s.run(['subjects', 'show', '1', '--quiet']);
  assert.equal(quiet.code, 0); assert.equal(quiet.stderr, '');
  assert.deepEqual(s.calls.filter(call => call !== NAMES), ['/query-service/v1/metadata']);
  // The names never hold up a query.
  const query = await s.run(['subjects', 'query', '3', '--columns', 'amount:sum', '--filter', 'busDate range 2026-01-31']);
  assert.equal(query.stdout, '{"columns":["amount:sum"],"rows":[[1]]}\n');
  assert.equal(s.calls.at(-1), '/query-service/v1/reports/execute');
  // A saved copy this version cannot read is ignored and fetched again.
  answer = { body: JSON.stringify(names) };
  await writeCachedNames(s.directory, s.key, { items: 'old' });
  const before = s.calls.length, again = await s.run(['subjects', 'show', '1']);
  assert.equal(JSON.parse(again.stdout).data.names.from, 'oracle'); assert.equal(s.calls.length, before + 1);
  assert.deepEqual((await readCachedNames(s.directory, s.key)).names, names);
});

test('a saved copy is used for a week and only for its own company', async t => {
  const s = await server(t);
  const now = Date.now(), at = offset => new Date(now + offset);
  await writeCachedMetadata(s.directory, s.key, metadata, at(-SAVED_MAX_AGE + 60_000));
  assert.deepEqual((await readCachedMetadata(s.directory, s.key, now)).metadata, metadata);
  assert.equal((await s.run(['subjects', 'list'])).code, 0); assert.equal(s.calls.length, 0);
  for (const offset of [-SAVED_MAX_AGE, -8 * DAY, 60_000]) { // A week old, older, or dated in the future.
    await writeCachedMetadata(s.directory, s.key, metadata, at(offset));
    assert.equal(await readCachedMetadata(s.directory, s.key, now), undefined, String(offset));
  }
  await writeCachedMetadata(s.directory, s.key, metadata, at(-8 * DAY));
  assert.equal(data(await s.run(['subjects', 'list'])).metadata.from, 'oracle'); assert.equal(s.calls.length, 1);
  assert.equal(await readCachedMetadata(s.directory, 'other@example.invalid'), undefined);
  // A file that is damaged, or was written for another company, is ignored and replaced.
  const [file] = await s.files(), full = path.join(s.directory, 'subjects', file);
  for (const content of ['{ not json', '[]', JSON.stringify({ ...JSON.parse(await fs.readFile(full, 'utf8')), company: 'other@example.invalid' }),
    JSON.stringify({ ...JSON.parse(await fs.readFile(full, 'utf8')), kind: 'locations' }), JSON.stringify({ ...JSON.parse(await fs.readFile(full, 'utf8')), version: 2 })]) {
    await fs.writeFile(full, content);
    assert.equal(await readCachedMetadata(s.directory, s.key), undefined);
  }
  assert.equal(data(await s.run(['subjects', 'list'])).metadata.from, 'oracle'); assert.equal(s.calls.length, 2);
  assert.equal(data(await s.run(['subjects', 'list'])).metadata.from, 'cache');
  await dropSaved(s.directory, s.key); assert.deepEqual(await s.files(), []);
  await dropSaved(s.directory, s.key); // Dropping twice is harmless.
});

test('only metadata Oracle delivered and this CLI can read is saved', async t => {
  let reply;
  const s = await server(t, () => reply);
  for (const [answer, code] of [[{ status: 403, body: '{"code":"SYNTHETIC_DENIED"}' }, 11], [{ status: 401, body: 'denied' }, 9], [{ body: 'private-not-json' }, 11], [{ body: '{"subjects":"private-shape"}' }, 11]]) {
    reply = answer;
    assert.equal((await s.run(['subjects', 'show', '1'])).code, code);
    assert.deepEqual(await s.files(), []);
  }
  assert.equal(s.calls.length, 4); // Nothing was saved, so every attempt asked Oracle.
});

test('a new login or deleting the company removes the saved metadata', async t => {
  const s = await setup(t, async (req, res) => {
    const url = new URL(req.url, 'http://local');
    if (url.pathname.endsWith('/authorize')) { res.writeHead(200, { 'Set-Cookie': ['session=synthetic; Path=/'] }); res.end(); return; }
    await form(req);
    if (url.pathname.endsWith('/signin')) { res.end(JSON.stringify({ nextOp: 'redirect', success: true, redirectUrl: 'iquery://login?code=synthetic-code' })); return; }
    res.end(JSON.stringify({ id_token: 'synthetic-id', refresh_token: 'synthetic-refresh', expires_in: 900 }));
  });
  const key = (await s.store.loadCompanies()).activeCompany;
  const list = Buffer.from('{"items":[],"count":0}');
  const fill = async () => { await writeCachedMetadata(s.directory, key, metadata); await writeCachedNames(s.directory, key, names); for (const name of SAVED_LISTS) await writeCachedList(s.directory, key, name, list); };
  const saved = async () => (await Promise.all([readCachedMetadata(s.directory, key), readCachedNames(s.directory, key), ...SAVED_LISTS.map(name => readCachedList(s.directory, key, name))])).filter(Boolean).length;
  await writeCachedMetadata(s.directory, 'other@example.invalid', metadata); // Another company's copy is never touched.
  await fill(); assert.equal(await saved(), 4);
  assert.equal((await s.run(['auth', 'login', '--password', 'Synthetic!Only', '--quiet'])).code, 0);
  assert.equal(await saved(), 0);
  // A login that finds valid saved tokens sends nothing and keeps what is saved.
  await fill();
  assert.equal(JSON.parse((await s.run(['auth', 'login', '--password', 'Synthetic!Only', '--quiet'])).stdout).data.alreadyStored, true);
  assert.equal(await saved(), 4);
  assert.equal((await s.run(['company', 'delete', key])).code, 0);
  assert.equal(await saved(), 0);
  assert.ok(await readCachedMetadata(s.directory, 'other@example.invalid'));
});

test('locations and revenue centres are saved for a week and delivered byte-for-byte; other lists are not', async t => {
  // Bytes a JSON round trip would change: a 64-bit ID, spacing and a trailing newline.
  const raw = '{ "items":[{"id":9007199254740993,"name":"Synthetic \u00c6"}],\r\n"count":1 }\n';
  const s = await server(t, () => ({ body: raw }));
  assert.deepEqual(SAVED_LISTS, ['locations', 'revenuecenters']);
  for (const list of SAVED_LISTS) {
    const first = await s.run(['subjects', 'lookup', list]);
    assert.equal(first.code, 0, first.stderr); assert.equal(first.stdout, raw); assert.match(first.stderr, /\[ra subjects lookup\] HTTP 200/);
    const again = await s.run(['subjects', 'lookup', list]);
    assert.equal(again.code, 0, again.stderr); assert.equal(again.stdout, raw);
    assert.match(again.stderr, new RegExp(`\\[ra subjects lookup\\] ${list} from cache, fetched .*--refresh fetches it again`));
    assert.equal((await s.run(['subjects', 'lookup', list, '--quiet'])).stderr, '');
    const dry = await s.run(['subjects', 'lookup', list, '--dry-run']);
    assert.equal(data(dry).list.from, 'cache'); assert.equal(data(dry).networkSent, false);
  }
  assert.deepEqual(s.calls, SAVED_LISTS.map(list => `/query-service/v1/${list}`));
  assert.equal((await s.files()).length, 2);
  assert.equal((await s.run(['subjects', 'lookup', 'locations', '--refresh'])).stdout, raw); assert.equal(s.calls.length, 3);
  // The other lists ask Oracle every time and leave nothing behind.
  const others = LOOKUP_KINDS.filter(list => !SAVED_LISTS.includes(list));
  for (const list of others) { await s.run(['subjects', 'lookup', list]); await s.run(['subjects', 'lookup', list]); }
  assert.equal(s.calls.length, 3 + 2 * others.length); assert.equal((await s.files()).length, 2);
  assert.equal(await readCachedList(s.directory, s.key, 'menuitems'), undefined);
  // A week old is too old.
  await writeCachedList(s.directory, s.key, 'locations', Buffer.from(raw), new Date(Date.now() - SAVED_MAX_AGE));
  await s.run(['subjects', 'lookup', 'locations']); assert.equal(s.calls.length, 4 + 2 * others.length);
});

test('a lookup list is saved only when Oracle delivered a list; long lists go to a file', async t => {
  let reply;
  const s = await server(t, () => reply);
  for (const [answer, code] of [[{ status: 500, body: '{"code":"SYNTHETIC"}' }, 11], [{ status: 401, body: 'denied' }, 9], [{ body: 'not json' }, 0], [{ body: '{"code":"SYNTHETIC_OBJECT"}' }, 0], [{ body: '' }, 0]]) {
    reply = answer;
    const result = await s.run(['subjects', 'lookup', 'locations']);
    assert.equal(result.code, code); assert.equal(result.stdout, answer.body); // Still delivered verbatim.
    assert.deepEqual(await s.files(), []);
  }
  assert.equal(s.calls.length, 5);
  const long = JSON.stringify({ items: Array.from({ length: 1500 }, (_, i) => ({ id: i + 1, name: `Synthetic revenue centre ${i + 1}` })), count: 1500 });
  reply = { body: long };
  for (const source of ['oracle', 'cache']) {
    const receipt = JSON.parse((await s.run(['subjects', 'lookup', 'revenuecenters'])).stdout);
    assert.equal(receipt.delivery, 'file'); assert.equal(receipt.source, source); assert.equal(receipt.bytes, Buffer.byteLength(long));
    assert.equal(receipt.httpStatus, source === 'oracle' ? 200 : undefined); assert.equal(typeof receipt.fetchedAt, source === 'cache' ? 'string' : 'undefined');
    assert.equal(await fs.readFile(receipt.path, 'utf8'), long);
  }
  assert.equal(s.calls.length, 6);
});

test('find lists subjects by a word in a subject name or a usable column name', async t => {
  const byName = name => ({ name, matched: 'name' });
  assert.deepEqual(findSubjects(metadata, 'TIP'), [
    { id: 1, name: 'Synthetic Checks', columns: [byName('tipAmt'), byName('srvcChrgTip')] },
    { id: 2, name: 'Synthetic Checks (Copy)', columns: [byName('tipAmt'), byName('srvcChrgTip')] },
    { id: 3, name: 'Synthetic Tips Total', matched: 'name', columns: [] },
  ]);
  const index = parseNames(names);
  assert.deepEqual(findSubjects(metadata, 'TIP', index), [
    { id: 1, name: 'Synthetic Checks', columns: [{ name: 'tipAmt', displayName: 'Synthetic Tip Amount', matched: 'both' }, byName('srvcChrgTip')] },
    { id: 2, name: 'Synthetic Checks (Copy)', columns: [byName('tipAmt'), byName('srvcChrgTip')] },
    { id: 3, name: 'Synthetic Tips Total', displayName: 'Synthetic Gratuity Total', matched: 'name', columns: [] },
  ]);
  assert.deepEqual(findSubjects(metadata, 'gratuity', index), [
    { id: 3, name: 'Synthetic Tips Total', displayName: 'Synthetic Gratuity Total', matched: 'displayName', columns: [{ name: 'amount', displayName: 'Synthetic Gratuity', matched: 'displayName' }] }]);
  assert.deepEqual(findSubjects(metadata, 'check number', index).map(match => [match.id, match.matched, match.columns]), [
    [1, undefined, [{ name: 'chkNum', displayName: 'Synthetic Check Number', matched: 'displayName' }]],
    [2, undefined, [{ name: 'chkNum', displayName: 'Synthetic Check Number', matched: 'displayName' }]]]);
  assert.deepEqual(findSubjects(metadata, 'financialYear'), []); // Omitted columns are not searched.
  assert.deepEqual(findSubjects(metadata, 'no such thing'), []);
  const s = await server(t);
  const result = await s.run(['subjects', 'find', ' chk ']);
  assert.equal(result.code, 0, result.stderr);
  const chkNum = { name: 'chkNum', displayName: 'Synthetic Check Number', matched: 'name' };
  assert.deepEqual(data(result), { company: s.key, metadata: data(result).metadata, names: data(result).names, text: 'chk', count: 2, subjects: [
    { id: 1, name: 'Synthetic Checks', columns: [chkNum] }, { id: 2, name: 'Synthetic Checks (Copy)', columns: [chkNum] }] });
  assert.equal(data(result).names.from, 'oracle');
  assert.ok(result.stdout.split('\n').includes('          { "name": "chkNum", "displayName": "Synthetic Check Number", "matched": "name" }'), result.stdout);
  assert.equal(data(await s.run(['subjects', 'find', 'zzz'])).count, 0);
  assert.equal((await s.run(['subjects', 'find', '  '])).code, 6);
  assert.equal(s.calls.length, 2);
});
