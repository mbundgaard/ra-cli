import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exportCatalog, guidesOf, pendingNotes, withoutEmptyUnreleased, TABS, MAX_SCREENSHOTS } from '../scripts/export-catalog.mjs';
import { packageSize } from '../scripts/publish-catalog.mjs';
import { GUIDES, PLANNED } from '../dist/docs.js';

const release = { name: '@muneris/ra-cli', version: '1.2.3', date: '2026-01-02', sourceCommit: 'a'.repeat(40) };
const files = ['bin/', 'README.md', 'docs/AUTH.md', 'docs/SUBJECTS.md'];
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ra-export-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'docs')); await mkdir(path.join(root, 'catalog/screenshots'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: release.name, version: release.version, files }));
  const tool = JSON.parse(await readFile('catalog/tool.json', 'utf8'));
  await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
  await writeFile(path.join(root, 'docs/AUTH.md'), '# Logging in\n\nThis guide is written for an agent. [Licence](../LICENSE)\n');
  await writeFile(path.join(root, 'docs/SUBJECTS.md'), '# Querying subjects\n\nFilters.\n');
  await writeFile(path.join(root, 'docs/SUBJECTS-NOTES.md'), '# Not a guide\n');
  await writeFile(path.join(root, 'README.md'), '<!-- site: hide -->\n<div align="center">\n\n# ra\n\n[Install](#install)\n\n</div>\n<!-- /site: hide -->\n\n`ra` reads.\n\n[Subjects](docs/SUBJECTS.md#the-steps) [Changes](CHANGELOG.md) [Oracle](https://docs.oracle.com/)\n');
  // The release date can differ from the changelog's date.
  await writeFile(path.join(root, 'CHANGELOG.md'), '# Changelog\n\nIntro.\n\n## Unreleased\n\n## 1.2.3 - 2026-01-01\n\n- Public release\n');
  return { root, tool, out: path.join(root, 'export') };
}

test('three tabs: Overview, Guides with every shipped guide in ra docs order, Changelog', async () => {
  assert.deepEqual(TABS, [['README.md', 'Overview', 1], ['GUIDES.md', 'Guides', 2], ['CHANGELOG.md', 'Changelog', 100]]);
  // The rule: the Guides tab holds the docs/<NOUN>.md entries of package.json "files", which
  // another test keeps equal to GUIDES. A new noun's guide joins it by being shipped.
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.deepEqual(guidesOf(pkg), GUIDES.map(guide => `docs/${guide.noun.toUpperCase()}.md`));
  assert.throws(() => guidesOf({ files: ['bin/'] }), /lists no guide/);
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

test('catalog exports only the three tabs, the frame and the release, with links fixed to the release commit', async t => {
  const { root, out } = await fixture(t);
  await mkdir(path.join(root, 'references')); await writeFile(path.join(root, 'references/private.txt'), 'PRIVATE SYNTHETIC');
  await writeFile(path.join(root, 'RaCli.json'), 'SYNTHETIC SECRET');
  await writeFile(path.join(root, 'catalog/screenshots/01-unlisted.png'), 'NOT REVIEWED');
  await exportCatalog(root, out, { ...release, size: '2.1 MB' });
  assert.deepEqual((await readdir(out)).sort(), ['CHANGELOG.md', 'GUIDES.md', 'README.md', 'release.json', 'tool.json']);
  const metadata = JSON.parse(await readFile(path.join(out, 'release.json'), 'utf8'));
  assert.equal(metadata.install, 'npm install --global @muneris/ra-cli@1.2.3');
  assert.deepEqual(metadata.actions, [
    { type: 'command', label: 'Install with npm', text: metadata.install },
    { type: 'link', label: 'View on npm', url: 'https://www.npmjs.com/package/@muneris/ra-cli' },
  ]);
  assert.equal(metadata.sourceCommit, release.sourceCommit); assert.equal(metadata.date, '2026-01-02'); assert.equal(metadata.size, '2.1 MB');
  const readme = await readFile(path.join(out, 'README.md'), 'utf8');
  assert.equal(readme.split('\n---\n')[0], '---\ntitle: Overview\norder: 1');
  assert.doesNotMatch(readme, /site: hide|align="center"|# ra\n|\(#install\)/, 'the GitHub-only header is left out');
  assert.match(readme, /---\n\n`ra` reads\./);
  assert.ok(readme.includes(`(https://github.com/mbundgaard/ra-cli/blob/${release.sourceCommit}/docs/SUBJECTS.md#the-steps)`));
  assert.ok(readme.includes(`(https://github.com/mbundgaard/ra-cli/blob/${release.sourceCommit}/CHANGELOG.md)`));
  assert.ok(readme.includes('(https://docs.oracle.com/)'));
  const guides = await readFile(path.join(out, 'GUIDES.md'), 'utf8');
  assert.match(guides, /^---\ntitle: Guides\norder: 2\n---\n\n# Guides\n\nThese are the guides that `ra docs` prints for version 1\.2\.3/);
  assert.match(guides, /- <a href="#guide-auth">Logging in<\/a>: `ra docs auth`\n- <a href="#guide-subjects">Querying subjects<\/a>: `ra docs subjects`\n/);
  assert.ok(guides.indexOf('<a id="guide-auth"></a>\n\n# Logging in') < guides.indexOf('<a id="guide-subjects"></a>\n\n# Querying subjects'));
  assert.ok(guides.includes(`(https://github.com/mbundgaard/ra-cli/blob/${release.sourceCommit}/LICENSE)`));
  assert.doesNotMatch(guides, /Not a guide/);
  const changelog = await readFile(path.join(out, 'CHANGELOG.md'), 'utf8');
  assert.match(changelog, /^---\ntitle: Changelog\norder: 100\n---\n\n# Changelog\n\nIntro\.\n\n## 1\.2\.3 - 2026-01-01\n/);
  const tool = JSON.parse(await readFile(path.join(out, 'tool.json'), 'utf8'));
  assert.ok(!('screenshots' in tool)); assert.equal(tool.name, 'RA CLI');
  await assert.rejects(exportCatalog(root, out, release), { code: 'EEXIST' });
  // A page update: the links follow the page commit; the release stays the tag's.
  const page = 'b'.repeat(40), updated = path.join(root, 'update');
  await exportCatalog(root, updated, { ...release, pageCommit: page });
  assert.ok((await readFile(path.join(updated, 'README.md'), 'utf8')).includes(`/blob/${page}/CHANGELOG.md)`));
  assert.ok((await readFile(path.join(updated, 'GUIDES.md'), 'utf8')).includes(`/blob/${page}/LICENSE)`));
  const again = JSON.parse(await readFile(path.join(updated, 'release.json'), 'utf8'));
  assert.equal(again.sourceCommit, release.sourceCommit); assert.equal(again.pageCommit, page);
  await assert.rejects(exportCatalog(root, path.join(root, 'bad'), { ...release, pageCommit: 'main' }), /metadata/);
});

test('catalog fails closed on a version mismatch, an undated release, unpublished notes or a bad size', async t => {
  const { root, out } = await fixture(t);
  await assert.rejects(exportCatalog(root, out, { ...release, version: '9.9.9' }), /metadata/);
  await assert.rejects(exportCatalog(root, out, { ...release, sourceCommit: 'abc' }), /metadata/);
  await assert.rejects(exportCatalog(root, out, { ...release, size: '<b>big</b>' }), /metadata/);
  await writeFile(path.join(root, 'CHANGELOG.md'), '## Unreleased\n\n## 1.2.3 - not released yet\n');
  await assert.rejects(exportCatalog(root, out, release), /does not identify this release/);
  await writeFile(path.join(root, 'CHANGELOG.md'), '## Unreleased\n\n- `auth`: not published\n\n## 1.2.3 - 2026-01-01\n');
  await assert.rejects(exportCatalog(root, out, release), /unreleased/);
  await assert.rejects(readdir(out), { code: 'ENOENT' }); // Nothing is written before the checks.
  await writeFile(path.join(root, 'README.md'), '[Out](../../secret.md)\n');
  await writeFile(path.join(root, 'CHANGELOG.md'), '## 1.2.3 - 2026-01-01\n');
  await assert.rejects(exportCatalog(root, out, release), /escapes source/);
  await writeFile(path.join(root, 'README.md'), '# ra\n');
  await writeFile(path.join(root, 'docs/AUTH.md'), 'No title.\n');
  await assert.rejects(exportCatalog(root, out, release), /docs\/AUTH\.md has no title/);
});

test('an empty Unreleased section, or one with the "- None." placeholder, holds no notes and is left out of the page', () => {
  for (const changelog of ['## 1.2.3 - 2026-01-01\n', '## Unreleased\n\n## 1.2.3 - x\n', '## Unreleased\n\n\n  \n## 1.2.3 - x\n', '## Unreleased\n\n- None.\n\n## 1.2.3 - x\n', '## Unreleased\r\n\r\n- None.\r\n\r\n## 1.2.3 - x\r\n']) {
    assert.equal(pendingNotes(changelog), '', JSON.stringify(changelog));
    assert.doesNotMatch(withoutEmptyUnreleased(changelog), /Unreleased/, JSON.stringify(changelog));
    assert.match(withoutEmptyUnreleased(changelog), /^## 1\.2\.3 - /m);
  }
  assert.equal(withoutEmptyUnreleased('# C\n\n## Unreleased\n'), '# C\n\n');
  for (const notes of ['- Not published\n', '- None.\n- Not published\n', '- None.\n- None.\n', '- None. Except this.\n', 'Nothing yet.\n']) {
    const changelog = `## Unreleased\n\n${notes}\n## 1.2.3 - x\n`;
    assert.notEqual(pendingNotes(changelog), '', notes); assert.match(withoutEmptyUnreleased(changelog), /## Unreleased/);
  }
});

test('screenshots: none now; later only listed, NN-caption named, small images, after review', async t => {
  const { root, out, tool } = await fixture(t);
  const bytes = Buffer.from([137, 80, 78, 71]);
  await writeFile(path.join(root, 'catalog/screenshots/01-subjects-query.png'), bytes);
  await writeFile(path.join(root, 'catalog/screenshots/02-report-pdf.webp'), bytes);
  tool.screenshots = ['01-subjects-query.png', '02-report-pdf.webp'];
  await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
  await exportCatalog(root, out, release);
  assert.deepEqual(await readdir(path.join(out, 'screenshots')), ['01-subjects-query.png', '02-report-pdf.webp']);
  assert.deepEqual(await readFile(path.join(out, 'screenshots/01-subjects-query.png')), bytes);
  for (const [list, message] of [[['../../references/private.png'], /safe image/], [['subjects.png'], /safe image/], [['01-Subjects.png'], /safe image/], [['01-a.bmp'], /safe image/],
    [['01-subjects-query.png', '01-subjects-query.png'], /listed twice/], [['03-missing.png'], /ENOENT/], [Array.from({ length: MAX_SCREENSHOTS + 1 }, (_, i) => `${String(i).padStart(2, '0')}-x.png`), /At most 12/]]) {
    tool.screenshots = list; await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
    await assert.rejects(exportCatalog(root, path.join(root, `x${Math.random()}`), release), message, JSON.stringify(list));
  }
  await writeFile(path.join(root, 'catalog/screenshots/04-large.png'), Buffer.alloc(2 * 1024 * 1024 + 1));
  tool.screenshots = ['04-large.png']; await writeFile(path.join(root, 'catalog/tool.json'), JSON.stringify(tool));
  await assert.rejects(exportCatalog(root, path.join(root, 'large'), release), /larger than 2 MiB/);
});

test('the size beside the version is the package as npm reports it', () => {
  assert.equal(packageSize({ dist: { unpackedSize: 2_096_365 } }), '2.1 MB');
  assert.equal(packageSize({ dist: { unpackedSize: 864_987 } }), '865 kB');
  assert.equal(packageSize({ dist: { unpackedSize: 12 } }), '1 kB');
  for (const bad of [undefined, {}, { dist: {} }, { dist: { unpackedSize: -1 } }, { dist: { unpackedSize: '5' } }]) assert.equal(packageSize(bad), undefined);
});
