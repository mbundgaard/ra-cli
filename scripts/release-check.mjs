// The release gate. The publishing workflow runs it before `npm publish`; run it yourself
// before tagging:
//
//   npm run release:check -- v0.1.0
//
// It checks the tree (package name and version, lockfile, changelog, package settings that
// trusted publishing depends on), runs the real catalog exporter on the tree into a
// throwaway folder, as the catalog job will run it from the tag, then asks GitHub whether
// the repository is public and the npm registry whether the version exists. It reads; it changes nothing. Every
// problem found is listed, and the exit code is 1 when there is one.
import { readFile, appendFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportCatalog, pendingNotes } from './export-catalog.mjs';

export const PACKAGE = '@muneris/ra-cli';
export const REPOSITORY = 'mbundgaard/ra-cli';
export const REPOSITORY_URL = `git+https://github.com/${REPOSITORY}.git`;
export const NOT_RELEASED = 'not released yet';
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The changelog's heading for a version: "## 0.1.0 - 2026-12-08" once released, and
// "## 0.1.0 - not released yet" until the release day. Undefined when there is none.
export function changelogHeading(changelog, version) {
  const match = new RegExp(`^## ${escape(version)} - (.+)$`, 'm').exec(changelog);
  return match ? match[1].trim() : undefined;
}
// The notes under "## Unreleased", one entry per non-blank line. An empty section, or one
// holding only the "- None." placeholder, has none.
export function unreleasedNotes(changelog) {
  const notes = pendingNotes(changelog);
  return notes ? notes.split('\n').map(line => line.trim()).filter(Boolean) : [];
}
const isDate = text => /^\d{4}-\d\d-\d\d$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;

// Everything that can be checked from the tree alone. Returns the problems, one sentence each.
export function checkTree(tag, pkg, lock, changelog) {
  const problems = [];
  if (pkg.name !== PACKAGE) problems.push(`package.json names ${pkg.name}, not ${PACKAGE}`);
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version ?? '')) problems.push(`package.json version ${pkg.version} is not a stable version (x.y.z); this workflow publishes stable versions only`);
  if (tag !== `v${pkg.version}`) problems.push(`the release tag must be v${pkg.version}${tag ? `, not ${tag}` : '; none was given'}`);
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) problems.push('package.json and package-lock.json versions differ; run npm install --package-lock-only');
  if (pkg.private) problems.push('package.json says "private": true');
  if (pkg.publishConfig?.access !== 'public') problems.push('package.json needs "publishConfig": { "access": "public" }');
  if (pkg.repository?.url !== REPOSITORY_URL) problems.push(`package.json repository.url must be exactly ${REPOSITORY_URL}; npm's trusted publishing compares it with the repository`);
  const heading = changelogHeading(changelog, pkg.version);
  if (heading === undefined) problems.push(`CHANGELOG.md has no heading "## ${pkg.version} - <date>"`);
  else if (!isDate(heading)) problems.push(`CHANGELOG.md says "## ${pkg.version} - ${heading}": replace "${heading}" with the release date, yyyy-MM-dd`);
  const unreleased = unreleasedNotes(changelog);
  if (unreleased.length) problems.push(`CHANGELOG.md has ${unreleased.length} line(s) under "## Unreleased"; move them under "## ${pkg.version}" or leave them for a later version on another commit`);
  return problems;
}
// After npm publication, publish-catalog.yml runs the tag's own exporter. A tree that
// cannot be exported would leave the tools site without this release, so the real
// exporter is run here on the real tree, for the version being released, into a
// throwaway folder. Returns the problem, or undefined.
export async function validateCatalogExport(root, pkg, sourceCommit, date = new Date().toISOString().slice(0, 10)) {
  const temp = await mkdtemp(path.join(tmpdir(), 'ra-release-check-'));
  try { await exportCatalog(root, path.join(temp, 'export'), { name: pkg.name, version: pkg.version, date, sourceCommit }); return undefined; }
  catch (error) { return `the catalog export fails for ${pkg.version}: ${error.message}`; }
  finally { await rm(temp, { recursive: true, force: true }); }
}
export const archiveName = pkg => `${pkg.name.replace(/^@/, '').replace('/', '-')}-${pkg.version}.tgz`;

async function remote(pkg) {
  const problems = [];
  // In the workflow, GitHub says how the repository is seen; elsewhere GitHub's public API
  // answers 200 for a public repository and 404 for a private one.
  const visibility = process.env.RA_REPOSITORY_VISIBILITY;
  if (visibility !== undefined) {
    if (visibility !== 'public') problems.push(`the repository is ${visibility || 'of unknown visibility'}; npm adds provenance only for a public repository, and --provenance fails otherwise`);
  } else {
    try {
      const response = await fetch(`https://api.github.com/repos/${REPOSITORY}`, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ra-cli-release-check' } });
      if (response.status === 404) problems.push(`github.com/${REPOSITORY} is not public (GitHub's public API answers 404); make it public before the release`);
      else if (!response.ok) problems.push(`cannot establish whether github.com/${REPOSITORY} is public: GitHub answered HTTP ${response.status}`);
      else if ((await response.json()).private !== false) problems.push(`github.com/${REPOSITORY} is not public`);
    } catch (error) { problems.push(`cannot reach GitHub to see whether the repository is public: ${error.message}`); }
  }
  try {
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${pkg.version}`, { signal: AbortSignal.timeout(20000), headers: { 'Cache-Control': 'no-cache' } });
    if (response.ok) problems.push(`${pkg.name}@${pkg.version} is already on npm; a published version cannot be published again: raise the version`);
    else if (response.status !== 404) problems.push(`cannot establish whether ${pkg.name}@${pkg.version} is on npm: the registry answered HTTP ${response.status}`);
  } catch (error) { problems.push(`cannot reach the npm registry: ${error.message}`); }
  return problems;
}

async function main() {
  const tag = process.argv[2] ?? process.env.RA_RELEASE_TAG;
  const [pkg, lock, changelog] = await Promise.all([readFile('package.json', 'utf8').then(JSON.parse), readFile('package-lock.json', 'utf8').then(JSON.parse), readFile('CHANGELOG.md', 'utf8')]);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const catalog = await validateCatalogExport(process.cwd(), pkg, commit);
  const problems = [...checkTree(tag, pkg, lock, changelog), ...(catalog ? [catalog] : []), ...await remote(pkg)];
  if (problems.length) {
    console.error(`Not ready to release ${tag ?? `v${pkg.version}`}:`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1; return;
  }
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `archive=${archiveName(pkg)}\n`);
  console.log(`Ready to release ${tag}: the tree is consistent, the catalog exports, the repository is public, and ${pkg.name}@${pkg.version} is not on npm.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
