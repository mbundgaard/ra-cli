import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { environments } from '../dist/environments.js';

test('environment listing is local and does not modify configuration', async t => {
  const s = await setup(t), before = await readFile(s.store.file, 'utf8');
  const result = await s.run(['auth', 'env']);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout).data.environments.mte5, environments.mte5);
  assert.deepEqual(JSON.parse(result.stdout).data.environments.mte2, {
    authUrl: 'https://ors-idm.mte2.oraclerestaurants.com', apiUrl: 'https://simphony-home.mte2.oraclerestaurants.com',
  });
  assert.deepEqual(JSON.parse(result.stdout).data.environments.mte4, {
    authUrl: 'https://mte4-ohra-idm.oracleindustry.com', apiUrl: 'https://simphony-home.mte4.oraclemicros.com',
  });
  assert.deepEqual(Object.keys(JSON.parse(result.stdout).data.environments), ['mte2', 'mte4', 'mte5']);
  assert.equal(await readFile(s.store.file, 'utf8'), before);
  assert.equal(s.calls.length, 0);
});

test('mte5 preset persists both resolved URLs in staged config without touching saved tokens', async t => {
  const s = await setup(t);
  await s.store.mutate(async p => { p.tokens = tokens(); });
  const before = await s.store.loadCompanies();
  assert.equal((await s.run(['auth', 'config', '--env', 'mte5'])).code, 0);
  const after = await s.store.loadCompanies();
  assert.deepEqual(after.companies, before.companies);
  assert.equal(after.activeCompany, before.activeCompany);
  assert.equal(after.pending.auth.authUrl, environments.mte5.authUrl);
  assert.equal(after.pending.auth.apiUrl, environments.mte5.apiUrl);
  assert.equal(s.calls.length, 0);
});

test('mte4 preset stages its two URLs; a password link on its login host is known', async t => {
  const s = await setup(t);
  assert.equal((await s.run(['auth', 'config', '--env', 'mte4'])).code, 0);
  const auth = (await s.store.load()).auth;
  assert.equal(auth.authUrl, 'https://mte4-ohra-idm.oracleindustry.com'); assert.equal(auth.apiUrl, 'https://simphony-home.mte4.oraclemicros.com');
  const token = Buffer.from('00000000-0000-4000-8000-0000000000ab.SyntheticAbc1234').toString('base64').replace(/=+$/, '');
  const link = await s.run(['password', 'set', '--link', `https://mte4-ohra-idm.oracleindustry.com/oidc-ui/?root=setpwd&token=${token}`, '--dry-run']);
  assert.equal(link.code, 0, link.stderr); assert.equal(JSON.parse(link.stdout).data.loginHostKnownFrom, 'built-in environment mte4');
  assert.match((await s.run(['auth', 'config', '--help'])).stdout, /mte2, mte4, mte5/);
  assert.equal(s.calls.length, 0);
});

for (const field of ['authUrl', 'apiUrl']) test(`${field} override wins over preset regardless of flag order`, async t => {
  const s = await setup(t), flag = field === 'authUrl' ? '--auth-url' : '--api-url';
  for (const args of [[flag, s.url, '--env', 'mte5'], ['--env', 'mte5', flag, s.url]]) {
    assert.equal((await s.run(['auth', 'config', ...args])).code, 0);
    const auth = (await s.store.load()).auth;
    assert.equal(auth[field], s.url);
    const other = field === 'authUrl' ? 'apiUrl' : 'authUrl';
    assert.equal(auth[other], environments.mte5[other]);
  }
  assert.equal(s.calls.length, 0);
});

test('custom URLs retained without --env; reapplying preset resets both', async t => {
  const s = await setup(t);
  await s.run(['auth', 'config', '--env', 'mte5', '--auth-url', s.url, '--api-url', s.url]);
  await s.run(['auth', 'config', '--username', 'OtherSyntheticUser']);
  let auth = (await s.store.load()).auth;
  assert.equal(auth.authUrl, s.url); assert.equal(auth.apiUrl, s.url);
  await s.run(['auth', 'config', '--env', 'mte5']);
  auth = (await s.store.load()).auth;
  assert.equal(auth.authUrl, environments.mte5.authUrl); assert.equal(auth.apiUrl, environments.mte5.apiUrl);
  assert.equal(s.calls.length, 0);
});

test('unknown preset and invalid URL do not alter existing config', async t => {
  const s = await setup(t), before = await readFile(s.store.file, 'utf8');
  for (const args of [['--env', 'unknown'], ['--env', '__proto__'], ['--env', 'mte5', '--auth-url', 'http://not-loopback.example']]) {
    assert.equal((await s.run(['auth', 'config', ...args])).code, 6);
    assert.equal(await readFile(s.store.file, 'utf8'), before);
  }
  assert.equal(s.calls.length, 0);
});

test('successful login stores resolved override URLs on company profile', async t => {
  const s = await setup(t, (req, res) => {
    req.resume();
    if (req.url.includes('/authorize?')) res.end('{}');
    else if (req.url.endsWith('/signin')) res.end(JSON.stringify({ nextOp: 'redirect', redirectUrl: 'iquery://login?code=synthetic' }));
    else res.end(JSON.stringify({ id_token: 'synthetic-id', refresh_token: 'synthetic-refresh', expires_in: 3600 }));
  });
  await s.run(['auth', 'config', '--env', 'mte5', '--auth-url', s.url, '--api-url', s.url, '--org', 'SyntheticNew']);
  const result = await s.run(['auth', 'login', '--password', 'synthetic']);
  assert.equal(result.code, 0, result.stderr);
  const registry = await s.store.loadCompanies(), auth = registry.companies[registry.activeCompany].auth;
  assert.equal(auth.authUrl, s.url); assert.equal(auth.apiUrl, s.url);
  assert.equal(registry.pending, undefined); assert.equal(s.calls.length, 3);
});
