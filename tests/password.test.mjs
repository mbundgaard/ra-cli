import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { readFile, readdir } from 'node:fs/promises';
import { promptPassword } from '../dist/password.js';
import { loginCompany } from '../dist/companies.js';
import { setup, tokens } from './helpers.mjs';

function terminal() {
  const input = new PassThrough(), diagnostics = new PassThrough(), modes = [];
  input.isTTY = true; input.setRawMode = mode => { modes.push(mode); return input; };
  let output = ''; diagnostics.on('data', chunk => { output += chunk.toString(); });
  return { input, diagnostics, modes, output: () => output };
}

test('hidden prompt returns literal password without echo, and restores terminal mode', async () => {
  const t = terminal();
  const result = promptPassword(t.input, t.diagnostics);
  t.input.write('Synthetic!Secret\r');
  assert.equal(await result, 'Synthetic!Secret');
  assert.doesNotMatch(t.output(), /Synthetic|Secret/);
  assert.deepEqual(t.modes, [true, false]);
  t.input.destroy(); t.diagnostics.destroy();
});

test('Ctrl+C cancels prompt and restores terminal', async () => {
  const t = terminal(), result = promptPassword(t.input, t.diagnostics);
  t.input.write('Synthetic'); t.input.write('\u0003');
  await assert.rejects(result, error => error.exitCode === 6);
  assert.doesNotMatch(t.output(), /Synthetic/); assert.deepEqual(t.modes, [true, false]);
  t.input.destroy(); t.diagnostics.destroy();
});

test('nonterminal input refused before reading any password', () => {
  const input = new PassThrough();
  assert.throws(() => promptPassword(input), error => error.exitCode === 6);
  input.destroy();
});

test('interactive cancellation leaves company configuration intact and releases lock', async t => {
  const s = await setup(t), before = await readFile(s.store.file, 'utf8');
  await assert.rejects(loginCompany(s.store, undefined, undefined, 30, true, async () => { throw Error('cancelled'); }));
  assert.equal(await readFile(s.store.file, 'utf8'), before);
  assert.ok(!(await readdir(s.directory)).some(name => name.endsWith('.lock')));
  assert.equal(s.calls.length, 0);
});

test('saved same-user token skips interactive prompt entirely', async t => {
  const s = await setup(t); await s.store.mutate(async p => { p.tokens = tokens(); });
  const result = await loginCompany(s.store, undefined, undefined, 30, true, async () => { throw Error('must not prompt'); });
  assert.equal(result.alreadyStored, true); assert.equal(s.calls.length, 0);
});

test('CLI rejects conflicting password inputs and nonterminal prompt without network', async t => {
  const s = await setup(t);
  for (const args of [['--interactive', '--password', 'synthetic'], ['--interactive']]) {
    const result = await s.run(['auth', 'login', ...args]);
    assert.equal(result.code, 6); assert.doesNotMatch(result.stderr, /synthetic/);
  }
  assert.equal(s.calls.length, 0);
});
