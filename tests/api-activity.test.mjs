import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setup, tokens } from './helpers.mjs';
import { guideFile } from '../dist/docs.js';
import { DEFAULT_LIMIT, MAX_LIMIT, NOTHING_STORED, listQuery, parseApis, parseFilters, parseWindow, payloadEnvelope, readPage, readStored } from '../dist/api-activity.js';

const BASE = '/test-enterprise/enterprise/v1/apiactivity';
const apis = [{ apiAccountId: 'synthA', apiAccountName: 'SYNTHA', apiAccountDescription: 'Synthetic API A', isDebugEnabled: true }, { apiAccountId: 'synthb', apiAccountName: 'SYNTHB', apiAccountDescription: 'Synthetic API B', isDebugEnabled: false }];
const call = (n, extra = {}) => ({ requestId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, requestDateTime: `2026-01-31T12:00:${String(59 - n).padStart(2, '0')}.12345678`, locationName: 'Synthetic Harbour', userName: 'Synthetic_Account',
  requestName: 'Synthetic operation', httpMethod: 'POST', url: 'https://example.invalid/synthetic', statusCode: 200, executionTime: 10 + n, totalRecords: 3, ...extra });
const page = (items, more = false, total = items.length) => ({ items, limit: 50, count: items.length, hasMore: more, offset: 0, totalRecords: total });
const ID = '00000000-0000-4000-8000-000000000001';
const LONG = '{"items":[{"synthetic":12345678901234567890,"b":1},\n  {"a":"Synthetic Æ"}]}';

// Serves Oracle's list of APIs, a list of calls and stored payloads. Only the read routes
// exist: anything else, and anything but GET, fails the test.
async function server(t, overrides = {}) {
  const sent = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    assert.doesNotMatch(req.url, /columns|debug/);
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
    sent.push(req.url.slice(BASE.length));
    if (req.url === BASE) return overrides.apis ? overrides.apis(send) : send(apis);
    const stored = /^\/(synthA|synthb)\/(request|response)\/([A-Za-z0-9-]+)\?isDownload=(true|false)$/.exec(req.url.slice(BASE.length));
    if (stored) return overrides.payload(send, { kind: stored[2], id: stored[3], download: stored[4] === 'true' });
    const list = /^\/(synthA|synthb)\?(.*)$/.exec(req.url.slice(BASE.length));
    if (list) return overrides.list ? overrides.list(send, new URLSearchParams(list[2])) : send(page([call(1), call(2)]));
    send({ code: 'SYNTHETIC_MISSING' }, 404);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, sent };
}
const data = result => JSON.parse(result.stdout).data;
const exists = file => fs.access(file).then(() => true, () => false);
const WINDOW = ['--from', '2026-01-31T12:00', '--to', '2026-01-31T12:05'];

test('the window is whole UTC days or two instants, and is always required', () => {
  assert.deepEqual(parseWindow({ date: '2026-01-31' }), { from: '2026-01-31T00:00:00', to: '2026-02-01T00:00:00' });
  assert.deepEqual(parseWindow({ date: ' 2026-02-27..2026-03-01 ' }), { from: '2026-02-27T00:00:00', to: '2026-03-02T00:00:00' });
  assert.deepEqual(parseWindow({ date: '2024-02-29..2024-02-29' }), { from: '2024-02-29T00:00:00', to: '2024-03-01T00:00:00' });
  assert.deepEqual(parseWindow({ from: '2026-01-31T08:00', to: '2026-01-31 08:15:30Z' }), { from: '2026-01-31T08:00:00', to: '2026-01-31T08:15:30' });
  for (const bad of [{}, { from: '2026-01-31T08:00' }, { to: '2026-01-31T08:00' }, { date: '2026-01-31', from: '2026-01-31T08:00', to: '2026-01-31T09:00' }, { date: '2026-02-30' }, { date: '2026-1-31' },
    { date: '2026-01-31..2026-01-30' }, { date: '2026-01-01..2026-01-02..2026-01-03' }, { date: 'yesterday' }, { date: '2026-01-31T08:00' }, { from: '2026-01-31', to: '2026-02-01' },
    { from: '2026-01-31T08:00', to: '2026-01-31T08:00' }, { from: '2026-01-31T09:00', to: '2026-01-31T08:00' }, { from: '2026-01-31T24:00', to: '2026-02-01T01:00' }, { from: '2026-01-31T08:00+01:00', to: '2026-01-31T09:00' },
    { from: '2026-01-31T08:00:00.5', to: '2026-01-31T09:00' }]) assert.throws(() => parseWindow(bad), { exitCode: 6 }, JSON.stringify(bad));
});

test('the four filters are sent under Oracle\'s names, each in the form the portal sends', () => {
  assert.deepEqual(parseFilters({}), {});
  assert.deepEqual(parseFilters({ method: 'post', status: '404', location: ' Harbour Æ', at: '2026-01-31T08:30:22' }), { httpMethod: 'POST', statusCode: '404', locationName: ' Harbour Æ', requestDateTime: '01/31/2026 08:30:22' });
  for (const bad of [{ method: 'GET,POST' }, { method: '' }, { status: '20' }, { status: '2xx' }, { status: '600' }, { location: ' ' }, { location: '' }, { location: 'a\nb' }, { location: 'x'.repeat(101) }, { at: '2026-01-31T08:30' }, { at: '01/31/2026 08:30:22' }, { at: '2026-01-31' }])
    assert.throws(() => parseFilters(bad), { exitCode: 6 }, JSON.stringify(bad));
  assert.equal(listQuery({ from: '2026-01-31T00:00:00', to: '2026-02-01T00:00:00' }, { locationName: 'a b&c', requestDateTime: '01/31/2026 08:30:22' }, 50, 100),
    'startDate=2026-01-31T00%3A00%3A00&endDate=2026-02-01T00%3A00%3A00&locationName=a+b%26c&requestDateTime=01%2F31%2F2026+08%3A30%3A22&limit=50&offset=100');
  assert.equal(DEFAULT_LIMIT, 50); assert.equal(MAX_LIMIT, 500);
});

test('Oracle\'s answers are read strictly, and a row passes on only the known fields', () => {
  assert.deepEqual(parseApis(apis), apis);
  assert.deepEqual(parseApis([{ apiAccountId: 'synthA', other: { nested: true }, apiAccountName: 7 }]), [{ apiAccountId: 'synthA' }]);
  for (const bad of [{}, null, [null], [{ apiAccountId: 7 }], [{ apiAccountId: '../x' }], [{}]]) assert.throws(() => parseApis(bad), { exitCode: 11 });
  const read = readPage(page([call(1, { errorMessage: 'Synthetic failure', sourceIP: '192.0.2.1', queryParameters: 'a=1', responseJsonPayload: 'SYNTHETIC-PAYLOAD', unknownField: 'x', nested: { a: 1 }, executionTime: null })], true, 9));
  assert.deepEqual(read, { totalRecords: 9, hasMore: true, calls: [{ requestId: ID, requestDateTime: '2026-01-31T12:00:58.12345678', requestName: 'Synthetic operation', httpMethod: 'POST', statusCode: 200, errorMessage: 'Synthetic failure',
    locationName: 'Synthetic Harbour', userName: 'Synthetic_Account', sourceIP: '192.0.2.1', url: 'https://example.invalid/synthetic', queryParameters: 'a=1' }] });
  for (const bad of [null, [], { items: [] }, { items: [], totalRecords: 0 }, { items: {}, totalRecords: 0, hasMore: false }, { items: [{}], totalRecords: 1, hasMore: false }, { items: [{ requestId: '' }], totalRecords: 1, hasMore: false }])
    assert.throws(() => readPage(bad), { exitCode: 11 });
  assert.deepEqual(readStored({ requestId: ID, jsonPayload: '{}', moreThanNRecords: true }), { text: '{}', flagged: true });
  assert.deepEqual(readStored({ moreThanNRecords: false }), { text: '', flagged: false });
  for (const bad of [null, {}, { jsonPayload: '{}' }, { jsonPayload: { a: 1 }, moreThanNRecords: false }, { jsonPayload: '{}', moreThanNRecords: 'false' }]) assert.throws(() => readStored(bad), { exitCode: 11 });
});

test('a JSON payload goes into the envelope character for character; anything else as a string', () => {
  const json = payloadEnvelope('api-activity response', { requestId: ID, json: true }, ` ${LONG}\n`, true);
  assert.ok(json.includes(`"payload": ${LONG}\n  }\n}\n`)); assert.ok(json.includes('12345678901234567890'));
  assert.deepEqual(Object.keys(JSON.parse(json).data), ['requestId', 'json', 'payload']); assert.equal(JSON.parse(json).data.payload.items[1].a, 'Synthetic Æ');
  const cut = '{"items":[{"synthetic":true},', text = payloadEnvelope('api-activity response', { json: false }, cut, false);
  assert.equal(JSON.parse(text).data.payload, cut); assert.equal(JSON.parse(text).command, 'api-activity response');
});

test('apis lists what Oracle offers, and --api is checked against it before anything is read', async t => {
  const s = await server(t);
  const listed = await s.run(['api-activity', 'apis']);
  assert.equal(listed.code, 0, listed.stderr); assert.equal(data(listed).count, 2); assert.deepEqual(data(listed).apis, apis); assert.equal(data(listed).company, 'test-enterprise@127.0.0.1');
  assert.ok(listed.stdout.split('\n').includes('      { "apiAccountId": "synthb", "apiAccountName": "SYNTHB", "apiAccountDescription": "Synthetic API B", "isDebugEnabled": false }'));
  const unknown = await s.run(['api-activity', 'list', '--api', 'nope', ...WINDOW]);
  assert.equal(unknown.code, 6); assert.equal(unknown.stdout, ''); assert.match(unknown.stderr, /keeps no API log named \\"nope\\".*nothing was read.*--api takes one of: synthA, synthb\./);
  assert.equal((await s.run(['api-activity', 'response', ID, '--api', 'nope'])).code, 6);
  assert.deepEqual(s.sent, ['', '', '']);
  // Upper and lower case are treated alike, and Oracle's own spelling goes into the path.
  const spelled = await s.run(['api-activity', 'list', '--api', 'SYNTHa', ...WINDOW]);
  assert.equal(spelled.code, 0, spelled.stderr); assert.equal(data(spelled).api, 'synthA'); assert.match(s.sent[4], /^\/synthA\?/);
  const dry = await s.run(['api-activity', 'apis', '--dry-run']);
  assert.equal(data(dry).networkSent, false); assert.equal(data(dry).url, `${s.url}${BASE}`); assert.equal(s.sent.length, 5);
});

test('a list of APIs that Oracle does not deliver, or that cannot be read, stops the command', async t => {
  let answer = send => send({ code: 'SYNTHETIC_DENIED' }, 403);
  const s = await server(t, { apis: send => answer(send) });
  const denied = await s.run(['api-activity', 'list', '--api', 'synthA', ...WINDOW]);
  assert.equal(denied.code, 11); assert.equal(denied.stdout, '{"code":"SYNTHETIC_DENIED"}'); assert.match(denied.stderr, /did not deliver its list of APIs; its answer is printed unchanged\. Nothing else was sent/);
  answer = send => send({ code: 'AUTHENTICATION_INVALID' }, 401);
  assert.equal((await s.run(['api-activity', 'apis'])).code, 9);
  answer = send => send({ items: 'SYNTHETIC-PRIVATE' });
  const odd = await s.run(['api-activity', 'request', ID, '--api', 'synthA']);
  assert.equal(odd.code, 11); assert.equal(odd.stdout, ''); assert.match(odd.stderr, /unexpected shape; contents withheld/); assert.doesNotMatch(odd.stderr, /SYNTHETIC-PRIVATE/);
  assert.deepEqual(s.sent, ['', '', '']);
});

test('list sends the window, the filters and the page, and prints one curated page', async t => {
  const queries = [];
  const s = await server(t, { list: (send, query) => { queries.push(query.toString());
    if (query.get('offset') === '900') return send({ items: [], limit: 50, count: 0, hasMore: false, offset: 900, totalRecords: 0 });
    send(page([call(1, { errorMessage: 'Synthetic failure', statusCode: 400, responseJsonPayload: 'SYNTHETIC-PAYLOAD' }), call(2, { sourceIP: '192.0.2.1', locationName: undefined })], query.get('limit') === '2', 7)); } });
  const first = await s.run(['api-activity', 'list', '--api', 'synthb', '--date', '2026-01-30..2026-01-31', '--limit', '2']);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(queries[0], 'startDate=2026-01-30T00%3A00%3A00&endDate=2026-02-01T00%3A00%3A00&limit=2&offset=0');
  const { calls, ...head } = data(first);
  assert.deepEqual(head, { company: 'test-enterprise@127.0.0.1', api: 'synthb', window: { from: '2026-01-30T00:00:00', to: '2026-02-01T00:00:00', timeZone: 'UTC' }, limit: 2, offset: 0, count: 2, totalRecords: 7, hasMore: true, nextOffset: 2 });
  assert.deepEqual(calls[0], { requestId: ID, requestDateTime: '2026-01-31T12:00:58.12345678', requestName: 'Synthetic operation', httpMethod: 'POST', statusCode: 400, errorMessage: 'Synthetic failure', executionTime: 11,
    locationName: 'Synthetic Harbour', userName: 'Synthetic_Account', url: 'https://example.invalid/synthetic' });
  assert.equal(calls[1].sourceIP, '192.0.2.1'); assert.ok(!('locationName' in calls[1]));
  assert.doesNotMatch(first.stdout, /SYNTHETIC-PAYLOAD/); // one call per line, and nothing Oracle might add to a row
  assert.equal(first.stdout.split('\n').filter(line => line.startsWith('      { "requestId": ')).length, 2);
  assert.match(first.stderr, /\[ra api-activity list apis\] HTTP 200\n\[ra api-activity list\] HTTP 200\n$/);

  const filtered = await s.run(['api-activity', 'list', '--api', 'synthb', ...WINDOW, '--method', 'post', '--status', '400', '--location', 'har bour', '--at', '2026-01-31T12:00:58', '--offset', '50', '--quiet']);
  assert.equal(filtered.code, 0, filtered.stderr); assert.equal(filtered.stderr, '');
  assert.equal(queries[1], 'startDate=2026-01-31T12%3A00%3A00&endDate=2026-01-31T12%3A05%3A00&httpMethod=POST&statusCode=400&locationName=har+bour&requestDateTime=01%2F31%2F2026+12%3A00%3A58&limit=50&offset=50');
  assert.deepEqual(data(filtered).filters, { httpMethod: 'POST', statusCode: '400', locationName: 'har bour', requestDateTime: '01/31/2026 12:00:58' });
  assert.equal(data(filtered).hasMore, false); assert.equal(data(filtered).nextOffset, null); assert.equal(data(filtered).offset, 50); assert.ok(!('note' in data(filtered)));

  // Oracle reports a total of 0 for a page past the last call; the output says so.
  const past = data(await s.run(['api-activity', 'list', '--api', 'synthb', ...WINDOW, '--offset', '900']));
  assert.equal(past.count, 0); assert.equal(past.totalRecords, 0); assert.equal(past.nextOffset, null); assert.match(past.note, /not the number of calls in the window/); assert.deepEqual(past.calls, []);
});

test('what list can refuse offline is refused before anything is sent, and a dry run sends nothing', async t => {
  const s = await server(t);
  for (const bad of [['--date', '2026-01-31'], ['--api', 'synthA'], ['--api', 'a/b', ...WINDOW], ['--api', 'synthA', '--date', '2026-01-31', ...WINDOW], ['--api', 'synthA', '--date', '2026-13-01'],
    ['--api', 'synthA', ...WINDOW, '--limit', '0'], ['--api', 'synthA', ...WINDOW, '--limit', '501'], ['--api', 'synthA', ...WINDOW, '--limit', '5.5'], ['--api', 'synthA', ...WINDOW, '--offset', '-1'],
    ['--api', 'synthA', ...WINDOW, '--status', 'ok'], ['--api', 'synthA', ...WINDOW, '--location', '  '], ['--api', 'synthA', ...WINDOW, '--at', '12:00:58'], ['--api', 'synthA', ...WINDOW, '--timeout', '0']]) {
    const result = await s.run(['api-activity', 'list', ...bad]);
    assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, '');
  }
  const dry = await s.run(['api-activity', 'list', '--api', 'anything', '--date', '2026-01-31', '--dry-run']);
  assert.equal(dry.code, 0, dry.stderr); assert.equal(data(dry).networkSent, false);
  assert.deepEqual(data(dry).requests.map(request => `${request.method} ${request.url}`), [`GET ${s.url}${BASE}`, `GET ${s.url}${BASE}/anything?startDate=2026-01-31T00%3A00%3A00&endDate=2026-02-01T00%3A00%3A00&limit=50&offset=0`]);
  assert.match(data(dry).note, /checked against Oracle's list of APIs on a real run/);
  assert.equal(s.sent.length, 0);
});

test('an answer Oracle refuses, cannot be read or does not arrive is never dressed up as a list', async t => {
  let answer;
  const s = await server(t, { list: send => answer(send) });
  const run = () => s.run(['api-activity', 'list', '--api', 'synthA', ...WINDOW, '--timeout', '1']);
  answer = send => send('{"status":400,"code":"VALIDATION_ERRORS"}', 400);
  const refused = await run();
  assert.equal(refused.code, 11); assert.equal(refused.stdout, '{"status":400,"code":"VALIDATION_ERRORS"}');
  assert.match(refused.stderr, /its answer is printed unchanged\. Oracle answers HTTP 400 \(VALIDATION_ERRORS\), without saying why, for a window that starts before 00:00 UTC six days before today/);
  answer = send => send({ code: 'AUTHENTICATION_INVALID' }, 401);
  assert.equal((await run()).code, 9);
  answer = send => send({ items: [{ requestId: 7, secret: 'SYNTHETIC-PRIVATE' }], totalRecords: 1, hasMore: false });
  const odd = await run();
  assert.equal(odd.code, 11); assert.equal(odd.stdout, ''); assert.doesNotMatch(odd.stderr, /SYNTHETIC-PRIVATE/);
  answer = () => {}; // Oracle does not answer in time
  const late = await run();
  assert.equal(late.code, 10); assert.equal(late.stdout, ''); assert.match(late.stderr, /no retry was made.*narrow it with --from and --to, or raise --timeout/);
  assert.equal(s.sent.filter(sent => sent.startsWith('/synthA?')).length, 4); // nothing was sent twice
});

test('a payload is read as preview, and as download only when Oracle marks the preview', async t => {
  const stored = { plain: { jsonPayload: LONG, moreThanNRecords: false }, cut: { jsonPayload: '{"items":[{"synthetic":true},', moreThanNRecords: true }, whole: { jsonPayload: '{"items":[{"synthetic":true},{"synthetic":false}]}', moreThanNRecords: true },
    text: { jsonPayload: 'Synthetic plain text Æ', moreThanNRecords: false }, none: { jsonPayload: NOTHING_STORED, moreThanNRecords: false } };
  const s = await server(t, { payload: (send, { kind, id, download }) => {
    if (id === 'missing') return send('{"status":500,"code":"UNEXPECTED_SERVER_ERROR"}', 500);
    if (id === 'broken' && download) return send('{"code":"SYNTHETIC_DOWNLOAD_FAILED"}', 500);
    if (id === 'huge' && download) return send({ requestId: id, jsonPayload: 'a'.repeat(17 * 1024 * 1024), moreThanNRecords: true });
    send({ requestId: id, ...(id === 'plain' ? stored.plain : id === 'text' ? stored.text : id === 'none' ? stored.none : download ? stored.whole : stored.cut), kindSeen: kind });
  } });
  const routes = () => s.sent.splice(0).filter(Boolean);

  const plain = await s.run(['api-activity', 'response', 'plain', '--api', 'synthA']);
  assert.equal(plain.code, 0, plain.stderr);
  assert.ok(plain.stdout.includes(`"payload": ${LONG}\n`)); // as stored: the long number and the line break survive
  const { payload, ...head } = data(plain);
  assert.deepEqual(head, { company: 'test-enterprise@127.0.0.1', api: 'synthA', requestId: 'plain', payloadOf: 'response', form: 'preview', moreThanNRecords: false, truncated: false, stored: true, json: true, characters: LONG.length });
  assert.equal(payload.items[1].a, 'Synthetic Æ');
  assert.deepEqual(routes(), ['/synthA/response/plain?isDownload=false']);
  assert.match(plain.stderr, /\[ra api-activity response apis\] HTTP 200\n\[ra api-activity response preview\] HTTP 200\n$/);

  const whole = data(await s.run(['api-activity', 'request', 'big', '--api', 'synthA']));
  assert.equal(whole.form, 'download'); assert.equal(whole.moreThanNRecords, true); assert.equal(whole.truncated, false); assert.equal(whole.json, true); assert.equal(whole.payloadOf, 'request');
  assert.deepEqual(whole.payload, { items: [{ synthetic: true }, { synthetic: false }] }); assert.ok(!('note' in whole));
  assert.deepEqual(routes(), ['/synthA/request/big?isDownload=false', '/synthA/request/big?isDownload=true']);

  const preview = data(await s.run(['api-activity', 'response', 'big', '--api', 'synthA', '--preview']));
  assert.equal(preview.form, 'preview'); assert.equal(preview.moreThanNRecords, true); assert.equal(preview.truncated, true); assert.equal(preview.json, false);
  assert.equal(preview.payload, stored.cut.jsonPayload); assert.match(preview.note, /cut this preview off: it is not the whole response\. Run the command without --preview/);
  assert.deepEqual(routes(), ['/synthA/response/big?isDownload=false']);

  const text = data(await s.run(['api-activity', 'response', 'text', '--api', 'synthA']));
  assert.equal(text.json, false); assert.equal(text.payload, 'Synthetic plain text Æ'); assert.equal(text.truncated, false); assert.equal(text.stored, true);

  // Oracle's answer when it has nothing stored is named for what it is, and never saved as a payload.
  const target = path.join(s.directory, 'nothing.json');
  const none = data(await s.run(['api-activity', 'request', 'none', '--api', 'synthA', '--out', target]));
  assert.equal(none.stored, false); assert.equal(none.payload, NOTHING_STORED); assert.match(none.note, /no request stored for this requestId; no file was written\. .*a requestId it does not know under --api synthA/);
  assert.equal(await exists(target), false);
  routes();

  const missing = await s.run(['api-activity', 'request', 'missing', '--api', 'synthA', '--out', target]);
  assert.equal(missing.code, 11); assert.equal(missing.stdout, '{"status":500,"code":"UNEXPECTED_SERVER_ERROR"}'); assert.equal(await exists(target), false);
  assert.match(missing.stderr, /did not deliver the preview; its answer is printed unchanged and no file was written/);
  // A download that fails is not replaced by the cut-off preview.
  const broken = await s.run(['api-activity', 'response', 'broken', '--api', 'synthA', '--out', target]);
  assert.equal(broken.code, 11); assert.equal(broken.stdout, '{"code":"SYNTHETIC_DOWNLOAD_FAILED"}'); assert.equal(await exists(target), false); assert.match(broken.stderr, /did not deliver the download/);
  // Nor is a download too large to read.
  const huge = await s.run(['api-activity', 'response', 'huge', '--api', 'synthA', '--out', target]);
  assert.equal(huge.code, 11); assert.equal(huge.stdout, ''); assert.equal(await exists(target), false);
  assert.match(huge.stderr, /download is larger than 16 MiB, more than this command reads; nothing was delivered and no file was written.*Add --preview/);
});

test('--out saves the payload exactly as Oracle sent it and prints a receipt', async t => {
  const body = ' {"synthetic":12345678901234567890,\r\n "name":"Synthetic Æ"}\n';
  const s = await server(t, { payload: (send, { id, download }) => send({ requestId: id, jsonPayload: id === 'big' && !download ? '{"cut":' : body, moreThanNRecords: id === 'big' }) });
  const target = path.join(s.directory, 'synthetic-response.json');
  const saved = await s.run(['api-activity', 'response', 'big', '--api', 'synthA', '--out', target]);
  assert.equal(saved.code, 0, saved.stderr);
  assert.deepEqual(data(saved), { company: 'test-enterprise@127.0.0.1', api: 'synthA', requestId: 'big', payloadOf: 'response', form: 'download', moreThanNRecords: true, truncated: false, stored: true, json: true, characters: body.length,
    file: target, bytes: Buffer.byteLength(body) });
  assert.equal(await fs.readFile(target, 'utf8'), body); assert.doesNotMatch(saved.stdout, /Synthetic Æ/);
  const before = s.sent.length;
  const again = await s.run(['api-activity', 'response', 'plain', '--api', 'synthA', '--out', target]);
  assert.equal(again.code, 6); assert.match(again.stderr, /exists; nothing was read/); assert.equal(s.sent.length, before);
  const cut = await s.run(['api-activity', 'response', 'big', '--api', 'synthA', '--out', target, '--force', '--preview']);
  assert.equal(cut.code, 0, cut.stderr); assert.equal(data(cut).truncated, true); assert.equal(data(cut).json, false); assert.equal(await fs.readFile(target, 'utf8'), '{"cut":');
  for (const bad of [['response', '../x', '--api', 'synthA'], ['request', 'a b', '--api', 'synthA'], ['request', ID], ['request', ID, '--api', 'synthA', '--force'], ['response']])
    assert.equal((await s.run(['api-activity', ...bad])).code, 6, bad.join(' '));
  const dry = data(await s.run(['api-activity', 'request', ID, '--api', 'synthA', '--dry-run']));
  assert.deepEqual(dry.requests.map(request => request.url.slice(s.url.length + BASE.length)), ['', `/synthA/request/${ID}?isDownload=false`, `/synthA/request/${ID}?isDownload=true`]);
  assert.equal(data(await s.run(['api-activity', 'request', ID, '--api', 'synthA', '--preview', '--dry-run'])).requests.length, 2);
  assert.equal(s.sent.length, before + 2);
});

test('every command in the api-activity guide is accepted, and none of them needs the network to be checked', async t => {
  const s = await server(t);
  const guide = await fs.readFile(guideFile('api-activity'), 'utf8');
  const commands = guide.split('\n').filter(line => /^ra api-activity /.test(line) && !line.includes('<')).map(line => line.replace(/\s+#.*$/, ''));
  assert.ok(commands.length >= 8, `only ${commands.length} examples found`);
  for (const command of commands) {
    const result = await s.run([...command.split(/\s+/).slice(1), '--dry-run']);
    assert.equal(result.code, 0, `${command}\n${result.stderr}`);
  }
  // The guide and the help name the same limits as the code.
  assert.match(guide, /from 1 to 500; the default is 50/); assert.match(guide, /There is no information to display/);
  const help = (await s.run(['api-activity', 'list', '--help'])).stdout;
  assert.match(help, /Calls per page, 1 to 500 \(default: "50"\)/); assert.match(help, /All times\s+are UTC/);
  assert.equal(s.sent.length, 0);
});
