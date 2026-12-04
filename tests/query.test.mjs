import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { parseQuery, buildQuery } from '../dist/query.js';
import { parseFilter } from '../dist/filters.js';
import { describeSubject } from '../dist/subjects.js';

// Synthetic metadata only. Subject 3 is named like a subject that needs a location.
const metadata = { aggregates: ['sum', 'count'], subjects: [
  { id: 1, name: 'Synthetic Totals', columns: [
    { name: 'busDate', type: 'date', lookup: 'BUS.DATE', isMeasure: true },
    { name: 'locName', type: 'string', lookup: 'LOC.NAME', isMeasure: true },
    { name: 'qtrHr', type: 'period-start', lookup: 'FX.PRD', isMeasure: true },
    { name: 'busHour', type: 'bus-hour', lookup: 'BUS.HR', isMeasure: true },
    { name: 'catGrp', type: 'string', lookup: 'CAT.GRP1', isMeasure: true },
    { name: 'openDate', type: 'date' },
    { name: 'openTime', type: 'date-time' },
    { name: 'grp', type: 'string' },
    { name: 'grpNum', type: 'integer' },
    { name: 'amount', type: 'decimal2', aggregates: ['SUM', 'COUNT'] },
    { name: 'countOnly', type: 'integer', aggregates: ['COUNT'] },
    { name: 'financialYear', type: 'string' },
  ] },
  { id: 2, name: 'Synthetic Definitions', columns: [{ name: 'code', type: 'string' }] },
  { id: 3, name: 'Guest Checks', columns: [
    { name: 'locName', type: 'string', lookup: 'LOC.NAME', isMeasure: true },
    { name: 'busDate', type: 'date', lookup: 'BUS.DATE', isMeasure: true },
    { name: 'clsdBusDate', type: 'date', lookup: 'BUS.DATE', isMeasure: true },
    { name: 'chkTtl', type: 'decimal2', aggregates: ['SUM', 'COUNT'] },
  ] },
  { id: 4, name: 'Tax Guest Checks', columns: [
    { name: 'locName', type: 'string', lookup: 'LOC.NAME', isMeasure: true },
    { name: 'opnBusDate', type: 'date', lookup: 'BUS.DATE', isMeasure: true },
    { name: 'clsdBusDate', type: 'date', lookup: 'BUS.DATE', isMeasure: true },
  ] },
] };
const subject = describeSubject(metadata, 1);
const day = 'busDate range 2026-01-31';
const build = (input, id = 1) => JSON.parse(buildQuery(describeSubject(metadata, id), parseQuery(input)).body);
const args = ['subjects', 'query', '1', '--columns', 'grpNum,grp,amount:SUM', '--filter', day, '--sort', 'grpNum:desc'];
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
  assert.deepEqual(parseQuery({ columns: ' a , b:Sum , b:count, b ', filter: ['d range 2026-01-01..2026-01-31', ' name   eq Coffee, large', 'x empty'], sort: 'a:DESC,b' }), {
    columns: [{ name: 'a' }, { name: 'b', aggregate: 'Sum' }, { name: 'b', aggregate: 'count' }, { name: 'b' }],
    filters: [{ column: 'd', op: 'range', value: '2026-01-01..2026-01-31' }, { column: 'name', op: 'eq', value: 'Coffee, large' }, { column: 'x', op: 'empty' }],
    sort: [{ column: 'a', direction: 'DESC' }, { column: 'b', direction: 'ASC' }] });
  assert.deepEqual(parseQuery({ columns: 'a' }), { columns: [{ name: 'a' }], filters: [], sort: [] });
  assert.deepEqual(parseFilter('grp in two  words'), { column: 'grp', op: 'in', value: 'two  words' });
  // Everything after the one space that follows the operator is the value, as written.
  assert.deepEqual(parseFilter('grp eq  padded '), { column: 'grp', op: 'eq', value: ' padded ' });
  assert.deepEqual(parseFilter('grp empty '), { column: 'grp', op: 'empty' });
  for (const bad of [{ columns: '' }, { columns: 'a,,b' }, { columns: 'a:' }, { columns: 'a:sum:x' }, { columns: 'a b' }, { columns: 'a,a' }, { columns: 'a:sum,a:SUM' },
    { columns: 'a', filter: ['d'] }, { columns: 'a', filter: [''] }, { columns: 'a', filter: ['  '] },
    { columns: 'a', sort: 'a:up' }, { columns: 'a', sort: 'a,a' }, { columns: 'a', sort: '' }]) {
    assert.throws(() => parseQuery(bad), error => error.exitCode === 6, JSON.stringify(bad));
  }
});

test('query is checked against the subject and built without additions', () => {
  const built = buildQuery(subject, parseQuery({ columns: 'grpNum,grp,amount:SUM', filter: [day], sort: 'grpNum:desc' }));
  assert.deepEqual(JSON.parse(built.body), expectedBody);
  assert.deepEqual(built.columns, ['grpNum', 'grp', 'amount:sum']);
  const twice = buildQuery(subject, parseQuery({ columns: 'amount:sum,amount:count,amount', filter: [day], sort: 'amount' }));
  assert.deepEqual(twice.columns, ['amount:sum', 'amount:count', 'amount']);
  assert.deepEqual(JSON.parse(twice.body).columns, [{ name: 'amount', index: 0, aggregate: 'sum' }, { name: 'amount', index: 1, aggregate: 'count' }, { name: 'amount', index: 2 }]);
  // A subject without business-date columns needs no filter at all.
  assert.deepEqual(build({ columns: 'code' }, 2), { subjectName: 'Synthetic Definitions', columns: [{ name: 'code', index: 0 }], filters: [{ index: 0, filters: [] }] });
  for (const [input, message] of [
    [{ columns: 'missing', filter: [day] }, /no column missing/], [{ columns: 'financialYear', filter: [day] }, /never queried/],
    [{ columns: 'grp:sum', filter: [day] }, /cannot be applied/], [{ columns: 'amount:avg', filter: [day] }, /cannot be applied/], [{ columns: 'countOnly:sum', filter: [day] }, /cannot be applied/],
    [{ columns: 'grp' }, /needs --filter "busDate range/], [{ columns: 'grp', filter: ['openDate gte 2026-01-31'] }, /needs --filter "busDate range/],
    [{ columns: 'grp', filter: [day], sort: 'amount' }, /must also be in --columns/], [{ columns: 'grp', filter: [day], sort: 'missing' }, /no column missing/]]) {
    assert.throws(() => buildQuery(subject, parseQuery(input)), error => error.exitCode === 6 && message.test(error.message), JSON.stringify(input));
  }
});

test('every filter class is sent in Oracle\'s form', () => {
  const body = build({ columns: 'grp', filter: [
    'busDate range 2026-01-01..2026-01-31', 'qtrHr range 45..56', 'busHour range 11', 'locName id 12, 9007199254740993', 'locName id 12,7',
    'grp in Coffee, large', 'grp in Tea', 'grp in Tea', 'grp in  Tea ', 'grpNum in 1,2', 'grpNum in  3 ',
    'grp eq a b', 'grp ne x', 'grpNum gt 5', 'grpNum lte -3', 'amount gte 12.50', 'amount eq  0 ', 'openDate gte 2026-01-31', 'openDate lt 2026-02-01',
    'openTime gt 2026-01-31 12:00:00', 'openTime ne 2026-01-31 00:00:00', 'grp empty', 'amount notEmpty', 'openTime empty'] });
  assert.equal(body.filters.length, 2);
  assert.deepEqual(body.filters[0], { index: 0, filters: [
    { filterName: 'dateRangeFilter', columnName: 'busDate', start: '2026-01-01', end: '2026-01-31', index: 0 },
    { filterName: 'fpRangeFilter', columnName: 'qtrHr', start: '45', end: '56', index: 1 },
    { filterName: 'busHrRangeFilter', columnName: 'busHour', start: '11', end: '11', index: 2 },
    { filterName: 'longFilter', columnName: 'locName', filterItems: [12, 9007199254740992, 7], index: 3 },
    { filterName: 'stringFilter', columnName: 'grp', filterItems: ['Coffee, large', 'Tea', ' Tea '], index: 4 },
    { filterName: 'intFilter', columnName: 'grpNum', filterItems: [1, 2, 3], index: 5 },
  ] });
  const relational = (columnName, comparison, data, index) => ({ filterName: 'relationalFilter', columnName, index, logic: 'AND', comparison, ...(data === undefined ? {} : { data }) });
  assert.deepEqual(body.filters[1], { index: 100, filters: [
    relational('grp', 'EQUAL', 'a b', 0), relational('grp', 'NOT_EQUAL', 'x', 1), relational('grpNum', 'GREATER_THAN', '5', 2), relational('grpNum', 'LESS_THAN_EQ', '-3', 3),
    relational('amount', 'GREATER_THAN_EQ', '12.50', 4), relational('amount', 'EQUAL', '0', 5), relational('openDate', 'GREATER_THAN_EQ', '2026-01-31', 6), relational('openDate', 'LESS_THAN', '2026-02-01', 7),
    relational('openTime', 'GREATER_THAN', '2026-01-31 12:00:00', 8), relational('openTime', 'NOT_EQUAL', '2026-01-31 00:00:00', 9),
    relational('grp', 'IS_NULL', undefined, 10), relational('amount', 'IS_NOT_NULL', undefined, 11), relational('openTime', 'IS_NULL', undefined, 12),
  ] });
  // A 64-bit ID keeps every digit in the request text.
  const text = buildQuery(subject, parseQuery({ columns: 'grp', filter: [day, 'locName id 9007199254740993,-9223372036854775808'] })).body;
  assert.ok(text.includes('"filterItems":[9007199254740993,-9223372036854775808]'));
});

test('filters that do not fit their column are rejected before any query', () => {
  for (const [filter, message] of [
    ['missing eq 1', /no column missing/], ['financialYear eq 1', /never queried/], ['catGrp in x', /cannot be filtered/],
    ['busDate eq 2026-01-31', /does not accept eq; it accepts range/], ['locName in Main', /does not accept in; it accepts id/], ['locName eq Main', /does not accept eq/],
    ['grp gt a', /does not accept gt/], ['grp id 1', /does not accept id/], ['amount in 1,2', /does not accept in/], ['openDate eq 2026-01-31', /does not accept eq/],
    ['openDate range 2026-01-31', /does not accept range/], ['qtrHr gt 5', /does not accept gt/], ['grp like a', /does not accept like/], ['grp EQ a', /does not accept EQ/],
    ['busDate range', /needs a value/], ['busDate range 2026-02-30', /real date/], ['busDate range 2026-1-1', /real date/], ['busDate range 2026-01-02..2026-01-01', /ends before it starts/],
    ['busDate range 2026-01-01..2026-01-02..2026-01-03', /real date/], ['qtrHr range 0', /from 1 to 96/], ['qtrHr range 97', /from 1 to 96/], ['qtrHr range 5..4', /ends before/],
    ['qtrHr range 1.5', /from 1 to 96/], ['busHour range 24', /from 0 to 23/], ['busHour range -1', /from 0 to 23/],
    ['locName id', /needs a value/], ['locName id 1,,2', /whole-number IDs/], ['locName id abc', /whole-number IDs/], ['locName id 1.5', /whole-number IDs/], ['locName id 01', /whole-number IDs/],
    ['locName id 9223372036854775808', /whole-number IDs/], ['grpNum in 1,x', /whole numbers/], ['grpNum in 2147483648', /whole numbers/], ['grpNum eq 1.5', /a whole number/], ['grpNum eq 1e3', /a whole number/],
    ['amount gt 1e3', /plain number/], ['amount gt 1,5', /plain number/], ['amount gt .5', /plain number/], ['amount gt', /needs a value/],
    ['openDate gt 2026-01-31 12:00:00', /real date/], ['openTime gt 2026-01-31', /date and time/], ['openTime gt 2026-01-31T12:00:00', /date and time/], ['openTime gt 2026-01-31 24:00:00', /date and time/],
    ['grp empty now', /takes no value/], ['grp eq', /needs a value/], ['amount gt  ', /needs a value/], ['grp eq a\u0007b', /control characters/]]) {
    const filters = filter.startsWith('busDate ') ? [filter] : [day, filter];
    assert.throws(() => buildQuery(subject, parseQuery({ columns: 'grp', filter: filters })), error => error.exitCode === 6 && message.test(error.message), filter);
  }
  assert.throws(() => buildQuery(subject, parseQuery({ columns: 'grp', filter: [day, 'busDate range 2026-01-30'] })), /more than one range/);
});

test('required filters: the first business date, and a location where Oracle needs one', () => {
  assert.deepEqual(describeSubject(metadata, 3).requires, ['busDate range', 'locName id']);
  assert.deepEqual(describeSubject(metadata, 4).requires, ['opnBusDate range', 'locName id']);
  assert.equal(describeSubject(metadata, 2).requires, undefined);
  for (const [filter, message] of [[[], /needs --filter "busDate range/], [['clsdBusDate range 2026-01-31', 'locName id 5'], /needs --filter "busDate range/], [[day], /needs --filter "locName id/]]) {
    assert.throws(() => build({ columns: 'chkTtl:sum', filter }, 3), error => error.exitCode === 6 && message.test(error.message), JSON.stringify(filter));
  }
  assert.equal(build({ columns: 'chkTtl:sum', filter: [day, 'locName id 5'] }, 3).filters[0].filters.length, 2);
  assert.throws(() => build({ columns: 'clsdBusDate', filter: ['clsdBusDate range 2026-01-31', 'locName id 5'] }, 4), /needs --filter "opnBusDate range/);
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
  reply = { status: 500, body: '{"code":"RESOURCE_FETCH_FAILED"}\n' };
  result = await s.run(args);
  assert.equal(result.code, 11); assert.equal(result.stdout, reply.body);
  assert.match(result.stderr, /Oracle did not run the query; its answer is printed unchanged\. Check the filters against ra subjects show 1/);
  assert.equal((await s.run([...args, '--quiet'])).stderr, '');
  reply = { status: 401, body: 'denied' };
  result = await s.run(args);
  assert.equal(result.code, 9); assert.equal(result.stdout, 'denied'); assert.doesNotMatch(result.stderr, /Check the filters/);
  assert.equal(s.bodies.length, 7); // One query per command: no retries.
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
  const dry = await s.run([...args, '--filter', 'grp in Coffee, large', '--dry-run']);
  assert.equal(dry.code, 0, dry.stderr); assert.equal(s.calls.length, 0);
  const data = JSON.parse(dry.stdout).data;
  assert.equal(data.networkSent, false);
  assert.deepEqual(data.requests.map(request => [request.method, new URL(request.url).pathname]), [['GET', '/query-service/v1/metadata'], ['POST', '/query-service/v1/reports/execute']]);
  assert.equal(data.metadata, 'would be fetched from Oracle'); assert.match(data.note, /Syntax checked only/);
  assert.deepEqual(data.query, { subject: 1, columns: ['grpNum', 'grp', 'amount:SUM'],
    filters: [{ column: 'busDate', op: 'range', value: '2026-01-31' }, { column: 'grp', op: 'in', value: 'Coffee, large' }], sort: [{ column: 'grpNum', direction: 'DESC' }] });
  // Syntax errors stay offline.
  for (const bad of [['subjects', 'query', '1'], ['subjects', 'query', 'x', '--columns', 'grp'], ['subjects', 'query', '1', '--columns', 'grp', '--filter', 'busDate']]) {
    const result = await s.run(bad);
    assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, '');
  }
  assert.equal(s.calls.length, 0);
  // Metadata checks cost one read, saved for the following commands, and stop before the query.
  for (const bad of [['--columns', 'missing', '--filter', day], ['--columns', 'grp'], ['--columns', 'financialYear', '--filter', day], ['--columns', 'grp', '--filter', day, '--filter', 'locName eq Main']]) {
    const result = await s.run(['subjects', 'query', '1', ...bad]);
    assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, '');
  }
  assert.equal((await s.run(['subjects', 'query', '5', '--columns', 'grp'])).code, 6);
  assert.deepEqual(s.calls, ['/query-service/v1/metadata']); assert.equal(s.bodies.length, 0);
  // With saved metadata a dry run checks the whole request offline.
  const checked = await s.run([...args, '--dry-run']);
  const info = JSON.parse(checked.stdout).data;
  assert.equal(info.metadata.from, 'cache'); assert.match(info.note, /Checked against the saved subject metadata/);
  assert.deepEqual(info.query.columns, ['grpNum', 'grp', 'amount:sum']);
  assert.deepEqual(info.requests.map(request => request.method), ['POST']);
  assert.equal((await s.run(['subjects', 'query', '1', '--columns', 'missing', '--filter', day, '--dry-run'])).code, 6);
  assert.equal(s.calls.length, 1);
});
