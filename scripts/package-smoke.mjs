import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const temp = await mkdtemp(path.join(tmpdir(), 'ra-package-'));
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run through npm run test:package');
const runNpm = (args,cwd) => execFileSync(process.execPath,[npm,...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
try {
  const [pack] = JSON.parse(runNpm(['pack','--json','--ignore-scripts','--pack-destination',temp],root));
  for(const file of pack.files){
    assert.ok(/^(bin\/ra\.js|dist\/[\w.-]+|assets\/fonts\/[\w.-]+|docs\/[A-Z-]+\.md|README\.md|CHANGELOG\.md|LICENSE|package\.json)$/.test(file.path), `Unexpected package file: ${file.path}`);
    assert.ok(!/\.map$/.test(file.path), 'Source maps not intended for this scaffold package');
  }
  runNpm(['install','--ignore-scripts','--no-audit','--no-fund',path.join(temp,pack.filename)],temp);
  const shim=path.join(temp,'node_modules','.bin',process.platform==='win32'?'ra.cmd':'ra');
  const help=execSync(`"${shim}" --help`,{cwd:temp,encoding:'utf8'});
  assert.match(help,/reports/);assert.match(help,/subjects/);assert.match(help,/company/);assert.match(help,/auth/);
  assert.match(help,/ra docs <noun>/);
  // The guides must be readable from the installed package, not just from a checkout.
  for(const noun of ['auth','company','subjects','reports','api-activity','api-accounts','password']) assert.match(execSync(`"${shim}" docs ${noun}`,{cwd:temp,encoding:'utf8'}),/^# \S/);
  // The PDF renderer must find its fonts and its library in the installed package.
  const renderer=path.join(temp,'node_modules','@muneris','ra-cli','dist','report-pdf.js').replace(/\\/g,'/');
  const probe=`import('file:///${renderer}').then(async m=>{const pdf=await m.renderReport({title:'Package check',rows:0,warnings:[],components:[{id:'1',title:'Part',width:12,blocks:[{kind:'message',text:'Rendered from the installed package.',muted:false}]}]},{page:'A4',printedAt:'2026-01-31 08:00',parameters:[],locale:'invariant'});process.stdout.write(Buffer.from(pdf.subarray(0,5)).toString())})`;
  assert.equal(execFileSync(process.execPath,['-e',probe],{cwd:temp,encoding:'utf8'}),'%PDF-');
  const version=execSync(`"${shim}" --version`,{cwd:temp,encoding:'utf8'}).trim();
  assert.equal(version,JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version);
  console.log(`Package allowlist and installed ra shim passed (${pack.files.length} files). No live API or user state used.`);
} finally { await rm(temp,{recursive:true,force:true}); }
