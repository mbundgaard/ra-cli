import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { setup } from './helpers.mjs';
import { StateStore } from '../dist/state.js';
import { parseLink, checkHost, passwordFrom, readOwner, setPassword, tenantOf, policyRules, checkLength, MAX_PASSWORD_BYTES } from '../dist/password-link.js';

// Synthetic values only. The token has the form of Oracle's: base64 of "{uuid}.{letters and digits}".
const TENANT = '00000000-0000-4000-8000-0000000000ab';
const TOKEN = Buffer.from(`${TENANT}.SyntheticAbc1234`).toString('base64').replace(/=+$/, '');
const PASSWORD = 'Synthetic-Pa55word!';
const OWNER = { opUserId: '00000000-0000-4000-8000-0000000000aa', organizationId: 4242, orgName: 'Synthetic Enterprise', orgShortName: null,
  userName: 'SYNTHETIC_API_ACCOUNT', emailAddress: 'synthetic@example.invalid', language: null, landingPage: 'synthetic', firstName: null, lastName: null, isDenyListPwdPolicyEnabled: true };
const link = (origin, root = 'setpwd', token = TOKEN) => `${origin}/oidc-ui/?root=${root}&token=${token}`;
const secretFree = (text, ...extra) => { for (const secret of [TOKEN, PASSWORD, ...extra]) assert.ok(!text.includes(secret), 'a secret was printed'); };

// A login service on loopback. It answers usertokenvalidator and resetPwd as configured
// and records every request in full.
async function idm(t, { validator = send => send(OWNER), reset = send => send({ status: true }) } = {}) {
  const requests = [];
  const s = await setup(t, async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const entry = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() };
    requests.push(entry);
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
    assert.equal(req.method, 'POST');
    if (req.url.startsWith('/oidc-provider/v1/user/usertokenvalidator/')) return validator(send, entry, res);
    if (req.url === '/oidc-provider/v1/user/resetPwd') return reset(send, entry, res);
    send({ code: 'SYNTHETIC_MISSING' }, 404);
  });
  const run = (args, input) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['tests/cli-runner.mjs', s.directory, ...args]);
    const out = [], err = [];
    child.stdout.on('data', b => out.push(b)); child.stderr.on('data', b => err.push(b));
    child.on('error', reject); child.on('close', code => resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
    child.stdin.end(input);
  });
  const passwordFile = async (content = PASSWORD + '\n') => { const file = path.join(s.directory, 'new-password.txt'); await writeFile(file, content); return file; };
  return { ...s, requests, run, passwordFile };
}
// A terminal for setPassword: answers hidden prompts from a list and keeps what was said.
function terminal(answers = [], interactive = true, piped = Buffer.alloc(0)) {
  const said = [], asked = [];
  return { said, asked, interactive, piped: async () => piped, say: line => said.push(line),
    ask: async text => { asked.push(text.label); if (!answers.length) throw Object.assign(new Error('no answer'), { exitCode: 6 }); return answers.shift(); } };
}
const known = { builtIn: { mte2: 'https://ors-idm.mte2.oraclerestaurants.com' }, saved: ['https://idm.example.invalid'], savedUnreadable: false };

test('only Oracle\'s two link forms are read, and no refusal repeats any of the link', () => {
  assert.deepEqual(parseLink(link('https://idm.example.invalid')), { origin: 'https://idm.example.invalid', host: 'idm.example.invalid', kind: 'set', token: TOKEN, tenantId: TENANT });
  assert.deepEqual(parseLink(`  ${link('https://idm.example.invalid', 'resetpwd')}\n`).kind, 'reset');
  assert.equal(parseLink(link('http://127.0.0.1:9')).origin, 'http://127.0.0.1:9');
  const bad = [
    'not a link', link('http://idm.example.invalid'), link('https://user:pw@idm.example.invalid'), link('https://idm.example.invalid') + '#x',
    `https://idm.example.invalid/oidc-ui?root=setpwd&token=${TOKEN}`, `https://idm.example.invalid/other/?root=setpwd&token=${TOKEN}`,
    link('https://idm.example.invalid', 'login'), link('https://idm.example.invalid', 'SETPWD'), 'https://idm.example.invalid/oidc-ui/?root=setpwd',
    link('https://idm.example.invalid') + '&token=' + TOKEN, link('https://idm.example.invalid') + '&extra=1', link('https://idm.example.invalid') + '&root=resetpwd',
    link('https://idm.example.invalid', 'setpwd', TOKEN.slice(0, 30) + '+' + TOKEN.slice(30)), link('https://idm.example.invalid', 'setpwd', TOKEN + '%2F..'),
    link('https://idm.example.invalid', 'setpwd', 'short'), ftp(),
    // Tokens that do not decode to "{uuid}.{letters and digits}": refused before anything is sent.
    link('https://idm.example.invalid', 'setpwd', 'U3ludGhldGljVG9rZW4wMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAw'),
    link('https://idm.example.invalid', 'setpwd', Buffer.from(`${TENANT}SyntheticAbc1234`).toString('base64url')),
    link('https://idm.example.invalid', 'setpwd', Buffer.from(`${TENANT}.Synthetic Abc!`).toString('base64url')),
    link('https://idm.example.invalid', 'setpwd', Buffer.from(`not-a-uuid-at-all-0000000000000000.SyntheticAbc1234`).toString('base64url')),
  ];
  for (const text of bad) {
    assert.throws(() => parseLink(text), error => { assert.equal(error.exitCode, 6, text); secretFree(error.message + (error.hint ?? ''), 'pw@', '%2F..'); return true; });
  }
  function ftp() { return `ftp://idm.example.invalid/oidc-ui/?root=setpwd&token=${TOKEN}`; }
  // A link cut off at the & by a shell says what happened.
  assert.throws(() => parseLink('https://idm.example.invalid/oidc-ui/?root=setpwd'), { hint: /quotes/ });
});

test('the host must be a login service ra knows, or the one given with --auth-url', () => {
  assert.equal(checkHost(parseLink(link('https://ors-idm.mte2.oraclerestaurants.com')), known), 'built-in environment mte2');
  assert.equal(checkHost(parseLink(link('https://IDM.example.invalid:443')), known), 'a saved company');
  for (const origin of ['https://evil.example.invalid', 'https://ors-idm.mte2.oraclerestaurants.com.example.invalid', 'https://idm.example.invalid:8443', 'http://127.0.0.1:9']) {
    assert.throws(() => checkHost(parseLink(link(origin)), known), error => { assert.equal(error.exitCode, 6); assert.match(error.message, /not a login service ra knows/); assert.ok(error.message.includes(new URL(origin).host)); secretFree(error.message + error.hint); return true; }, origin);
  }
  assert.match(checkHost(parseLink(link('https://idm.example.invalid')), { ...known, savedUnreadable: true }), /saved/);
  assert.throws(() => checkHost(parseLink(link('https://other.example.invalid')), { ...known, savedUnreadable: true }), { hint: /could not be read/ });
  const other = parseLink(link('https://other.example.invalid'));
  assert.equal(checkHost(other, known, 'https://other.example.invalid/'), '--auth-url');
  assert.throws(() => checkHost(other, known, 'https://another.example.invalid'), { exitCode: 6, message: /not to the login service given with --auth-url/ });
  assert.throws(() => checkHost(other, known, 'https://other.example.invalid/oidc-ui'), { exitCode: 6, message: /without a path/ });
  assert.throws(() => checkHost(other, known, 'http://other.example.invalid'), { exitCode: 6 });
});

test('a password from a file or a pipe is one line of UTF-8, taken exactly', () => {
  assert.equal(passwordFrom(Buffer.from(PASSWORD), 'f'), PASSWORD);
  assert.equal(passwordFrom(Buffer.from(PASSWORD + '\r\n'), 'f'), PASSWORD);
  assert.equal(passwordFrom(Buffer.from('\ufeffSynthetic Æ pass'), 'f'), 'Synthetic Æ pass');
  const bad = [Buffer.alloc(0), Buffer.from('\n'), Buffer.from('two\nlines'), Buffer.from(PASSWORD + '\n\n'), Buffer.from(' ' + PASSWORD), Buffer.from(PASSWORD + ' \n'),
    Buffer.from('tab\there'), Buffer.from([0xff, 0xfe, 0x53, 0x00]), Buffer.from(PASSWORD, 'utf16le'), Buffer.from([0xc3, 0x28]), Buffer.alloc(MAX_PASSWORD_BYTES + 1, 0x61)];
  for (const bytes of bad) assert.throws(() => passwordFrom(bytes, 'The password file'), error => { assert.equal(error.exitCode, 6); secretFree(error.message + (error.hint ?? '')); assert.match(error.message, /nothing was sent/); return true; });
});

test('the validator\'s answer gives the IDs to send back and what is shown', () => {
  const owner = readOwner(Buffer.from(JSON.stringify(OWNER)));
  assert.deepEqual(owner, { opUserId: OWNER.opUserId, organizationId: 4242,
    account: { userName: OWNER.userName, emailAddress: OWNER.emailAddress, orgName: OWNER.orgName, isDenyListPwdPolicyEnabled: true } });
  for (const bad of ['[]', 'x', JSON.stringify({ ...OWNER, organizationId: '4242' }), '{"opUserId":"a","organizationId":12345678901234567890,"userName":"u"}', JSON.stringify({ ...OWNER, opUserId: '../x' }), JSON.stringify({ ...OWNER, userName: '' })])
    assert.throws(() => readOwner(Buffer.from(bad)), error => { assert.equal(error.exitCode, 11); assert.match(error.message, /contents withheld/); return true; });
});

test('a set link: asks whose link it is, then sets the password, exactly as the page does, with no cookie or login', async t => {
  const s = await idm(t), before = await readFile(s.store.file, 'utf8');
  const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
  assert.equal(result.code, 0, result.stderr);
  const data = JSON.parse(result.stdout).data;
  assert.deepEqual(data, { passwordSet: true, link: 'set', loginHost: new URL(s.url).host, loginHostKnownFrom: 'a saved company',
    account: { userName: OWNER.userName, emailAddress: OWNER.emailAddress, orgName: OWNER.orgName, isDenyListPwdPolicyEnabled: true }, oracle: { status: true },
    note: 'The password is set and the link is used up. The password was not printed or saved by ra.' });
  assert.equal(s.requests.length, 2);
  const [asked, set] = s.requests;
  assert.equal(asked.url, `/oidc-provider/v1/user/usertokenvalidator/${TOKEN}`); assert.equal(asked.body, '');
  for (const request of [asked, set]) {
    assert.equal(request.headers['content-type'], 'application/json'); assert.equal(request.headers['x-requested-with'], 'XMLHttpRequest');
    assert.equal(request.headers.cookie, undefined); assert.equal(request.headers.authorization, undefined);
  }
  assert.equal(asked.headers.reason, undefined); assert.equal(set.headers.reason, 'set');
  assert.equal(set.body, JSON.stringify({ opUserId: OWNER.opUserId, organizationId: 4242, currentPwd: PASSWORD, pwdResetToken: TOKEN }));
  assert.equal(set.headers.tenantid, TENANT); assert.equal(asked.headers.tenantid, undefined);
  assert.match(result.stderr, /\[ra password set link\] HTTP 200\n\[ra password set set\] HTTP 200\n/);
  secretFree(result.stdout + result.stderr);
  assert.equal(await readFile(s.store.file, 'utf8'), before, 'the saved state was changed');
  assert.ok(!(await readdir(s.directory)).some(name => name.endsWith('.lock')));
});

test('a reset link sends reason reset; the password can come from a pipe', async t => {
  const s = await idm(t);
  const result = await s.run(['password', 'set', '--link', link(s.url, 'resetpwd'), '--password-stdin', '--quiet'], PASSWORD + '\n');
  assert.equal(result.code, 0, result.stderr); assert.equal(result.stderr, '');
  assert.equal(JSON.parse(result.stdout).data.link, 'reset');
  assert.equal(s.requests[1].headers.reason, 'reset'); assert.equal(s.requests[1].headers.tenantid, TENANT);
  assert.equal(JSON.parse(s.requests[1].body).currentPwd, PASSWORD);
  secretFree(result.stdout);
});

test('at a terminal the link and the password are asked for hidden, the password twice, after the account is shown', async t => {
  const s = await idm(t), term = terminal([link(s.url), PASSWORD, PASSWORD]);
  const data = await setPassword(s.store, { quiet: true }, term);
  assert.equal(data.passwordSet, true);
  assert.equal(term.asked.length, 3); assert.match(term.asked[0], /Link .*hidden/); assert.match(term.asked[1], /New password .*hidden/);
  assert.equal(term.said.length, 1); assert.match(term.said[0], /sets the password of the account "SYNTHETIC_API_ACCOUNT" \("synthetic@example.invalid"\) in "Synthetic Enterprise"/);
  assert.equal(JSON.parse(s.requests[1].body).currentPwd, PASSWORD);
  secretFree(JSON.stringify(data) + term.said.join('\n'));
});

test('two different entries set nothing; the link stays usable', async t => {
  const s = await idm(t);
  await assert.rejects(setPassword(s.store, { link: link(s.url), quiet: true }, terminal([PASSWORD, PASSWORD + 'x'])),
    error => { assert.equal(error.exitCode, 6); assert.match(error.message, /differ; nothing was set and the link can still be used/); secretFree(error.message); return true; });
  assert.equal(s.requests.length, 1);
});

test('nothing is sent until there is a way to get the password; no password is ever an argument', async t => {
  const s = await idm(t), file = await s.passwordFile();
  for (const args of [[], ['--password-file', file, '--password-stdin'], ['--check', '--password-file', file], ['--check', '--password-stdin'], ['--password', PASSWORD], ['--link', link(s.url), '--password', PASSWORD],
    ['--link', link(s.url)], ['--link', link(s.url), '--password-file', path.join(s.directory, 'missing.txt')], ['--link', link(s.url), '--password-stdin']]) {
    const result = await s.run(['password', 'set', ...args]);
    assert.equal(result.code, 6, `${args.join(' ')}\n${result.stderr}`); assert.equal(result.stdout, ''); secretFree(result.stderr);
  }
  await writeFile(file, Buffer.from(PASSWORD, 'utf16le'));
  const utf16 = await s.run(['password', 'set', '--link', link(s.url), '--password-file', file]);
  assert.equal(utf16.code, 6); assert.match(utf16.stderr, /not UTF-8/);
  assert.equal(s.requests.length, 0);
  await assert.rejects(setPassword(s.store, { link: link(s.url), passwordStdin: true }, terminal()), { exitCode: 6, message: /standard input is a terminal/ });
  assert.equal(s.requests.length, 0);
});

test('a dry run shows the two requests with the token replaced, and sends nothing', async t => {
  const s = await idm(t);
  for (const extra of [[], ['--check'], ['--password-file', path.join(s.directory, 'not-read.txt')]]) {
    const result = await s.run(['password', 'set', '--link', link(s.url, 'resetpwd'), '--dry-run', ...extra]);
    assert.equal(result.code, 0, result.stderr); secretFree(result.stdout + result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.networkSent, false); assert.equal(data.requests.length, extra[0] === '--check' ? 1 : 2);
    assert.equal(data.requests[0].url, `${s.url}/oidc-provider/v1/user/usertokenvalidator/<token>`);
    secretFree(result.stdout, TENANT);
    if (data.requests[1]) { assert.deepEqual(data.requests[1].headers, { tenantId: '<from the token>', reason: 'reset' }); assert.equal(data.requests[1].body.pwdResetToken, '<token>'); }
  }
  assert.equal(s.requests.length, 0);
});

test('--check asks whose link it is and sets nothing', async t => {
  const s = await idm(t);
  const result = await s.run(['password', 'set', '--link', link(s.url), '--check']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).data, { checked: true, passwordSet: false, link: 'set', loginHost: new URL(s.url).host, loginHostKnownFrom: 'a saved company',
    account: { userName: OWNER.userName, emailAddress: OWNER.emailAddress, orgName: OWNER.orgName, isDenyListPwdPolicyEnabled: true }, note: 'Nothing was set. The link can still be used.' });
  assert.equal(s.requests.length, 1); secretFree(result.stdout + result.stderr);
});

test('a host ra does not know gets nothing; with no saved company --auth-url names the login service', async t => {
  const s = await idm(t), file = await s.passwordFile();
  const empty = await mkdtemp(path.join(tmpdir(), 'ra-empty-')); t.after(() => rm(empty, { recursive: true, force: true }));
  const run = args => new Promise(resolve => { const child = spawn(process.execPath, ['tests/cli-runner.mjs', empty, ...args]); const out = [], err = [];
    child.stdout.on('data', b => out.push(b)); child.stderr.on('data', b => err.push(b)); child.on('close', code => resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() })); });
  const refused = await run(['password', 'set', '--link', link(s.url), '--password-file', file]);
  assert.equal(refused.code, 6); assert.match(refused.stderr, /not a login service ra knows/); assert.ok(refused.stderr.includes(new URL(s.url).host)); secretFree(refused.stderr);
  assert.equal(s.requests.length, 0);
  const elsewhere = await run(['password', 'set', '--link', link(s.url), '--password-file', file, '--auth-url', 'http://localhost:1']);
  assert.equal(elsewhere.code, 6); assert.equal(s.requests.length, 0);
  const stated = await run(['password', 'set', '--link', link(s.url), '--password-file', file, '--auth-url', s.url]);
  assert.equal(stated.code, 0, stated.stderr); assert.equal(JSON.parse(stated.stdout).data.loginHostKnownFrom, '--auth-url');
  assert.equal(s.requests.length, 2);
  assert.deepEqual(await readdir(empty), [], 'state was written although there was none');
});

test('a link Oracle does not know is reported as not valid or used, with Oracle\'s code, and nothing is set', async t => {
  const answer = { status: 500, message: 'Cannot process your request because we cannot retrieve the data requested', traceId: 'synthetic-trace', code: 'RESOURCE_FETCH_FAILED' };
  const s = await idm(t, { validator: send => send(answer, 500) });
  const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
  assert.equal(result.code, 11);
  assert.equal(result.stdout, JSON.stringify(answer));
  const error = JSON.parse(result.stderr.trim().split('\n').at(-1)).error;
  assert.equal(error.message, 'This link is not valid or has been used; nothing was set'); assert.match(error.hint, /RESOURCE_FETCH_FAILED/);
  assert.equal(s.requests.length, 1); secretFree(result.stdout + result.stderr);
  // The other refusal of a made-up token seen live: not a login problem, so exit 11, not 9.
  const other = '{"status":401,"message":"Token is invalid","code":"AUTHORIZATION_INVALID"}';
  const t2 = await idm(t, { validator: send => send(other, 401) });
  const second = await t2.run(['password', 'set', '--link', link(t2.url), '--check']);
  assert.equal(second.code, 11); assert.equal(second.stdout, other);
  assert.match(second.stderr, /This link is not valid or has been used.*HTTP 401 \(AUTHORIZATION_INVALID\)/);
});

test('an answer that holds the token or the password is withheld', async t => {
  for (const [which, echo] of [['validator', send => send({ code: 'SYNTHETIC', message: `bad token ${TOKEN}` }, 400)], ['validator', send => send(`{"m":"${encodeURIComponent(TOKEN)}"}`, 403)],
    ['reset', (send, entry) => send({ message: `password ${JSON.parse(entry.body).currentPwd} is weak` }, 400)], ['reset', send => send({ token: TOKEN }, 500)]]) {
    const s = await idm(t, { [which]: echo });
    const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
    assert.equal(result.code, 11, result.stderr); assert.equal(result.stdout, '');
    assert.match(result.stderr, /withheld, because it holds the token or the password/);
    secretFree(result.stdout + result.stderr, encodeURIComponent(TOKEN));
  }
});

test('the page\'s length rule is checked before anything is sent', async t => {
  assert.equal(checkLength('x'.repeat(12), 'p', 'nothing was sent'), 'x'.repeat(12)); assert.equal(checkLength('x'.repeat(128), 'p', 'n'), 'x'.repeat(128));
  for (const bad of ['x'.repeat(11), 'x'.repeat(129)]) assert.throws(() => checkLength(bad, 'p', 'nothing was sent'), { exitCode: 6, message: /requires 12 to 128\. Nothing was sent/ });
  const s = await idm(t);
  const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile('abc\n')]);
  assert.equal(result.code, 6); assert.match(result.stderr, /has 3 characters; Oracle requires 12 to 128/); assert.equal(s.requests.length, 0);
  await assert.rejects(setPassword(s.store, { link: link(s.url), quiet: true }, terminal(['short', 'short'])), { exitCode: 6, message: /has 5 characters.*link can still be used/ });
  assert.equal(s.requests.length, 1, 'only the link was asked about');
});

test('a 400 with failedPasswordPolicyRules is a refused password, and names each rule with Oracle\'s sentence', async t => {
  assert.deepEqual(policyRules(Buffer.from('{"failedPasswordPolicyRules":[{"key":"numPasswordsInHistory"},{"key":"passwordContainsDenyList","value":"Synthetic sentence."},{"key":"minNumerals","value":"a\\nb"}]}')),
    [{ key: 'numPasswordsInHistory' }, { key: 'passwordContainsDenyList', value: 'Synthetic sentence.' }, { key: 'minNumerals' }]);
  assert.deepEqual(policyRules(Buffer.from(`{"failedPasswordPolicyRules":[{"key":"minUpperCase","value":"not ${PASSWORD}"}]}`), [PASSWORD]), [{ key: 'minUpperCase' }]);
  for (const none of ['{}', '{"failedPasswordPolicyRules":[]}', '{"failedPasswordPolicyRules":[{"key":"a b"}]}', '{"failedPasswordPolicyRules":[{}]}', 'x']) assert.equal(policyRules(Buffer.from(none)), undefined, none);
  // The form Oracle answered live, with invented sentences.
  const answer = '{"failedPasswordPolicyRules":[{"key":"passwordContainsDenyList","value":"Synthetic: no dictionary words."},{"key":"minUpperCase","value":"Synthetic: one uppercase character."}]}';
  const s = await idm(t, { reset: send => send(answer, 400) });
  const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
  assert.equal(result.code, 11); assert.equal(result.stdout, answer);
  const error = JSON.parse(result.stderr.trim().split('\n').at(-1)).error;
  assert.equal(error.message, 'Oracle refused the new password: it breaks the rules passwordContainsDenyList (Synthetic: no dictionary words.); minUpperCase (Synthetic: one uppercase character.). The password was not set');
  assert.match(error.hint, /link can still be used/);
  secretFree(result.stdout + result.stderr);
});

test('a rule without a sentence is named by its key', async t => {
  const answer = '{"status":400,"failedPasswordPolicyRules":[{"key":"passwordContainsDenyList"}]}';
  const s = await idm(t, { reset: send => send(answer, 400) });
  const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
  assert.equal(result.code, 11); assert.equal(result.stdout, answer);
  const error = JSON.parse(result.stderr.trim().split('\n').at(-1)).error;
  assert.equal(error.message, 'Oracle refused the new password: it breaks the rule passwordContainsDenyList. The password was not set'); assert.match(error.hint, /link can still be used/);
  secretFree(result.stdout + result.stderr);
});

test('any other 400: Oracle\'s words, not called a refused password; Oracle\'s answer unchanged, exit 11, and no trace of the secrets', async t => {
  const answer = '{"status":400,"message":"Required values are not present","code":"BAD_REQUEST"}';
  const s = await idm(t, { reset: send => send(answer, 400) });
  const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
  assert.equal(result.code, 11); assert.equal(result.stdout, answer);
  const error = JSON.parse(result.stderr.trim().split('\n').at(-1)).error;
  assert.equal(error.message, 'Oracle did not accept the request to set the password (HTTP 400, BAD_REQUEST: Required values are not present); the password was not set');
  assert.match(error.hint, /not a refusal of the password/); assert.doesNotMatch(error.message, /refused/);
  secretFree(result.stdout + result.stderr);
  // Nothing but the password file the test wrote is left in the state directory.
  const files = await readdir(s.directory);
  assert.deepEqual(files.sort(), ['RaCli.json', 'new-password.txt']);
  secretFree(await readFile(s.store.file, 'utf8'));
});

test('other answers to setting the password are refusals that say what is not known', async t => {
  for (const [reset, exit, pattern] of [[send => send({ status: false }), 11, /without confirming/], [send => send('', 200), 11, /without confirming/],
    [send => send({ code: 'SYNTHETIC_DENIED' }, 403), 11, /HTTP 403, SYNTHETIC_DENIED/], [send => send({}, 401), 9, /HTTP 401/]]) {
    const s = await idm(t, { reset });
    const result = await s.run(['password', 'set', '--link', link(s.url), '--password-file', await s.passwordFile()]);
    assert.equal(result.code, exit, result.stderr); assert.match(result.stderr, pattern); secretFree(result.stdout + result.stderr);
  }
});

test('no answer: before the set nothing happened; after it, the outcome is unknown and nothing is retried', async t => {
  const cut = (_send, _entry, res) => res.socket.destroy();
  const early = await idm(t, { validator: cut });
  const first = await early.run(['password', 'set', '--link', link(early.url), '--password-file', await early.passwordFile()]);
  assert.equal(first.code, 10); assert.match(first.stderr, /nothing was set/); assert.equal(early.requests.length, 1); secretFree(first.stderr);
  const late = await idm(t, { reset: cut });
  const second = await late.run(['password', 'set', '--link', link(late.url), '--password-file', await late.passwordFile()]);
  assert.equal(second.code, 10); assert.match(second.stderr, /Whether the password was set is not known/); assert.match(second.stderr, /sign in with the new password before asking for another link/);
  assert.equal(late.requests.length, 2, 'the set was retried'); secretFree(second.stdout + second.stderr);
  const slow = await idm(t, { reset: () => {} });
  const third = await slow.run(['password', 'set', '--link', link(slow.url), '--password-file', await slow.passwordFile(), '--timeout', '0.5']);
  assert.equal(third.code, 10); assert.match(third.stderr, /not known/); assert.equal(slow.requests.length, 2); secretFree(third.stderr);
});

test('the help offers no option that takes a password, and the guide says how to hand one over', async t => {
  const s = await idm(t);
  const help = (await s.run(['password', 'set', '--help'])).stdout;
  assert.doesNotMatch(help, /--password </); assert.match(help, /--password-file <file>/); assert.match(help, /--password-stdin/);
  const guide = await fs.readFile(new URL('../docs/PASSWORD.md', import.meta.url), 'utf8');
  assert.match(guide, /--password-file/); assert.match(guide, /not valid or has been used/);
});
