import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exportCatalog, documents, pendingNotes } from '../scripts/export-catalog.mjs';
import { GUIDES, PLANNED } from '../dist/docs.js';

const release = { name: '@muneris/ra-cli', version: '1.2.3', date: '2026-01-02', sourceCommit: 'a'.repeat(40) };
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ra-export-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'docs')); await mkdir(path.join(root, 'catalog/screenshots'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: release.name, version: release.version }));
  const tool = JSON.parse(await readFile('catalog/tool.json', 'utf8'));
  await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
  for (const [input] of documents) await writeFile(path.join(root, input), '# Public docs\n\n[Licence](../LICENSE)\n');
  await writeFile(path.join(root, 'README.md'), '# Public docs\n[Subjects](docs/SUBJECTS.md#the-steps) [Changes](CHANGELOG.md) [Oracle](https://docs.oracle.com/)\n');
  // The release date can differ from the changelog's date.
  await writeFile(path.join(root, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n\n## 1.2.3 - 2026-01-01\n\n- Public release\n');
  return { root, tool, out: path.join(root, 'export') };
}

test('the tabs are the README, the nine guides in the order ra docs lists them, and the changelog', () => {
  assert.deepEqual(documents.map(d => d[0]), ['README.md', ...GUIDES.map(guide => `docs/${guide.noun.toUpperCase()}.md`), 'CHANGELOG.md']);
  assert.deepEqual(documents.map(d => d[2]), ['Overview', 'Login', 'Companies', 'Subjects', 'Reports', 'Checks', 'API activity', 'API accounts', 'Password links', 'Feedback', 'Changelog']);
  assert.deepEqual(documents.map(d => d[3]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 100]);
  assert.equal(new Set(documents.map(d => d[1])).size, documents.length);
});

test('the catalog frame claims what RaCli is, and names what is not verified or not present', async () => {
  const tool = JSON.parse(await readFile('catalog/tool.json', 'utf8'));
  assert.deepEqual(Object.keys(tool).sort(), ['agentGuidance', 'description', 'distribution', 'features', 'icon', 'license', 'name', 'order', 'runtime', 'screenshots', 'source', 'support']);
  assert.equal(tool.name, 'RA CLI'); assert.equal(tool.icon, 'terminal'); assert.equal(tool.order, 6);
  assert.deepEqual(tool.distribution, { type: 'npm', package: '@muneris/ra-cli' });
  assert.equal(tool.source, 'https://github.com/mbundgaard/ra-cli'); assert.deepEqual(tool.screenshots, []);
  for (const { noun } of GUIDES) if (noun !== 'company') assert.match(tool.agentGuidance, new RegExp(`\\b${noun}\\b`), noun);
  assert.match(tool.agentGuidance, /Not verified live: the cc \(Configuration and Content\) account writes/);
  assert.match(tool.agentGuidance, /reset-password, which Oracle refused on EBO 20\.4\.1/);
  for (const { noun } of PLANNED) assert.match(tool.agentGuidance, new RegExp(`${noun} \\([^)]*\\) is planned, not present`));
  assert.match(tool.agentGuidance, /--env mte2\|mte4\|mte5/);
  assert.doesNotMatch(JSON.stringify(tool), /example\.invalid|Synthetic/);
});

test('catalog exports only the listed files, adds tab metadata and links fixed to the release commit', async t => {
  const { root, out } = await fixture(t);
  await mkdir(path.join(root, 'references')); await writeFile(path.join(root, 'references/private.txt'), 'PRIVATE SYNTHETIC');
  await writeFile(path.join(root, 'RaCli.json'), 'SYNTHETIC SECRET');
  await writeFile(path.join(root, 'docs/SUBJECTS-NOTES.md'), 'NOT A TAB');
  await writeFile(path.join(root, 'catalog/screenshots/unlisted.png'), 'NOT REVIEWED');
  await exportCatalog(root, out, release);
  assert.deepEqual((await readdir(out)).sort(), [...documents.map(d => d[1]), 'tool.json', 'release.json'].sort());
  const metadata = JSON.parse(await readFile(path.join(out, 'release.json'), 'utf8'));
  assert.equal(metadata.install, 'npm install --global @muneris/ra-cli@1.2.3');
  assert.deepEqual(metadata.actions, [
    { type: 'command', label: 'Install with npm', text: metadata.install },
    { type: 'link', label: 'View on npm', url: 'https://www.npmjs.com/package/@muneris/ra-cli' },
  ]);
  assert.equal(metadata.sourceCommit, release.sourceCommit); assert.equal(metadata.date, '2026-01-02');
  const readme = await readFile(path.join(out, 'README.md'), 'utf8');
  assert.match(readme, /^---\ntitle: Overview\norder: 1\n---\n\n# Public docs/);
  assert.ok(readme.includes(`(https://github.com/mbundgaard/ra-cli/blob/${release.sourceCommit}/docs/SUBJECTS.md#the-steps)`));
  assert.ok(readme.includes(`(https://github.com/mbundgaard/ra-cli/blob/${release.sourceCommit}/CHANGELOG.md)`));
  assert.ok(readme.includes('(https://docs.oracle.com/)'));
  const guide = await readFile(path.join(out, 'PASSWORD.md'), 'utf8');
  assert.match(guide, /^---\ntitle: Password links\norder: 9\n---/);
  assert.ok(guide.includes(`(https://github.com/mbundgaard/ra-cli/blob/${release.sourceCommit}/LICENSE)`));
  const tool = JSON.parse(await readFile(path.join(out, 'tool.json'), 'utf8'));
  assert.ok(!('screenshots' in tool)); assert.equal(tool.name, 'RA CLI');
  await assert.rejects(exportCatalog(root, out, release), { code: 'EEXIST' });
});

test('catalog fails closed on a version mismatch, an undated release or unpublished notes', async t => {
  const { root, out } = await fixture(t);
  await assert.rejects(exportCatalog(root, out, { ...release, version: '9.9.9' }), /metadata/);
  await assert.rejects(exportCatalog(root, out, { ...release, sourceCommit: 'abc' }), /metadata/);
  await writeFile(path.join(root, 'CHANGELOG.md'), '## Unreleased\n\n## 1.2.3 - not released yet\n');
  await assert.rejects(exportCatalog(root, out, release), /does not identify this release/);
  await writeFile(path.join(root, 'CHANGELOG.md'), '## Unreleased\n\n- `auth`: not published\n\n## 1.2.3 - 2026-01-01\n');
  await assert.rejects(exportCatalog(root, out, release), /unreleased/);
  await assert.rejects(readdir(out), { code: 'ENOENT' }); // Nothing is written before the checks.
  await writeFile(path.join(root, 'README.md'), '[Out](../../secret.md)\n');
  await writeFile(path.join(root, 'CHANGELOG.md'), '## 1.2.3 - 2026-01-01\n');
  await assert.rejects(exportCatalog(root, out, release), /escapes source/);
});

test('an empty Unreleased section, or one with the "- None." placeholder, holds no notes', () => {
  for (const changelog of ['## 1.2.3 - 2026-01-01\n', '## Unreleased\n\n## 1.2.3 - x\n', '## Unreleased\n\n\n  \n## 1.2.3 - x\n', '## Unreleased\n\n- None.\n\n## 1.2.3 - x\n', '## Unreleased\r\n\r\n- None.\r\n\r\n## 1.2.3 - x\r\n'])
    assert.equal(pendingNotes(changelog), '', JSON.stringify(changelog));
  for (const notes of ['- Not published\n', '- None.\n- Not published\n', '- None.\n- None.\n', '- None. Except this.\n', 'Nothing yet.\n'])
    assert.notEqual(pendingNotes(`## Unreleased\n\n${notes}\n## 1.2.3 - x\n`), '', notes);
});

test('only explicitly listed screenshots are copied; path traversal is rejected', async t => {
  const { root, out, tool } = await fixture(t);
  tool.screenshots = ['01-example.png'];
  await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
  const bytes = Buffer.from([137, 80, 78, 71]);
  await writeFile(path.join(root, 'catalog/screenshots/01-example.png'), bytes);
  await exportCatalog(root, out, release);
  assert.deepEqual(await readFile(path.join(out, 'screenshots/01-example.png')), bytes);
  tool.screenshots = ['../../references/private.png'];
  await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
  await assert.rejects(exportCatalog(root, path.join(root, 'second'), release), /safe image/);
});
