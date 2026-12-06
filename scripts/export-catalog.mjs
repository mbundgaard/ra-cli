// Exports RaCli's public catalog bundle for the Muneris tools site
// (https://tools.muneris.cloud/): tool.json, release.json, three documents (each a tab)
// and the reviewed screenshots listed in catalog/tool.json, with relative links anchored
// to the release commit on GitHub. It runs from the release tag (see
// scripts/publish-catalog.mjs) and copies nothing that is not named here. Adapted from the
// approach of the STS and BI CLIs; no code is shared with them.
//
// The tabs (every Markdown file in the bundle is a tab on the site):
//   Overview    README.md, without the part marked as GitHub-only
//   Guides      every guide the package ships (docs/<NOUN>.md in package.json "files",
//               in that order, which a test keeps equal to `ra docs`), on one page with
//               a list of contents at the top. A new noun's guide joins it by being
//               added to "files", as "Adding a noun" requires anyway.
//   Changelog   CHANGELOG.md, without an empty Unreleased section
// and, when screenshots are listed, the site adds a Screenshots tab last by itself.
import { readFile, writeFile, mkdir, lstat, realpath, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACKAGE = '@muneris/ra-cli';
export const REPOSITORY = 'mbundgaard/ra-cli';
export const TABS = [['README.md', 'Overview', 1], ['GUIDES.md', 'Guides', 2], ['CHANGELOG.md', 'Changelog', 100]];
export const SCREENSHOT = /^\d{2}-[a-z0-9][a-z0-9-]*\.(png|jpe?g|gif|webp|avif)$/;
export const MAX_SCREENSHOTS = 12, MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
// The README part shown on GitHub and npm but not on the site, whose page already shows
// the name, the description and the version above the tabs.
const HIDE = /<!-- site: hide -->[\s\S]*?<!-- \/site: hide -->\n*/g;

async function safeSource(root, relative) {
  const file = path.join(root, relative);
  let component = root;
  for (const part of relative.split('/')) {
    component = path.join(component, part);
    if ((await lstat(component)).isSymbolicLink()) throw new Error('Catalog sources must not use symlinks');
  }
  if (!(await lstat(file)).isFile() || !(await realpath(file)).startsWith((await realpath(root)) + path.sep)) throw new Error('Catalog source must be a regular file inside the source tree');
  return file;
}
// The guides the package ships, in its order: docs/<NOUN>.md entries of "files".
export function guidesOf(pkg) {
  const guides = (Array.isArray(pkg.files) ? pkg.files : []).filter(file => /^docs\/[A-Z][A-Z-]*\.md$/.test(file));
  if (!guides.length) throw new Error('package.json "files" lists no guide');
  return guides;
}
// The lines under "## Unreleased" that are notes: an empty section, or one holding only
// the "- None." placeholder, has none.
export function pendingNotes(changelog) {
  const section = changelog.replace(/\r\n/g, '\n').split(/^## /m).find(part => /^Unreleased\s*\n/.test(part));
  const body = section ? section.slice(section.indexOf('\n') + 1).trim() : '';
  return body && body !== '- None.' ? body : '';
}
// The published changelog leaves out an Unreleased section with no notes in it.
export function withoutEmptyUnreleased(changelog) {
  return changelog.replace(/\r\n/g, '\n').replace(/^## Unreleased[ \t]*\n(?:\s*- None\.[ \t]*\n)?\s*(?=^## |(?![\s\S]))/m, '');
}
function anchorLinks(text, input, commit) {
  return text.replace(/\]\(([^\s)]+)\)/g, (whole, target) => {
    if (/^[a-z]+:/i.test(target)) return whole;
    const [file, anchor] = target.split('#');
    const resolved = file ? path.posix.normalize(path.posix.join(path.posix.dirname(input), file)) : input;
    if (resolved.startsWith('../') || resolved.startsWith('/')) throw new Error('Documentation link escapes source');
    return `](https://github.com/${REPOSITORY}/blob/${commit}/${resolved}${anchor ? '#' + anchor : ''})`;
  });
}
const frontmatter = ([, title, order]) => `---\ntitle: ${title}\norder: ${order}\n---\n\n`;

export async function exportCatalog(root, output, release) {
  root = path.resolve(root); output = path.resolve(output);
  // Never export over a checkout or into an existing directory.
  if (output === root || root.startsWith(output + path.sep)) throw new Error('Unsafe catalog output directory');
  const pkg = JSON.parse(await readFile(await safeSource(root, 'package.json'), 'utf8'));
  if (pkg.name !== PACKAGE || release.name !== pkg.name || release.version !== pkg.version ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(release.version) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(release.date) || !/^[a-f0-9]{40}$/.test(release.sourceCommit) ||
      (release.size !== undefined && (typeof release.size !== 'string' || !/^[\d.]+ [kM]B$/.test(release.size))) ||
      (release.pageCommit !== undefined && !/^[a-f0-9]{40}$/.test(release.pageCommit))) throw new Error('Release metadata must match this stable source version');
  const frame = JSON.parse(await readFile(await safeSource(root, 'catalog/tool.json'), 'utf8'));
  if (frame.distribution?.type !== 'npm' || frame.distribution.package !== pkg.name || !Array.isArray(frame.screenshots)) throw new Error('Invalid catalog metadata');
  const changelog = await readFile(await safeSource(root, 'CHANGELOG.md'), 'utf8');
  if (!changelog.split(/\r?\n/).some(line => line.startsWith(`## ${release.version} - `) && / - \d{4}-\d{2}-\d{2}$/.test(line))) throw new Error('Changelog does not identify this release');
  if (pendingNotes(changelog)) throw new Error('Cannot export unreleased notes as published documentation');
  // Screenshots: reviewed, listed one by one, named NN-caption.ext (the site sorts by name
  // and makes the caption from it), and small enough for a web page.
  if (frame.screenshots.length > MAX_SCREENSHOTS) throw new Error(`At most ${MAX_SCREENSHOTS} screenshots`);
  const screenshots = [];
  for (const file of frame.screenshots) {
    if (typeof file !== 'string' || !SCREENSHOT.test(file)) throw new Error('Screenshot must be an explicitly listed safe image filename such as 01-subjects-query.png');
    const source = await safeSource(root, 'catalog/screenshots/' + file);
    if ((await lstat(source)).size > MAX_SCREENSHOT_BYTES) throw new Error(`Screenshot ${file} is larger than 2 MiB`);
    screenshots.push([file, source]);
  }
  if (new Set(frame.screenshots).size !== frame.screenshots.length) throw new Error('A screenshot is listed twice');

  // Links point at the commit the page text comes from: the release's, or a later page update's.
  const linkCommit = release.pageCommit ?? release.sourceCommit;
  const read = async input => (await readFile(await safeSource(root, input), 'utf8')).replace(/\r\n/g, '\n');
  const overview = anchorLinks((await read('README.md')).replace(HIDE, ''), 'README.md', linkCommit);
  const guides = [];
  for (const input of guidesOf(pkg)) {
    const text = anchorLinks(await read(input), input, linkCommit);
    const title = /^# (.+)$/m.exec(text)?.[1].trim();
    if (!title) throw new Error(`${input} has no title`);
    const noun = path.posix.basename(input, '.md').toLowerCase();
    guides.push({ noun, title, text: text.trim() });
  }
  const guidePage = ['# Guides', '',
    `These are the guides that \`ra docs\` prints for version ${release.version}, one per noun. They are written for the agent using \`ra\`: what to run, what to expect, and what each refusal means. In a terminal, \`ra docs <noun>\` prints one.`, '',
    ...guides.map(guide => `- <a href="#guide-${guide.noun}">${guide.title}</a>: \`ra docs ${guide.noun}\``), '',
    ...guides.flatMap(guide => ['---', '', `<a id="guide-${guide.noun}"></a>`, '', guide.text, '']),
  ].join('\n');
  const history = anchorLinks(withoutEmptyUnreleased(await read('CHANGELOG.md')), 'CHANGELOG.md', linkCommit);
  const contents = [[TABS[0], overview], [TABS[1], guidePage], [TABS[2], history]];

  await mkdir(output); // Must not exist: nothing unreviewed is left behind or merged.
  const { screenshots: reviewedScreenshots, ...tool } = frame;
  const npm = `https://www.npmjs.com/package/${PACKAGE}`, install = `npm install --global ${PACKAGE}@${release.version}`;
  await writeFile(path.join(output, 'tool.json'), JSON.stringify(tool, null, 2) + '\n');
  await writeFile(path.join(output, 'release.json'), JSON.stringify({
    version: release.version, date: release.date, ...(release.size ? { size: release.size } : {}), url: npm, install,
    actions: [
      { type: 'command', label: 'Install with npm', text: install },
      { type: 'link', label: 'View on npm', url: npm },
    ],
    sourceCommit: release.sourceCommit,
    source: `https://github.com/${REPOSITORY}/tree/${release.sourceCommit}`,
    ...(release.pageCommit ? { pageCommit: release.pageCommit } : {}),
  }, null, 2) + '\n');
  for (const [tab, text] of contents) await writeFile(path.join(output, tab[0]), frontmatter(tab) + text.trimEnd() + '\n');
  if (screenshots.length) await mkdir(path.join(output, 'screenshots'));
  for (const [name, file] of screenshots) await copyFile(file, path.join(output, 'screenshots', name));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [output, metadata] = process.argv.slice(2);
  if (!output || !metadata) throw new Error('Usage: node scripts/export-catalog.mjs <new-output-directory> <release-metadata.json>');
  await exportCatalog(sourceRoot, output, JSON.parse(await readFile(metadata, 'utf8')));
  console.log('Exported the listed public catalog content. Nothing else was copied.');
}
