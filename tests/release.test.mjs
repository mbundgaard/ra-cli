import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkTree, changelogHeading, unreleasedNotes, archiveName, REPOSITORY_URL, NOT_RELEASED } from '../scripts/release-check.mjs';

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

test('the workflows publish only from a published stable release, with trusted publishing and no token', async () => {
  const publish = await read('.github/workflows/publish.yml'), ci = await read('.github/workflows/ci.yml');
  assert.match(publish, /^on:\n  release:\n    types: \[published\]\n/m);
  assert.match(publish, /if: \$\{\{ !github\.event\.release\.prerelease \}\}/);
  assert.equal(publish.match(/id-token: write/g)?.length, 1, 'only the publish job may ask for an OIDC token');
  assert.match(publish, /run: node scripts\/release-check\.mjs/);
  assert.match(publish, /npm publish "\.\/\$ARCHIVE" --access public --provenance --ignore-scripts/);
  assert.doesNotMatch(publish + ci, /NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./);
  assert.doesNotMatch(ci, /npm publish|id-token/);
  for (const workflow of [publish, ci]) {
    assert.match(workflow, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
    assert.match(workflow, /node: \[22, 24\]/);
    assert.match(workflow, /run: npm test\n\s+- run: npm run test:package/);
  }
});
