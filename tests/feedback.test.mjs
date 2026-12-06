import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CATEGORIES, DEFAULT_URL, MAX_BYTES, MAX_UNITS, buildBody, checkMessage, checkSize, feedbackUrl, osFamily, secretsIn } from '../dist/feedback.js';
import { guideFile } from '../dist/docs.js';

const version = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A Feedback service on loopback that records every request and answers as told. The
// command is always pointed at it: no test reaches the real service.
async function service(t, answer = () => 204) {
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    received.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
    const status = answer(received.length);
    if (status === 'hang') return;
    res.writeHead(status); res.end(status === 204 ? undefined : '{"error":"synthetic"}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ra-feedback-'));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${server.address().port}`;
  // An empty state directory: the command must not need, or read, a saved login.
  const run = (args, { env = {}, input } = {}) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['tests/cli-runner.mjs', directory, 'feedback', 'send', ...args], { env: { ...process.env, RA_FEEDBACK_URL: url, ...env } });
    const out = [], err = [];
    child.stdout.on('data', b => out.push(b)); child.stderr.on('data', b => err.push(b));
    child.on('error', reject); child.on('close', code => resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
    child.stdin.end(input);
  });
  return { url, received, directory, run };
}
const data = result => JSON.parse(result.stdout).data;
const error = result => JSON.parse(result.stderr.trim().split('\n').at(-1)).error;

test('the body is the service\'s convention plus the OS family and the Node major version, and nothing else', () => {
  const body = buildBody('Synthetic remark', 'idea', '00000000-0000-4000-8000-000000000001', new Date('2026-01-31T12:34:56.789Z'), 'darwin', '22.23.2');
  assert.deepEqual(body, { schemaVersion: 1, product: 'ra-cli', productVersion: version, category: 'idea', message: 'Synthetic remark',
    submittedAtUtc: '2026-01-31T12:34:56Z', submissionId: '00000000-0000-4000-8000-000000000001', os: 'macos', nodeMajor: 22 });
  assert.deepEqual(['win32', 'darwin', 'linux', 'freebsd', 'aix'].map(osFamily), ['windows', 'macos', 'linux', 'other', 'other']);
  assert.deepEqual(CATEGORIES, ['bug', 'idea', 'question', 'praise', 'other', 'test']);
});

test('the address is the service\'s own unless RA_FEEDBACK_URL replaces it, and only an https origin is taken', () => {
  assert.equal(DEFAULT_URL, 'https://feedback.muneris.cloud');
  assert.equal(feedbackUrl(undefined), 'https://feedback.muneris.cloud/'); assert.equal(feedbackUrl(' '), 'https://feedback.muneris.cloud/');
  assert.equal(feedbackUrl('https://feedback.example.invalid/'), 'https://feedback.example.invalid/');
  assert.equal(feedbackUrl('http://127.0.0.1:9'), 'http://127.0.0.1:9/');
  for (const bad of ['http://feedback.example.invalid', 'https://feedback.example.invalid/api', 'https://feedback.example.invalid/?a=1', 'https://user:pw@feedback.example.invalid', 'https://feedback.example.invalid/#x', 'ftp://feedback.example.invalid', 'feedback.muneris.cloud'])
    assert.throws(() => feedbackUrl(bad), { exitCode: 6 }, bad);
});

test('text that looks like a secret is refused, and what was found is named without repeating it', () => {
  const jwt = `eyJ${'a'.repeat(20)}.${'b'.repeat(20)}.${'c'.repeat(20)}`;
  const cases = [[`token ${jwt}`, /JWT/], ['Authorization: Bearer SyntheticSyntheticSynthetic123', /bearer/], ['https://idm.example.invalid/oidc-ui/?root=setpwd&token=SyntheticToken123', /link that carries/],
    ['https://example.invalid/cb?code=Synthetic', /link that carries/], ['password=Synthetic1', /name=value/], ['client_secret = abc', /name=value/], ['{"idToken":"Synthetic"}', /JSON field/],
    ['-----BEGIN RSA PRIVATE KEY-----', /private key/]];
  for (const [text, what] of cases) {
    assert.match(secretsIn(text).join(' '), what, text);
    assert.throws(() => checkMessage(text), error => error.exitCode === 6 && !error.message.includes(text.slice(-10)), text);
  }
  // Ordinary words about secrets are not secrets.
  for (const text of ['The ID token expired after an hour; login again worked.', 'password: I forgot it, reset-password helped', 'https://example.invalid/docs?page=2', 'A token of thanks']) assert.deepEqual(secretsIn(text), [], text);
  for (const bad of ['', '   \n', 'broken \uD800 text']) assert.throws(() => checkMessage(bad), { exitCode: 6 });
});

test('the service\'s two limits are checked on the whole body before anything is sent', () => {
  assert.equal(MAX_BYTES, 98_304); assert.equal(MAX_UNITS, 32_768);
  const body = message => JSON.stringify(buildBody(message, 'bug', '00000000-0000-4000-8000-000000000001'));
  assert.doesNotThrow(() => checkSize(body('a'.repeat(30_000)), 'a'.repeat(30_000)));
  assert.throws(() => checkSize(body('a'.repeat(32_600)), 'a'.repeat(32_600)), error => error.exitCode === 6 && /too long.*32600 characters/.test(error.message) && /at most about 32\d\d\d characters/.test(error.hint));
  // Characters of three UTF-8 bytes reach the byte limit first.
  const wide = '€'.repeat(32_700);
  assert.throws(() => checkSize(body(wide), wide), { exitCode: 6 });
});

test('a dry run shows the exact body and sends nothing, with no saved login', async t => {
  const s = await service(t);
  const result = await s.run(['--message', 'Synthetic remark Æ', '--category', 'Idea', '--dry-run']);
  assert.equal(result.code, 0, result.stderr);
  const { body, ...rest } = data(result);
  assert.deepEqual(Object.keys(body), ['schemaVersion', 'product', 'productVersion', 'category', 'message', 'submittedAtUtc', 'submissionId', 'os', 'nodeMajor']);
  assert.equal(body.message, 'Synthetic remark Æ'); assert.equal(body.category, 'idea'); assert.match(body.submissionId, UUID); assert.match(body.submittedAtUtc, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(body.os, osFamily()); assert.equal(body.nodeMajor, Number(process.versions.node.split('.')[0]));
  assert.deepEqual({ ...rest, note: undefined }, { dryRun: true, networkSent: false, method: 'POST', url: `${s.url}/`, contentType: 'application/json; charset=utf-8', bytes: Buffer.byteLength(JSON.stringify(body)), note: undefined });
  assert.equal(data(await s.run(['--message', 'x', '--dry-run'])).body.category, 'other');
  const real = await s.run(['--message', 'x', '--dry-run'], { env: { RA_FEEDBACK_URL: '' } });
  assert.equal(data(real).url, 'https://feedback.muneris.cloud/'); // shown, not contacted
  assert.equal(s.received.length, 0);
  assert.deepEqual(await fs.readdir(s.directory), []); // nothing read or written in the state folder
});

test('a send posts the body once to the root, and only 204 counts as stored', async t => {
  const s = await service(t);
  const result = await s.run(['--message', 'Synthetic: checks find said exit 11', '--category', 'bug']);
  assert.equal(result.code, 0, result.stderr); assert.match(result.stderr, /\[ra feedback send\] HTTP 204\n$/);
  assert.equal(s.received.length, 1);
  const [sent] = s.received;
  assert.equal(sent.method, 'POST'); assert.equal(sent.url, '/'); assert.equal(sent.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(sent.headers.cookie, undefined); assert.equal(sent.headers.authorization, undefined);
  assert.deepEqual(Object.keys(sent.headers).sort(), ['accept-encoding', 'connection', 'content-length', 'content-type', 'host', 'user-agent']);
  const shown = data(result);
  assert.equal(shown.stored, true); assert.equal(shown.status, 204); assert.equal(shown.url, `${s.url}/`);
  assert.equal(JSON.stringify(shown.body), sent.body); // what is shown is exactly what was sent
  assert.equal(JSON.parse(sent.body).category, 'bug');
});

test('the text comes from --message, a file or standard input, and is never lost when it is not stored', async t => {
  const s = await service(t, n => [503, 'hang', 413, 400, 404, 302, 204][n - 1]);
  const file = path.join(s.directory, '..', `${path.basename(s.directory)}-remark.txt`);
  t.after(() => fs.rm(file, { force: true }));
  await fs.writeFile(file, '\uFEFFSynthetic remark from a file\nsecond line\n');

  const busy = await s.run(['--message-file', file]);
  assert.equal(busy.code, 11); assert.equal(busy.stdout, '');
  let e = error(busy);
  assert.match(e.message, /not stored: .*storage is unavailable .*HTTP 503/); assert.match(e.hint, new RegExp(`Try again later .*--submission-id ${e.details.submissionId}`));
  assert.equal(e.details.message, 'Synthetic remark from a file\nsecond line\n'); assert.equal(e.details.file, file); assert.equal(e.details.status, 503);
  const id = e.details.submissionId;

  // The same remark again, with the ID of the failed attempt; the service does not answer in time.
  const late = await s.run(['--message-file', file, '--submission-id', id.toUpperCase(), '--timeout', '1']);
  assert.equal(late.code, 10); e = error(late);
  assert.match(e.message, /may or may not have been stored; ra did not try again/); assert.match(e.hint, new RegExp(`--submission-id ${id}`)); assert.equal(e.details.submissionId, id);
  assert.equal(JSON.parse(s.received[1].body).submissionId, id);

  for (const [status, pattern] of [[413, /too large/], [400, /malformed/], [404, /does not take feedback .*RA_FEEDBACK_URL/], [302, /redirect .*does not follow/]]) {
    const result = await s.run(['--message', 'Synthetic remark']);
    assert.equal(result.code, 11, String(status)); e = error(result);
    assert.match(e.message, pattern); assert.match(e.hint, /will not help/); assert.equal(e.details.message, 'Synthetic remark'); assert.equal(e.details.status, status);
  }
  const piped = await s.run(['--message-file', '-', '--category', 'question'], { input: 'Synthetic question from stdin' });
  assert.equal(piped.code, 0, piped.stderr); assert.equal(data(piped).body.message, 'Synthetic question from stdin');
  assert.equal(s.received.length, 7); // one request per command, never more
});

test('what can be refused offline is refused before anything is sent', async t => {
  const s = await service(t);
  const file = path.join(s.directory, '..', `${path.basename(s.directory)}-latin1.txt`);
  t.after(() => fs.rm(file, { force: true }));
  await fs.writeFile(file, Buffer.from([0x53, 0xe6, 0x0a]));
  const long = `${file}.long`;
  t.after(() => fs.rm(long, { force: true }));
  await fs.writeFile(long, 'x'.repeat(33_000));
  for (const args of [[], ['--message', 'a', '--message-file', file], ['--message', ' '], ['--message', 'x', '--category', 'complaint'], ['--message', 'x', '--submission-id', 'not-a-uuid'],
    ['--message', 'password=Synthetic1'], ['--message-file', long], ['--message-file', file], ['--message-file', path.join(s.directory, 'missing.txt')], ['--message', 'x', '--timeout', '0']]) {
    const result = await s.run(args);
    assert.equal(result.code, 6, args.join(' ').slice(0, 80)); assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /Synthetic1/);
  }
  const bad = await s.run(['--message', 'x'], { env: { RA_FEEDBACK_URL: 'https://feedback.example.invalid/api' } });
  assert.equal(bad.code, 6); assert.match(error(bad).message, /RA_FEEDBACK_URL/);
  assert.equal(s.received.length, 0);
});

test('the guide and the help say what is sent, and that nothing is sent unasked', async () => {
  const guide = await fs.readFile(guideFile('feedback'), 'utf8');
  for (const field of ['schemaVersion', 'product', 'productVersion', 'category', 'message', 'submittedAtUtc', 'submissionId', 'os', 'nodeMajor']) assert.ok(guide.includes(`\`${field}\``), field);
  assert.match(guide, /RA_FEEDBACK_URL/); assert.match(guide, /--dry-run/); assert.match(guide, /support@muneris\.dk/);
  const readme = await fs.readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /no telemetry/); assert.match(readme, /`ra feedback send` is the only thing/);
});
