import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setup, tokens } from './helpers.mjs';
import { StateStore, companyKey, validateCompanies, DAY, HOUR } from '../dist/state.js';
import { executeRead, apiRequest } from '../dist/execute.js';

function profile(org, url) {
  return { schemaVersion: 1, auth: { orgName: org, username: 'Synthetic_User', clientId: 'opaque==', authUrl: url, apiUrl: url },
    tokens: { ...tokens(), idToken: org + '-id', refreshToken: org + '-refresh', expiresIn: 14 * DAY / 1000 },
    refreshAfter: new Date(Date.now() + DAY).toISOString() };
}
async function save(s, profiles) {
  const keys = profiles.map(p => companyKey(p.auth));
  await s.store.saveCompanies({ schemaVersion: 2, product: 'ra', activeCompany: keys[0], companies: Object.fromEntries(profiles.map((p,i) => [keys[i],p])) });
  return keys;
}

test('reject foreign and untagged state; do not erase malformed state', async t => {
  const s = await setup(t);
  for (const product of ['bi','sts','cc']) assert.throws(() => validateCompanies({ schemaVersion: 2, product, activeCompany: null, companies: {} }));
  assert.throws(() => validateCompanies({ schemaVersion: 1, auth: {} }));
  await fs.writeFile(s.store.file, '{broken');
  assert.equal((await s.run(['auth','status'])).code, 12);
  assert.equal(await fs.readFile(s.store.file,'utf8'), '{broken');
});

test('select exact company, duplicate login, staged config and delete preserve siblings', async t => {
  const s = await setup(t), a = profile('A',s.url), b = profile('B',s.url), [ka,kb] = await save(s,[a,b]);
  assert.equal((await s.run(['company','select','B'])).code,6);
  assert.equal((await s.run(['auth','config','--org','B'])).code,0);
  const login = await s.run(['auth','login']);
  assert.equal(JSON.parse(login.stdout).data.alreadyStored,true);
  assert.equal((await s.store.loadCompanies()).activeCompany,ka);
  assert.equal((await s.run(['company','select',kb])).code,0);
  assert.equal((await s.store.loadCompanies()).pending,undefined);
  assert.equal((await s.run(['company','delete',kb])).code,0);
  const registry = await s.store.loadCompanies();
  assert.equal(registry.activeCompany,null); assert.deepEqual(registry.companies[ka],a);
  assert.equal(s.calls.length,0);
});

test('failed login preserves profiles and active selection', async t => {
  const s = await setup(t,(_,res)=>{res.writeHead(401);res.end('private-error');});
  const [key] = await save(s,[profile('A',s.url)]);
  await s.run(['auth','config','--org','B']);
  const before = await fs.readFile(s.store.file,'utf8');
  const result=await s.run(['auth','login','--password','synthetic']);
  assert.equal(result.code,9); assert.doesNotMatch(result.stderr,/private-error/);
  assert.equal(await fs.readFile(s.store.file,'utf8'),before);
  assert.equal((await s.store.loadCompanies()).activeCompany,key);
});

test('definition and filters preserve raw data bytes and use no cookie', async t => {
  const s = await setup(t,(req,res)=>{assert.equal(req.headers.authorization,'Bearer A-id');assert.equal(req.headers.cookie,undefined);res.end('{ "large":9007199254740993 }\r\n');});
  await save(s,[profile('A',s.url)]);
  const result=await s.run(['reports','show','50']);
  assert.equal(result.code,0,result.stderr);assert.equal(result.stdout,'{ "large":9007199254740993 }\r\n');
  assert.equal(s.calls[0],'/A/reports/v1/reports/50');
  assert.equal((await s.run(['reports','filters','118','--context','checksearch'])).code,0);
  assert.equal(s.calls[1],'/A/reports/v1/reports/filters/checksearch/118');
});

test('report parameters preserved byte-for-byte; no extra section calls', async t => {
  const raw='{ "locationSelection":{"locationIdList":[["synthetic"]]}, "exact":9007199254740993 }\n';
  const s=await setup(t,async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);assert.equal(Buffer.concat(chunks).toString(),raw);res.end('RESULT');});
  await save(s,[profile('A',s.url)]);const file=path.join(s.directory,'params.json');await fs.writeFile(file,raw);
  const r=await s.run(['reports','run','50','--section','12209','--parameters',file]);
  assert.equal(r.code,0,r.stderr);assert.equal(r.stdout,'RESULT');assert.deepEqual(s.calls,['/A/reports/v1/reports/generate/50/12209']);
});

for(const fail of [false,true]) test(`due renewal for multiple profiles; failure=${fail}`,async t=>{
  const s=await setup(t,async(req,res)=>{
    if(req.url.endsWith('/token')){
      const chunks=[];for await(const c of req)chunks.push(c);const form=new URLSearchParams(Buffer.concat(chunks).toString());
      const org=form.get('refresh_token').slice(0,1);
      if(fail && org==='A'){res.writeHead(503);res.end('private');}
      else res.end(JSON.stringify({id_token:org+'-new',refresh_token:org+'-rotated',expires_in:1209600}));
    }else{assert.equal(req.headers.authorization,fail?'Bearer A-id':'Bearer A-new');res.end('OK');}
  });
  const a=profile('A',s.url),b=profile('B',s.url);a.refreshAfter=b.refreshAfter=new Date(Date.now()-HOUR).toISOString();
  const [ka,kb]=await save(s,[a,b]);const before=Date.now();
  assert.equal((await s.run(['reports','show','50'])).code,0);
  const state=await s.store.loadCompanies();assert.equal(state.activeCompany,ka);
  assert.equal(state.companies[kb].tokens.refreshToken,'B-rotated');
  assert.ok(Date.parse(state.companies[ka].refreshAfter)>=before+(fail?HOUR:DAY));
  assert.equal(s.calls.length,3);await s.run(['reports','show','50']);assert.equal(s.calls.length,4);
});

test('expired credentials cleared without network, preserving company',async t=>{
  const s=await setup(t),a=profile('A',s.url);a.tokens.obtainedAt='2000-01-01T00:00:00.000Z';const [key]=await save(s,[a]);
  assert.equal((await s.run(['reports','show','50'])).code,8);assert.equal(s.calls.length,0);
  const registry=await s.store.loadCompanies();assert.equal(registry.activeCompany,key);assert.deepEqual(registry.companies[key].auth,a.auth);assert.equal(registry.companies[key].tokens,undefined);
});

test('help, status, dry run and invalid input never renew',async t=>{
  const s=await setup(t),a=profile('A',s.url);a.refreshAfter=new Date(0).toISOString();await save(s,[a]);
  const before=await fs.readFile(s.store.file,'utf8');
  for(const args of [['--help'],['auth','status'],['company','list'],['reports','show','50','--dry-run'],['reports','show','../50'],['reports','show','50','--timeout','0']])await s.run(args);
  assert.equal(s.calls.length,0);assert.equal(await fs.readFile(s.store.file,'utf8'),before);
});

for(const status of [401,403,302])test(`HTTP ${status} does not retry or follow redirects`,async t=>{
  const s=await setup(t,(_,res)=>{res.writeHead(status,{Location:'/never'});res.end('ORIGINAL');});await save(s,[profile('A',s.url)]);
  const r=await s.run(['reports','show','50']);assert.equal(r.code,status===401?9:11);assert.equal(r.stdout,'ORIGINAL');assert.equal(s.calls.length,1);
});

test('pinned company survives selection changes during maintenance',async t=>{
  const s=await setup(t,(req,res)=>{assert.equal(req.headers.authorization,'Bearer A-id');assert.equal(req.url,'/A/reports/v1/reports/50');res.end('PINNED');});
  const [ka,kb]=await save(s,[profile('A',s.url),profile('B',s.url)]);
  class SwitchingStore extends StateStore{count=0;async loadCompanies(){if(++this.count===2)await new StateStore(this.directory).mutateCompanies(async r=>{r.activeCompany=kb;});return super.loadCompanies();}}
  let out='';t.mock.method(process.stdout,'write',(chunk,callback)=>{out+=chunk.toString();if(typeof callback==='function')callback();return true;});
  const code=await executeRead(new SwitchingStore(s.directory),'test',state=>apiRequest(state,`/${state.auth.orgName}/reports/v1/reports/50`),{quiet:true});
  assert.equal(code,0);assert.equal(out,'PINNED');assert.notEqual(ka,kb);
});
