// Exports RaCli's public catalog bundle for the Muneris tools site
// (https://tools.muneris.cloud/): tool.json, release.json and a fixed list of documents,
// each a tab, with relative links anchored to the release commit on GitHub. It runs from
// the release tag (see scripts/publish-catalog.mjs) and copies nothing that is not listed
// here. Adapted from the approach of the STS and BI CLIs; no code is shared with them.
import { readFile, writeFile, mkdir, lstat, realpath, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACKAGE = '@muneris/ra-cli';
export const REPOSITORY = 'mbundgaard/ra-cli';
// [source, file in the bundle, tab title, tab order]. The guides are the ones `ra docs`
// prints, in the same order; a test keeps this list in step with GUIDES in src/docs.ts.
export const documents = [
  ['README.md', 'README.md', 'Overview', 1],
  ['docs/AUTH.md', 'AUTH.md', 'Login', 2],
  ['docs/COMPANY.md', 'COMPANY.md', 'Companies', 3],
  ['docs/SUBJECTS.md', 'SUBJECTS.md', 'Subjects', 4],
  ['docs/REPORTS.md', 'REPORTS.md', 'Reports', 5],
  ['docs/CHECKS.md', 'CHECKS.md', 'Checks', 6],
  ['docs/API-ACTIVITY.md', 'API-ACTIVITY.md', 'API activity', 7],
  ['docs/API-ACCOUNTS.md', 'API-ACCOUNTS.md', 'API accounts', 8],
  ['docs/PASSWORD.md', 'PASSWORD.md', 'Password links', 9],
  ['docs/FEEDBACK.md', 'FEEDBACK.md', 'Feedback', 10],
  ['CHANGELOG.md', 'CHANGELOG.md', 'Changelog', 100],
];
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
// The lines under "## Unreleased" that are notes: an empty section, or one holding only
// the "- None." placeholder, has none.
export function pendingNotes(changelog) {
  const section = changelog.replace(/\r\n/g, '\n').split(/^## /m).find(part => /^Unreleased\s*\n/.test(part));
  const body = section ? section.slice(section.indexOf('\n') + 1).trim() : '';
  return body && body !== '- None.' ? body : '';
}
export async function exportCatalog(root, output, release) {
  root = path.resolve(root); output = path.resolve(output);
  // Never export over a checkout or into an existing directory.
  if (output === root || root.startsWith(output + path.sep)) throw new Error('Unsafe catalog output directory');
  const pkg = JSON.parse(await readFile(await safeSource(root, 'package.json'), 'utf8'));
  if (pkg.name !== PACKAGE || release.name !== pkg.name || release.version !== pkg.version ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(release.version) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(release.date) || !/^[a-f0-9]{40}$/.test(release.sourceCommit)) throw new Error('Release metadata must match this stable source version');
  const frame = JSON.parse(await readFile(await safeSource(root, 'catalog/tool.json'), 'utf8'));
  if (frame.distribution?.type !== 'npm' || frame.distribution.package !== pkg.name || !Array.isArray(frame.screenshots)) throw new Error('Invalid catalog metadata');
  const changelog = await readFile(await safeSource(root, 'CHANGELOG.md'), 'utf8');
  if (!changelog.split(/\r?\n/).some(line => line.startsWith(`## ${release.version} - `) && / - \d{4}-\d{2}-\d{2}$/.test(line))) throw new Error('Changelog does not identify this release');
  if (pendingNotes(changelog)) throw new Error('Cannot export unreleased notes as published documentation');
  const screenshots = [];
  for (const file of frame.screenshots) {
    if (typeof file !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(png|jpe?g|gif|webp|avif)$/i.test(file)) throw new Error('Screenshot must be an explicitly listed safe image filename');
    screenshots.push([file, await safeSource(root, 'catalog/screenshots/' + file)]);
  }
  const contents = [];
  for (const [input, name, title, order] of documents) {
    let text = await readFile(await safeSource(root, input), 'utf8');
    text = text.replace(/\]\(([^\s)]+)\)/g, (whole, target) => {
      if (/^[a-z]+:/i.test(target)) return whole;
      const [file, anchor] = target.split('#');
      const resolved = file ? path.posix.normalize(path.posix.join(path.posix.dirname(input), file)) : input;
      if (resolved.startsWith('../') || resolved.startsWith('/')) throw new Error('Documentation link escapes source');
      return `](https://github.com/${REPOSITORY}/blob/${release.sourceCommit}/${resolved}${anchor ? '#' + anchor : ''})`;
    });
    contents.push([name, `---\ntitle: ${title}\norder: ${order}\n---\n\n${text.replace(/\r\n/g, '\n')}`]);
  }
  await mkdir(output); // Must not exist: nothing unreviewed is left behind or merged.
  const { screenshots: reviewedScreenshots, ...tool } = frame;
  const npm = `https://www.npmjs.com/package/${PACKAGE}`, install = `npm install --global ${PACKAGE}@${release.version}`;
  await writeFile(path.join(output, 'tool.json'), JSON.stringify(tool, null, 2) + '\n');
  await writeFile(path.join(output, 'release.json'), JSON.stringify({
    version: release.version, date: release.date, url: npm, install,
    actions: [
      { type: 'command', label: 'Install with npm', text: install },
      { type: 'link', label: 'View on npm', url: npm },
    ],
    sourceCommit: release.sourceCommit,
    source: `https://github.com/${REPOSITORY}/tree/${release.sourceCommit}`,
  }, null, 2) + '\n');
  for (const [name, text] of contents) await writeFile(path.join(output, name), text);
  if (screenshots.length) await mkdir(path.join(output, 'screenshots'));
  for (const [name, file] of screenshots) await copyFile(file, path.join(output, 'screenshots', name));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [output, metadata] = process.argv.slice(2);
  if (!output || !metadata) throw new Error('Usage: node scripts/export-catalog.mjs <new-output-directory> <release-metadata.json>');
  await exportCatalog(sourceRoot, output, JSON.parse(await readFile(metadata, 'utf8')));
  console.log('Exported the listed public catalog content. Nothing else was copied.');
}
