// Prepares this release's catalog bundle inside a MunerisTools checkout.
// .github/workflows/publish-catalog.yml clones MunerisTools, runs this script and
// commits the result. Committing and pushing stay in the workflow; this script only
// verifies the release and replaces site/tools/ra-cli/ in the given checkout.
// Adapted from the STS and BI CLIs' approach; no code is shared with them.
import { readFile, writeFile, appendFile, mkdtemp, rm, cp, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const slug = 'ra-cli';
const packageName = '@muneris/ra-cli';
const repository = 'mbundgaard/ra-cli';
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function validateTag(tag, pkg) {
  if (pkg.name !== packageName) throw new Error('Unexpected npm package name');
  if (typeof tag !== 'string' || !stable.test(tag.slice(1)) || tag[0] !== 'v') throw new Error('Catalog publishing needs a stable release tag such as v1.2.3');
  if (tag !== `v${pkg.version}`) throw new Error(`Tag ${tag} does not match package version ${pkg.version}`);
  return pkg.version;
}

// The catalog describes a published release only: not a draft, not a prerelease.
export function releaseMetadata(tag, pkg, release, commit) {
  if (!release || release.tag_name !== tag || release.draft || release.prerelease || !/^\d{4}-\d{2}-\d{2}T/.test(release.published_at ?? '')) {
    throw new Error(`Expected a published GitHub release for ${tag}`);
  }
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Expected the full commit hash of the release tag');
  return { name: pkg.name, version: pkg.version, date: release.published_at.slice(0, 10), sourceCommit: commit };
}

// The size the site shows beside the version: the package as npm reports it, unpacked.
export function packageSize(published) {
  const bytes = published?.dist?.unpackedSize;
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return undefined;
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`;
}

export function compareVersions(a, b) {
  const left = a.split('.').map(BigInt), right = b.split('.').map(BigInt);
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  return 0;
}

// Never replace a newer catalog entry with an older release. Publishing the same
// version again is allowed, so a failed run can be repeated.
export function assertNotDowngrade(previous, version) {
  if (previous && typeof previous.version === 'string' && stable.test(previous.version) && compareVersions(version, previous.version) < 0) {
    throw new Error(`Refusing to replace catalog version ${previous.version} with older ${version}`);
  }
}

export async function replaceBundle(exported, toolsRoot) {
  const tools = path.join(toolsRoot, 'site', 'tools');
  if (!(await stat(tools)).isDirectory()) throw new Error('Not a MunerisTools checkout: site/tools is missing');
  const target = path.join(tools, slug);
  await rm(target, { recursive: true, force: true });
  await cp(exported, target, { recursive: true });
  return target;
}

// The files that make up the published program. A page update may come from a later
// commit of main only when none of them changed since the release tag, so the page still
// describes exactly what npm holds.
export const PROGRAM = ['bin', 'src', 'package.json', 'package-lock.json'];
const git = (source, ...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
export function checkPageCommit(source, tag, page) {
  const tagCommit = git(source, 'rev-parse', `refs/tags/${tag}^{commit}`);
  if (page === tagCommit) return tagCommit;
  const reachable = (ancestor, descendant) => { try { git(source, 'merge-base', '--is-ancestor', ancestor, descendant); return true; } catch { return false; } };
  if (!reachable(tagCommit, page)) throw new Error(`The page commit ${page} does not follow the release tag ${tag}`);
  if (!reachable(page, 'refs/remotes/origin/main')) throw new Error(`The page commit ${page} is not on main`);
  const changed = git(source, 'diff', '--name-only', tagCommit, page, '--', ...PROGRAM);
  if (changed) throw new Error(`The program changed since ${tag} (${changed.split('\n').join(', ')}); publish a new version instead`);
  return tagCommit;
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}

async function fetchJson(url, headers = {}) {
  const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'ra-cli-catalog-publish', ...headers }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  return { status: response.status, body: response.ok ? await response.json() : undefined };
}

// The registry can answer 404 for a few minutes after a successful publish.
async function requirePublished(version, attempts = 10, delayMs = 30000) {
  for (let attempt = 1; ; attempt++) {
    const { status, body } = await fetchJson(`https://registry.npmjs.org/${packageName.replace('/', '%2f')}/${version}`, { 'Cache-Control': 'no-cache' });
    if (status === 200 && body.version === version) return body;
    if (status !== 404) throw new Error(`Cannot confirm npm publication: registry HTTP ${status}`);
    if (attempt >= attempts) throw new Error(`${packageName}@${version} is not on npm; publish it before its catalog entry`);
    console.log(`${packageName}@${version} is not visible on npm yet; retrying (${attempt}/${attempts}).`);
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
}

async function main() {
  const tag = process.env.RA_RELEASE_TAG;
  const source = path.resolve(process.env.RA_SOURCE_DIR ?? '');
  const tools = path.resolve(process.env.MUNERISTOOLS_DIR ?? '');
  if (!process.env.RA_SOURCE_DIR || !process.env.MUNERISTOOLS_DIR) throw new Error('Set RA_SOURCE_DIR (release tag checkout) and MUNERISTOOLS_DIR (MunerisTools checkout)');
  const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
  const version = validateTag(tag, pkg);
  // The source checkout is the tag, or for a page update a later commit of main (RA_PAGE_REF).
  const head = git(source, 'rev-parse', 'HEAD');
  const commit = process.env.RA_PAGE_REF ? checkPageCommit(source, tag, head) : head;
  const auth = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const release = await fetchJson(`https://api.github.com/repos/${repository}/releases/tags/${tag}`, auth);
  if (release.status !== 200) throw new Error(`Cannot read the GitHub release for ${tag}: HTTP ${release.status}`);
  const metadata = releaseMetadata(tag, pkg, release.body, commit);
  if (head !== commit) metadata.pageCommit = head;
  const size = packageSize(await requirePublished(version));
  if (size) metadata.size = size;
  assertNotDowngrade(await readJson(path.join(tools, 'site', 'tools', slug, 'release.json')), version);
  const temp = await mkdtemp(path.join(tmpdir(), 'ra-catalog-publish-'));
  try {
    const data = path.join(temp, 'release.json'), exported = path.join(temp, 'export');
    await writeFile(data, JSON.stringify(metadata));
    // The release tag's own exporter decides what is public. It gets no tokens.
    const env = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
    execFileSync(process.execPath, [path.join(source, 'scripts/export-catalog.mjs'), exported, data], { env, stdio: 'inherit', timeout: 30000 });
    await replaceBundle(exported, tools);
  } finally { await rm(temp, { recursive: true, force: true }); }
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `kind=${head === commit ? 'publish' : 'update'}\n`);
  console.log(`Prepared site/tools/${slug} for ${packageName}@${version} (${commit}${head === commit ? '' : `, page text from ${head}`}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
