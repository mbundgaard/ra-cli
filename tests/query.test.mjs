import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { parseQuery, buildQuery } from '../dist/query.js';
import { describeSubject } from '../dist/subjects.js';

// Synthetic metadata only.
const metadata = { aggregates: ['sum', 'count'], subjects: [
  { id: 1, name: 'Synthetic Totals', columns: [
    { name: 'busDate', type: 'date', lookup: 'BUS.DATE' },
    { name: 'openDate', type: 'date' },
    { name: 'grp', type: 'string' },
    { name: 'grpNum', type: 'integer' },
    { name: 'amount', type: 'decimal2', aggregates: ['SUM', 'COUNT'] },
    { name: 'countOnly', type: 'integer', aggregates: ['COUNT'] },
    { name: 'financialYear', type: 'string' },
  ] },
  { id: 2, name: 'Synthetic Definitions', columns: [{ name: 'code', type: 'string' }] },
] };
const subject = describeSubject(metadata, 1);
const args = ['subjects', 'query', '1', '--columns', 'grpNum,grp,amount:SUM', '--date', 'busDate=2026-01-31', '--sort', 'grpNum:desc'];
const expectedBody = { subjectName: 'Synthetic Totals',
  columns: [{ name: 'grpNum', index: 0 }, { name: 'grp', index: 1 }, { name: 'amount', index: 2, aggregate: 'sum' }],
  filters: [{ index: 0, filters: [{ filterName: 'dateRangeFilter', columnName: 'busDate', start: '2026-01-31', end: '2026-01-31', index: 0 }] }],
  orders: [{ name: 'grpNum', index: 0, direction: 'DESC' }] };
const prefix = '{"columns":["grpNum","grp","amount:sum"],"rows":';

// Serves the metadata, records each query body and answers it with `reply`.
async function server(t, reply) {
  const bodies = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    if (req.method === 'GET') { assert.equal(req.url, '/query-service/v1/metadata'); res.end(JSON.stringify(metadata)); return; }
    assert.equal(req.url, '/query-service/v1/reports/execute'); assert.equal(req.headers['content-type'], 'application/json');
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    bodies.push(Buffer.concat(chunks).toString());
    const answer = reply();
    res.writeHead(answer.status ?? 200);
    for (const part of [].concat(answer.body ?? [])) { res.write(part); await new Promise(resolve => setTimeout(resolve, 5)); }
    res.end();
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, bodies };
}

test('query syntax is checked offline', () => {
  assert.deepEqual(parseQuery({ columns: ' a , b:Sum ', date: ['d=2026-01-01..2026-01-31', 'e=2024-02-29'], sort: 'a:DESC,b' }), {
    columns: [{ name: 'a' }, { name: 'b', aggregate: 'Sum' }],
    dates: [{ column: 'd', start: '2026-01-01', end: '2026-01-31' }, { column: 'e', start: '2024-02-29', end: '2024-02-29' }],
    sort: [{ column: 'a', direction: 'DESC' }, { column: 'b', direction: 'ASC' }] });
  assert.deepEqual(parseQuery({ columns: 'a' }), { columns: [{ name: 'a' }], dates: [], sort: [] });
  for (const bad of [{ columns: '' }, { columns: 'a,,b' }, { columns: 'a:' }, { columns: 'a:sum:x' }, { columns: 'a b' }, { columns: 'a,a:sum' },
    { columns: 'a', date: ['d'] }, { columns: 'a', date: ['d=2026-02-30'] }, { columns: 'a', date: ['d=2026-1-1'] }, { columns: 'a', date: ['d=2026-01-02..2026-01-01'] },
    { columns: 'a', date: ['d=2026-01-01..2026-01-02..2026-01-03'] }, { columns: 'a', date: ['d=2026-01-01', 'd=2026-01-02'] }, { columns: 'a', date: ['=2026-01-01'] },
    { columns: 'a', sort: 'a:up' }, { columns: 'a', sort: 'a,a' }, { columns: 'a', sort: '' }]) {
    assert.throws(() => parseQuery(bad), error => error.exitCode === 6, JSON.stringify(bad));
  }
});

test('query is checked against the subject and built without additions', () => {
  const built = buildQuery(subject, parseQuery({ columns: 'grpNum,grp,amount:SUM', date: ['busDate=2026-01-31'], sort: 'grpNum:desc' }));
  assert.deepEqual(JSON.parse(built.body), expectedBody);
  assert.deepEqual(built.columns, ['grpNum', 'grp', 'amount:sum']);
  const plain = JSON.parse(buildQuery(subject, parseQuery({ columns: 'grp,countOnly:count', date: ['busDate=2026-01-01..2026-01-31', 'openDate=2026-01-01'] })).body);
  assert.equal(plain.orders, undefined); assert.equal(plain.filters.length, 1);
  assert.deepEqual(plain.filters[0].filters.map(filter => [filter.columnName, filter.start, filter.end, filter.index]), [['busDate', '2026-01-01', '2026-01-31', 0], ['openDate', '2026-01-01', '2026-01-01', 1]]);
  // A subject without business-date columns may be queried without a date range.
  assert.deepEqual(JSON.parse(buildQuery(describeSubject(metadata, 2), parseQuery({ columns: 'code' })).body),
    { subjectName: 'Synthetic Definitions', columns: [{ name: 'code', index: 0 }], filters: [{ index: 0, filters: [] }] });
  const date = ['busDate=2026-01-31'];
  for (const [input, message] of [
    [{ columns: 'missing', date }, /no column missing/], [{ columns: 'financialYear', date }, /never queried/],
    [{ columns: 'grp:sum', date }, /cannot be applied/], [{ columns: 'amount:avg', date }, /cannot be applied/], [{ columns: 'countOnly:sum', date }, /cannot be applied/],
    [{ columns: 'grp' }, /needs a --date range.*busDate/], [{ columns: 'grp', date: ['openDate=2026-01-31'] }, /needs a --date range/],
    [{ columns: 'grp', date: ['grp=2026-01-31'] }, /not a date column/], [{ columns: 'grp', date: ['financialYear=2026-01-31'] }, /never queried/],
    [{ columns: 'grp', date, sort: 'amount' }, /must also be in --columns/], [{ columns: 'grp', date, sort: 'missing' }, /no column missing/]]) {
    assert.throws(() => buildQuery(subject, parseQuery(input)), error => error.exitCode === 6 && message.test(error.message), JSON.stringify(input));
  }
});

test('query adds the requested column names and leaves Oracle\'s rows byte-for-byte', async t => {
  const raw = '[[1,"A",12.50],[2,"B",9007199254740993.10],[3,null,1.0]]';
  const s = await server(t, () => ({ body: raw }));
  const result = await s.run(args);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `${prefix}${raw}}\n`);
  assert.deepEqual(JSON.parse(result.stdout).columns, ['grpNum', 'grp', 'amount:sum']);
  assert.deepEqual(s.calls, ['/query-service/v1/metadata', '/query-service/v1/reports/execute']);
  assert.equal(s.bodies.length, 1); assert.deepEqual(JSON.parse(s.bodies[0]), expectedBody);
  assert.match(result.stderr, /\[ra subjects query metadata\] HTTP 200\n\[ra subjects query\] HTTP 200/);
});

test('query result framing: split and padded bodies, empty results, and bodies that are not rows', async t => {
  let reply;
  const s = await server(t, () => reply);
  reply = { body: [' \r\n', ' [', '[1]', ']\n'] };
  assert.equal((await s.run(args)).stdout, `${prefix} \r\n [[1]]\n}\n`);
  reply = { status: 204 };
  assert.equal((await s.run(args)).stdout, `${prefix}[]}\n`);
  reply = { body: ' \n' };
  assert.equal((await s.run(args)).stdout, `${prefix}[]}\n`);
  reply = { body: '{"code":"SYNTHETIC_OBJECT"}' };
  let result = await s.run(args);
  assert.equal(result.code, 0); assert.equal(result.stdout, reply.body);
  reply = { status: 400, body: '[{"code":"SYNTHETIC_REJECTED"}]\n' };
  result = await s.run(args);
  assert.equal(result.code, 11); assert.equal(result.stdout, reply.body);
  reply = { status: 401, body: 'denied' };
  result = await s.run(args);
  assert.equal(result.code, 9); assert.equal(result.stdout, 'denied');
  assert.equal(s.bodies.length, 6); // One query per command: no retries.
});

test('large query results are saved with their column names and a receipt', async t => {
  const raw = '[' + Array.from({ length: 2000 }, (_, i) => `[${i},"Group ${i}",${i}.50]`).join(',') + ']';
  const s = await server(t, () => ({ body: raw }));
  const result = await s.run(args);
  assert.equal(result.code, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.delivery, 'file'); assert.equal(receipt.httpStatus, 200);
  assert.match(receipt.description, /requested column names, then Oracle's rows unchanged/);
  assert.equal(await fs.readFile(receipt.path, 'utf8'), `${prefix}${raw}}\n`);
  assert.equal(receipt.bytes, Buffer.byteLength(`${prefix}${raw}}\n`));
});

test('query dry run and rejected requests never reach the query endpoint', async t => {
  const s = await server(t, () => ({ body: '[]' }));
  const dry = await s.run([...args, '--dry-run']);
  assert.equal(dry.code, 0, dry.stderr); assert.equal(s.calls.length, 0);
  const data = JSON.parse(dry.stdout).data;
  assert.equal(data.networkSent, false);
  assert.deepEqual(data.requests.map(request => [request.method, new URL(request.url).pathname]), [['GET', '/query-service/v1/metadata'], ['POST', '/query-service/v1/reports/execute']]);
  assert.deepEqual(data.query, { subject: 1, columns: ['grpNum', 'grp', 'amount:SUM'], dates: [{ column: 'busDate', start: '2026-01-31', end: '2026-01-31' }], sort: [{ column: 'grpNum', direction: 'DESC' }] });
  // Syntax errors stay offline.
  for (const bad of [['subjects', 'query', '1'], ['subjects', 'query', 'x', '--columns', 'grp'], ['subjects', 'query', '1', '--columns', 'grp', '--date', 'busDate=yesterday']]) {
    const result = await s.run(bad);
    assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, '');
  }
  assert.equal(s.calls.length, 0);
  // Metadata checks cost one read and stop before the query.
  for (const bad of [['--columns', 'missing', '--date', 'busDate=2026-01-31'], ['--columns', 'grp'], ['--columns', 'financialYear', '--date', 'busDate=2026-01-31']]) {
    const result = await s.run(['subjects', 'query', '1', ...bad]);
    assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, '');
  }
  assert.equal((await s.run(['subjects', 'query', '5', '--columns', 'grp'])).code, 6);
  assert.equal(s.calls.length, 4); assert.equal(s.bodies.length, 0);
});
