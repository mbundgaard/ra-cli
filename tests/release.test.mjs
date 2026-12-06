import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, mkdtemp, mkdir, cp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkTree, changelogHeading, unreleasedNotes, archiveName, validateCatalogExport, REPOSITORY_URL, NOT_RELEASED } from '../scripts/release-check.mjs';
import { guidesOf } from '../scripts/export-catalog.mjs';

const read = async file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const pkg = { name: '@muneris/ra-cli', version: '1.2.3', publishConfig: { access: 'public' }, repository: { type: 'git', url: REPOSITORY_URL } };
const lock = { version: '1.2.3', packages: { '': { version: '1.2.3' } } };
const log = (heading, unreleased = '') => `# Changelog\n\nIntro.\n\n## Unreleased\n${unreleased}\n## 1.2.3 - ${heading}\n\n- \`auth\`: x.\n\n## 1.2.2 - 2026-01-01\n\n- y.\n`;

test('the release gate accepts a consistent tree and names every problem of an inconsistent one', () => {
  assert.deepEqual(checkTree('v1.2.3', pkg, lock, log('2026-12-08')), []);
  assert.equal(archiveName(pkg), 'muneris-ra-cli-1.2.3.tgz');
  const cases = [
    [['v1.2.4', pkg, lock, log('2026-12-08')], /tag must be v1\.2\.3, not v1\.2\.4/],
    [[undefined, pkg, lock, log('2026-12-08')], /none was given/],
    [['v1.2.3-beta.1', { ...pkg, version: '1.2.3-beta.1' }, { version: '1.2.3-beta.1', packages: { '': { version: '1.2.3-beta.1' } } }, log('2026-12-08').replace('## 1.2.3 -', '## 1.2.3-beta.1 -')], /stable versions only/],
    [['v1.2.3', pkg, { ...lock, version: '1.2.2' }, log('2026-12-08')], /package-lock\.json versions differ/],
    [['v1.2.3', pkg, { version: '1.2.3', packages: { '': { version: '1.2.2' } } }, log('2026-12-08')], /package-lock\.json versions differ/],
    [['v1.2.3', { ...pkg, private: true }, lock, log('2026-12-08')], /"private": true/],
    [['v1.2.3', { ...pkg, publishConfig: undefined }, lock, log('2026-12-08')], /"access": "public"/],
    [['v1.2.3', { ...pkg, repository: { url: 'https://github.com/mbundgaard/ra-cli' } }, lock, log('2026-12-08')], /repository\.url must be exactly/],
    [['v1.2.3', { ...pkg, name: '@muneris/other' }, lock, log('2026-12-08')], /not @muneris\/ra-cli/],
    [['v1.2.3', pkg, lock, log(NOT_RELEASED)], /replace "not released yet" with the release date/],
    [['v1.2.3', pkg, lock, log('2026-02-30')], /with the release date/],
    [['v1.2.3', pkg, lock, log('2026-12-08').replace('## 1.2.3 - 2026-12-08', '## 1.2.3')], /no heading "## 1\.2\.3 - <date>"/],
    [['v1.2.3', pkg, lock, log('2026-12-08', '\n- `auth`: something new.\n')], /1 line\(s\) under "## Unreleased"/],
  ];
  for (const [args, pattern] of cases) {
    const problems = checkTree(...args);
    assert.equal(problems.length, 1, `${pattern}: ${problems.join(' | ')}`); assert.match(problems[0], pattern);
  }
});

test('the changelog is read by its headings', () => {
  assert.equal(changelogHeading(log('2026-12-08'), '1.2.3'), '2026-12-08');
  assert.equal(changelogHeading(log('2026-12-08'), '1.2.2'), '2026-01-01');
  assert.equal(changelogHeading(log('2026-12-08'), '1.2'), undefined);
  assert.deepEqual(unreleasedNotes(log('x')), []);
  assert.deepEqual(unreleasedNotes(log('x', '\n- a\n  b\n')), ['- a', 'b']);
  assert.deepEqual(unreleasedNotes('# C\n\n## Unreleased\n\n- last\n'), ['- last']);
  assert.deepEqual(unreleasedNotes(log('x', '\n- None.\n')), []); // the siblings' placeholder
});

test('this repository\'s changelog has a heading for the package version, and its tree passes the gate but for the date', async () => {
  const [pkgFile, lockFile, changelog] = await Promise.all([read('package.json'), read('package-lock.json'), read('CHANGELOG.md')]);
  const here = JSON.parse(pkgFile), version = here.version;
  const heading = changelogHeading(changelog, version);
  assert.ok(heading === NOT_RELEASED || /^\d{4}-\d\d-\d\d$/.test(heading), `CHANGELOG.md heading for ${version}: ${heading}`);
  assert.doesNotMatch(changelog, /No version has been released yet/);
  // Before the release day the only problems may be the date and notes waiting for the next version.
  const problems = checkTree(`v${version}`, here, JSON.parse(lockFile), changelog).filter(problem => !/with the release date|under "## Unreleased"/.test(problem));
  assert.deepEqual(problems, []);
});

// A copy of what the exporter reads, with the release-day edit made, so the real documents
// of this tree are exported before the date is set.
async function releaseDayTree(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ra-release-tree-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'docs')); await mkdir(path.join(root, 'catalog'));
  const pkg = JSON.parse(await readFile('package.json', 'utf8')), shots = JSON.parse(await readFile('catalog/tool.json', 'utf8')).screenshots;
  for (const file of ['package.json', 'catalog/tool.json', 'README.md', ...guidesOf(pkg), ...shots.map(shot => `catalog/screenshots/${shot}`)]) await cp(file, path.join(root, file));
  const changelog = await readFile('CHANGELOG.md', 'utf8'), version = JSON.parse(await readFile('package.json', 'utf8')).version;
  await writeFile(path.join(root, 'CHANGELOG.md'), changelog.replace(`## ${version} - ${NOT_RELEASED}`, `## ${version} - 2026-12-08`));
  return root;
}

test('the gate runs the catalog exporter: this tree exports once its date is set, and leaves nothing behind', async t => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8')), commit = 'a'.repeat(40);
  const root = await releaseDayTree(t), before = (await readdir(root, { recursive: true })).sort();
  const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
  if (unreleasedNotes(changelog).length) { t.skip('Notes are pending under Unreleased; not a release commit'); return; }
  assert.equal(await validateCatalogExport(root, pkg, commit), undefined);
  assert.deepEqual((await readdir(root, { recursive: true })).sort(), before);
  // Before the edit the gate names the export as a problem.
  await cp('CHANGELOG.md', path.join(root, 'CHANGELOG.md'));
  if (changelogHeading(await readFile('CHANGELOG.md', 'utf8'), pkg.version) === NOT_RELEASED) assert.match(await validateCatalogExport(root, pkg, commit), /catalog export fails for .*does not identify this release/);
  assert.match(await validateCatalogExport(root, pkg, 'not-a-commit'), /catalog export fails/);
});

test('the workflows publish only from a published stable release, with trusted publishing and no token', async () => {
  const publish = await read('.github/workflows/publish.yml'), ci = await read('.github/workflows/ci.yml');
  assert.match(publish, /^on:\n  release:\n    types: \[published\]\n/m);
  assert.match(publish, /if: \$\{\{ !github\.event\.release\.prerelease \}\}/);
  assert.equal(publish.match(/id-token: write/g)?.length, 1, 'only the publish job may ask for an OIDC token');
  assert.match(publish, /run: node scripts\/release-check\.mjs/);
  assert.match(publish, /npm publish "\.\/\$ARCHIVE" --access public --provenance --ignore-scripts/);
  assert.doesNotMatch(publish + ci, /NPM_TOKEN|NODE_AUTH_TOKEN/);
  assert.deepEqual([...publish.matchAll(/secrets\.(\w+)/g)].map(match => match[1]), ['MUNERISTOOLS_DEPLOY_KEY'], 'the only secret is the catalog deploy key');
  assert.doesNotMatch(ci, /secrets\./);
  assert.match(publish, /  catalog:\n    name: Publish catalog to MunerisTools\n    needs: publish\n    uses: \.\/\.github\/workflows\/publish-catalog\.yml\n/);
  assert.doesNotMatch(ci, /npm publish|id-token/);
  for (const workflow of [publish, ci]) {
    assert.match(workflow, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
    assert.match(workflow, /node: \[22, 24\]/);
    assert.match(workflow, /run: npm test\n\s+- run: npm run test:package/);
  }
});
