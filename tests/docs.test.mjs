import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { createProgram } from '../dist/cli.js';
import { GUIDES, PLANNED, guideFile, nounSummary, plannedSummary } from '../dist/docs.js';

const nouns = () => createProgram().commands.filter(command => command.commands.length > 0).map(command => command.name());

test('every noun has a guide, and every guide belongs to a noun', async () => {
  assert.deepEqual(GUIDES.map(guide => guide.noun).sort(), nouns().sort());
  for (const { noun, description } of GUIDES) {
    const text = await fs.readFile(guideFile(noun), 'utf8');
    assert.match(text, /^# \S/, noun); assert.match(text, /written for an agent/, noun);
    assert.ok(description.length > 20 && description.length < 120, noun);
    // A guide may point to other guides, but only to ones that exist.
    for (const [, other] of text.matchAll(/ra docs ([a-z]+(?:-[a-z]+)*)/g)) assert.ok(GUIDES.some(guide => guide.noun === other), `${noun} guide names ra docs ${other}`);
  }
});

test('the package ships every guide and no other document from docs/, and no shipped guide links to a file that is not shipped', async () => {
  const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const docs = pkg.files.filter(entry => entry.startsWith('docs'));
  assert.deepEqual(docs, GUIDES.map(guide => `docs/${guide.noun.toUpperCase()}.md`));
  for (const { noun } of GUIDES) {
    const text = await fs.readFile(guideFile(noun), 'utf8');
    for (const [, target] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^https?:\/\//.test(target)) continue;
      assert.ok(docs.includes(`docs/${target}`), `${noun} guide links to ${target}, which is not in the package`);
    }
  }
});

test('the README table and the changelog follow the list of nouns', async () => {
  const readme = await fs.readFile(new URL('../README.md', import.meta.url), 'utf8');
  const changelog = await fs.readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  for (const { noun, status } of GUIDES) {
    assert.ok(readme.includes(`| \`${noun}\` | ${status} |`), `README row for ${noun}`);
    assert.ok(readme.includes(`(docs/${noun.toUpperCase()}.md)`), `README guide link for ${noun}`);
    assert.match(changelog, new RegExp(`^- \`${noun}\`: `, 'm'), `changelog entry for ${noun}`);
  }
});

test('docs lists the guides and prints one unchanged, offline', async t => {
  const s = await setup(t);
  const list = await s.run(['docs']);
  assert.equal(list.code, 0, list.stderr);
  const listed = JSON.parse(list.stdout).data;
  assert.deepEqual(listed.guides, GUIDES.map(guide => ({ noun: guide.noun, status: guide.status, command: `ra docs ${guide.noun}`, description: guide.description })));
  assert.deepEqual(Object.keys(listed.statuses).sort(), [...new Set(GUIDES.map(guide => guide.status))].sort());
  assert.ok(list.stdout.split('\n').some(line => line.startsWith('      { "noun": "subjects", "status": "ready", "command": "ra docs subjects"')));
  for (const { noun } of GUIDES) {
    const result = await s.run(['docs', noun]);
    assert.equal(result.code, 0, result.stderr); assert.equal(result.stderr, '');
    assert.equal(result.stdout, await fs.readFile(guideFile(noun), 'utf8'));
  }
  for (const bad of ['Subjects', 'SUBJECTS-NOTES', '../README', 'version', 'docs', '']) {
    const result = await s.run(['docs', bad]);
    assert.equal(result.code, 6, bad); assert.equal(result.stdout, '');
  }
  assert.equal(s.calls.length, 0);
});

test('the help with no arguments, and each noun\'s help, names the guide', async t => {
  const s = await setup(t);
  const root = await s.run([]);
  assert.equal(root.code, 0); assert.equal(root.stdout, (await s.run(['--help'])).stdout);
  assert.match(root.stdout, /Guides: ra docs lists them, ra docs <noun> prints one \(auth, company, subjects, reports, checks, api-activity, api-accounts, hierarchy, password, feedback\)\./);
  assert.equal(nounSummary(), 'Ready for use: auth, company, subjects, reports, checks, api-activity, api-accounts, password, feedback. Not ready: hierarchy (in-progress).');
  assert.ok(root.stdout.includes(nounSummary()));
  for (const noun of nouns()) assert.match((await s.run([noun, '--help'])).stdout, new RegExp(`\\nGuide: ra docs ${noun}\\n`), noun);
  assert.match((await s.run(['subjects', 'query', '--help'])).stdout, /ra docs subjects/);
  // No help text points an agent at a file path it may not have.
  for (const args of [[], ['subjects', '--help'], ['subjects', 'query', '--help'], ['docs', '--help'], ['api-activity', '--help'], ['api-activity', 'list', '--help'], ['api-activity', 'response', '--help'],
    ['password', '--help'], ['password', 'set', '--help'], ['feedback', '--help'], ['feedback', 'send', '--help'], ['api-accounts', '--help'], ['api-accounts', 'types', '--help'],
    ...['bi', 'sts', 'cc'].flatMap(type => [[type], ...['list', 'show', 'options', 'create', 'update', 'send-details', 'reset-password', 'disable', 'enable', 'delete'].map(verb => [type, verb])]).map(path => ['api-accounts', ...path, '--help'])]) {
    const help = (await s.run(args)).stdout;
    assert.match(help, /^Usage: ra /, args.join(' ')); assert.doesNotMatch(help, /docs\/[A-Z-]+\.md/);
  }
  // api-accounts reads noun, type, verb: each type's help names the guide too.
  for (const type of ['bi', 'sts', 'cc']) assert.match((await s.run(['api-accounts', type, '--help'])).stdout, /\nGuide: ra docs api-accounts\n/, type);
});

test('a planned noun is named as planned, has no command and no guide, and is never offered as one', async t => {
  const s = await setup(t);
  assert.deepEqual(PLANNED.map(item => item.noun), ['people']);
  for (const { noun } of PLANNED) {
    assert.ok(!createProgram().commands.some(command => command.name() === noun), `${noun} has a command`);
    assert.ok(!GUIDES.some(guide => guide.noun === noun), `${noun} has a guide`);
    await assert.rejects(fs.access(guideFile(noun)), `${noun} has a guide file`);
    const docs = await s.run(['docs', noun]);
    assert.equal(docs.code, 6); assert.equal(docs.stdout, ''); assert.match(docs.stderr, /is planned and not in this version: it has no commands and no guide yet/);
    assert.equal((await s.run([noun])).code, 6);
  }
  assert.match(plannedSummary(), /^Planned, not in this version: people \(portal users, /);
  const root = (await s.run([])).stdout, docs = (await s.run(['docs', '--help'])).stdout;
  for (const help of [root, docs]) { assert.ok(help.includes(plannedSummary())); assert.doesNotMatch(help, /ra docs people|ra people/); }
  assert.deepEqual(JSON.parse((await s.run(['docs'])).stdout).data.planned, PLANNED.map(item => ({ ...item, note: 'planned; no commands and no guide in this version' })));
  const readme = await fs.readFile(new URL('../README.md', import.meta.url), 'utf8');
  for (const { noun } of PLANNED) { assert.match(readme, new RegExp(`^Planned next, not in this version: \`${noun}\``, 'm')); assert.ok(!readme.includes(`| \`${noun}\` |`)); }
  assert.equal(s.calls.length, 0);
});

test('every command in the README is accepted by the CLI, offline', async t => {
  const s = await setup(t);
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  const readme = await fs.readFile(new URL('../README.md', import.meta.url), 'utf8');
  const blocks = [...readme.matchAll(/```sh\n([\s\S]*?)```/g)].map(match => match[1]);
  const token = Buffer.from('00000000-0000-4000-8000-0000000000ab.SyntheticAbc1234').toString('base64').replace(/=+$/, '');
  const fill = { '<shortname>': 'SYNTHETIC', '<user>': 'Synthetic_User', '<link>': `https://ors-idm.mte2.oraclerestaurants.com/oidc-ui/?root=setpwd&token=${token}` };
  const commands = blocks.flatMap(block => block.split('\n')).map(line => line.trim()).filter(line => line.startsWith('ra ')).map(line => line.replace(/\s+#.*$/, ''));
  assert.ok(commands.length >= 14, `only ${commands.length} commands found`);
  for (const command of commands) {
    const args = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(match => match[1] ?? match[2]).slice(1).map(arg => Object.entries(fill).reduce((text, [key, value]) => text.replace(key, value), arg));
    assert.ok(args.every(arg => !/[<>]/.test(arg)), `${command}: unfilled placeholder`);
    const before = s.calls.length;
    if (args[0] === 'auth' && args[1] === 'login') {
      // A hidden prompt needs a terminal, which a test has not: refused before anything is sent.
      const result = await s.run(args);
      assert.equal(result.code, 6, command); assert.match(result.stderr, /terminal/, command);
    } else {
      const help = (await s.run([...args.filter(arg => arg.startsWith('-') ? false : true).slice(0, 3), '--help'])).stdout;
      const dry = /--dry-run/.test(help) && !args.includes('--dry-run') ? ['--dry-run'] : [];
      const result = await s.run([...args, ...dry]);
      assert.equal(result.code, 0, `${command}\n${result.stderr}`);
    }
    assert.equal(s.calls.length, before, `${command} contacted the server`);
  }
});

test('every query in the subjects guide is accepted by the query parser', async t => {
  const s = await setup(t);
  const guide = await fs.readFile(guideFile('subjects'), 'utf8');
  const commands = guide.split('\n').filter(line => /^ra subjects query \d/.test(line));
  assert.ok(commands.length >= 15, `only ${commands.length} examples found`);
  for (const command of commands) {
    const args = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(match => match[1] ?? match[2]).slice(1);
    const result = await s.run([...args, '--dry-run']);
    assert.equal(result.code, 0, `${command}\n${result.stderr}`);
  }
  assert.equal(s.calls.length, 0);
});
