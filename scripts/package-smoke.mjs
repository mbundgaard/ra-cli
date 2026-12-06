// The package check: packs RaCli, checks every file in the archive against the list of
// what may ship, installs the archive globally into a throwaway prefix, and runs the
// installed `ra` from outside the repository with a throwaway home folder, so that no
// saved login of the user running it is read or changed. Nothing here contacts Oracle:
// the only commands run are help, version, the guides, local commands and dry runs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GUIDES, PLANNED } from '../dist/docs.js';

const root = process.cwd();
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const temp = await mkdtemp(path.join(tmpdir(), 'ra-package-'));
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run through npm run test:package');
const runNpm = (args, cwd) => execFileSync(process.execPath, [npm, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
try {
  // 1. What ships: exactly these files, and every guide `ra docs` offers.
  const [pack] = JSON.parse(runNpm(['pack', '--json', '--ignore-scripts', '--pack-destination', temp], root));
  const guides = new Set(GUIDES.map(guide => `docs/${guide.noun.toUpperCase()}.md`));
  const sources = new Set(readdirSync(path.join(root, 'src')).filter(name => name.endsWith('.ts') && !name.endsWith('.d.ts')).map(name => name.replace(/\.ts$/, '.js')));
  for (const { path: file } of pack.files) {
    const ok = ['bin/ra.js', 'README.md', 'CHANGELOG.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'package.json'].includes(file)
      || /^assets\/fonts\/[\w.-]+\.(ttf|txt)$/.test(file) || guides.has(file)
      || (/^dist\/[\w.-]+\.js$/.test(file) && sources.has(file.slice(5)));
    assert.ok(ok, `Unexpected package file: ${file}`);
  }
  // Said outright, though the list above already refuses them: the catalog inputs, the
  // release and catalog scripts, the workflows, tests, sources and research never ship.
  for (const { path: file } of pack.files) assert.doesNotMatch(file, /^(catalog|scripts|\.github|tests|src|research|references)\/|^AGENTS\.md$/, `${file} must not ship`);
  for (const guide of guides) assert.ok(pack.files.some(file => file.path === guide), `Guide missing from the package: ${guide}`);
  for (const name of sources) assert.ok(pack.files.some(file => file.path === `dist/${name}`), `Compiled module missing from the package: dist/${name}`);
  assert.equal(pack.version, pkg.version);

  // 2. Install it as a user would (npm install -g), into a throwaway prefix.
  const prefix = path.join(temp, 'global'), home = path.join(temp, 'home'), work = path.join(temp, 'work');
  await Promise.all([mkdir(prefix), mkdir(home), mkdir(work)]);
  runNpm(['install', '--global', '--prefix', prefix, '--ignore-scripts', '--no-audit', '--no-fund', path.join(temp, pack.filename)], temp);
  const windows = process.platform === 'win32';
  const shim = windows ? path.join(prefix, 'ra.cmd') : path.join(prefix, 'bin', 'ra');
  const installed = windows ? path.join(prefix, 'node_modules', '@muneris', 'ra-cli') : path.join(prefix, 'lib', 'node_modules', '@muneris', 'ra-cli');
  assert.ok(existsSync(shim), `No ra command after a global install: ${shim}`);
  // A home folder of its own: the installed ra keeps its state there, not in the user's.
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const ra = (args, expectedCode = 0) => {
    const result = spawnSync(`"${shim}" ${args}`, { shell: true, cwd: work, env, encoding: 'utf8' });
    if (result.status !== expectedCode) throw new Error(`ra ${args}: exit ${result.status}, expected ${expectedCode}\n${result.stderr ?? result.error?.message}`);
    return result.stdout;
  };
  const data = args => JSON.parse(ra(args)).data;

  // 3. Help, version and the guides, from the installed package.
  const help = ra('--help');
  for (const { noun } of GUIDES) assert.match(help, new RegExp(`\\n  ${noun}\\b`), `ra --help lists ${noun}`);
  assert.match(help, /ra docs <noun>/);
  for (const { noun } of PLANNED) assert.match(help, new RegExp(`Planned, not in this version: ${noun} `));
  assert.equal(ra('--version').trim(), pkg.version);
  assert.equal(data('version').version, pkg.version);
  const listed = data('docs');
  assert.deepEqual(listed.guides.map(guide => guide.noun), GUIDES.map(guide => guide.noun));
  for (const { noun } of GUIDES) {
    const printed = ra(`docs ${noun}`);
    assert.equal(printed.replace(/\r\n/g, '\n'), (await readFile(path.join(root, 'docs', `${noun.toUpperCase()}.md`), 'utf8')).replace(/\r\n/g, '\n'), `ra docs ${noun} prints the shipped guide`);
    assert.match(ra(`${noun} --help`), new RegExp(`Guide: ra docs ${noun}`));
  }
  for (const { noun } of PLANNED) ra(`docs ${noun}`, 6);

  // 4. Local commands: the built-in environments, and a state that is the throwaway one.
  assert.deepEqual(Object.keys(data('auth env').environments), ['mte2', 'mte4', 'mte5']);
  const status = data('auth status');
  assert.equal(status.state, 'no-tokens'); assert.equal(status.activeCompany, null);
  assert.ok(path.resolve(status.configPath).startsWith(path.resolve(home)), `the installed ra used ${status.configPath}, not the throwaway home`);

  // 5. Dry runs, which send nothing. Two that need no saved login, then with a saved
  // company of invented values at a host that does not exist.
  const token = Buffer.from('00000000-0000-4000-8000-0000000000ab.SyntheticAbc1234').toString('base64').replace(/=+$/, '');
  const link = data(`password set --dry-run --link "https://ors-idm.mte2.oraclerestaurants.com/oidc-ui/?root=setpwd&token=${token}"`);
  assert.equal(link.networkSent, false); assert.ok(!JSON.stringify(link).includes(token));
  const remark = data('feedback send --message "Package check" --category test --dry-run');
  assert.equal(remark.networkSent, false); assert.equal(remark.body.product, 'ra-cli'); assert.equal(remark.body.productVersion, pkg.version);
  const auth = { authUrl: 'https://idm.example.invalid', apiUrl: 'https://portal.example.invalid', clientId: 'U3ludGhldGlj', orgName: 'SYNTHETIC', username: 'Synthetic_User' };
  const tokens = { idToken: 'synthetic-id', refreshToken: 'synthetic-refresh', codeVerifier: 'a'.repeat(43), obtainedAt: new Date().toISOString(), expiresIn: 3600 };
  await mkdir(path.dirname(status.configPath), { recursive: true });
  await writeFile(status.configPath, JSON.stringify({ schemaVersion: 2, product: 'ra', activeCompany: 'SYNTHETIC@idm.example.invalid', companies: { 'SYNTHETIC@idm.example.invalid': { schemaVersion: 1, auth, tokens } } }));
  for (const args of ['api-activity apis --dry-run', 'api-accounts types --dry-run', 'api-activity list --api synthA --date 2026-01-31 --dry-run']) {
    const dry = data(args);
    assert.equal(dry.dryRun, true, args); assert.equal(dry.networkSent, false, args);
  }

  // 6. The PDF renderer finds its fonts and its library in the installed package.
  const renderer = pathToFileURL(path.join(installed, 'dist', 'report-pdf.js')).href;
  const probe = `import(${JSON.stringify(renderer)}).then(async m=>{const pdf=await m.renderReport({title:'Package check',rows:0,warnings:[],components:[{id:'1',title:'Part',width:12,blocks:[{kind:'message',text:'Rendered from the installed package.',muted:false}]}]},{page:'A4',printedAt:'2026-01-31 08:00',parameters:[],locale:'invariant'});process.stdout.write(Buffer.from(pdf.subarray(0,5)).toString())})`;
  assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', probe], { cwd: work, encoding: 'utf8' }), '%PDF-');

  console.log(`Package check passed: ${pack.files.length} files, ${GUIDES.length} guides, installed globally and run from outside the repository with a throwaway home; no catalog input, script or developer document ships. No live API or user state used.`);
} finally { await rm(temp, { recursive: true, force: true }); }
