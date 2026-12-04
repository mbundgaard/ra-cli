import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setup, tokens } from './helpers.mjs';
import { StateStore, companyKey, validateCompanies, DAY } from '../dist/state.js';
import { executeRead, apiRequest } from '../dist/execute.js';

function profile(org, url) {
  return { schemaVersion: 1, auth: { orgName: org, username: 'Synthetic_User', clientId: 'opaque==', authUrl: url, apiUrl: url },
    tokens: { ...tokens(), idToken: org + '-id', refreshToken: org + '-refresh', expiresIn: 14 * DAY / 1000 } };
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

test('nothing is renewed ahead of need, however old the saved login is',async t=>{
  const s=await setup(t,(req,res)=>{assert.ok(!req.url.endsWith('/token'));res.end(req.headers.authorization);});
  // Logged in ten days ago with a long-lived ID token: still usable, so no renewal.
  const a=profile('A',s.url),b=profile('B',s.url);a.tokens.obtainedAt=b.tokens.obtainedAt=new Date(Date.now()-10*DAY).toISOString();
  const [ka,kb]=await save(s,[a,b]);
  assert.equal((await s.run(['reports','show','50'])).stdout,'Bearer A-id');assert.equal(s.calls.length,1);
  const state=await s.store.loadCompanies();assert.deepEqual(state.companies[ka],a);assert.deepEqual(state.companies[kb],b);
});

test('a retired refreshAfter field in saved state is accepted, ignored and dropped',async t=>{
  const s=await setup(t,(req,res)=>{assert.ok(!req.url.endsWith('/token'));res.end('OK');});
  const a=profile('A',s.url),key=companyKey(a.auth);
  const legacy={schemaVersion:2,product:'ra',activeCompany:key,companies:{[key]:{...a,refreshAfter:'2000-01-01T00:00:00.000Z'}}};
  await fs.mkdir(s.directory,{recursive:true});await fs.writeFile(s.store.file,JSON.stringify(legacy));
  assert.equal((await s.run(['reports','show','50'])).code,0);assert.equal(s.calls.length,1); // A past date triggers nothing.
  assert.equal((await s.run(['company','select',key])).code,0);
  assert.doesNotMatch(await fs.readFile(s.store.file,'utf8'),/refreshAfter/);
  assert.throws(()=>validateCompanies({...legacy,companies:{[key]:{...a,refreshAfter:5}}}),e=>e.exitCode===12);
});

// Answers a refresh with rotated tokens for the company whose refresh token was sent.
async function renew(req,res,lifetime=900){
  const chunks=[];for await(const c of req)chunks.push(c);const form=new URLSearchParams(Buffer.concat(chunks).toString());
  assert.equal(form.get('grant_type'),'refresh_token');const org=form.get('refresh_token').slice(0,1);
  res.end(JSON.stringify({id_token:org+'-new',refresh_token:org+'-rotated',expires_in:lifetime}));
}
const secondsAgo=seconds=>new Date(Date.now()-seconds*1000).toISOString();

test('an expired ID token is renewed on the call that needs it; saved tokens are never dropped',async t=>{
  const s=await setup(t,async(req,res)=>{
    if(req.url.endsWith('/token'))return renew(req,res);
    assert.equal(req.headers.authorization,'Bearer A-new');res.end('OK');
  });
  // Both ID tokens ran out long ago. Only the company in use is renewed.
  const a=profile('A',s.url),b=profile('B',s.url);a.tokens.obtainedAt=b.tokens.obtainedAt='2000-01-01T00:00:00.000Z';
  const [ka,kb]=await save(s,[a,b]);
  const r=await s.run(['reports','show','50']);assert.equal(r.code,0,r.stderr);assert.equal(r.stdout,'OK');
  assert.equal(s.calls.length,2); // One renewal for the company in use, then the read.
  const state=await s.store.loadCompanies();
  assert.equal(state.companies[ka].tokens.refreshToken,'A-rotated');assert.equal(state.companies[ka].tokens.expiresIn,900);
  assert.deepEqual(state.companies[kb],b); // Not in use: untouched, expired ID token and all.
  assert.equal((await s.run(['reports','show','50'])).code,0);assert.equal(s.calls.length,3); // Still valid: no second renewal.
});

test('an ID token with under a minute left is renewed; one with more is left alone',async t=>{
  const s=await setup(t,async(req,res)=>{if(req.url.endsWith('/token'))return renew(req,res,3600);res.end(req.headers.authorization);});
  const a=profile('A',s.url);a.tokens.expiresIn=900;a.tokens.obtainedAt=secondsAgo(900-120);await save(s,[a]);
  assert.equal((await s.run(['reports','show','50'])).stdout,'Bearer A-id');assert.equal(s.calls.length,1);
  a.tokens.obtainedAt=secondsAgo(900-30);await save(s,[a]);
  assert.equal((await s.run(['reports','show','50'])).stdout,'Bearer A-new');assert.equal(s.calls.length,3);
});

test('a failed renewal of an expired ID token keeps the saved tokens and sends no data request',async t=>{
  const s=await setup(t,(req,res)=>{assert.ok(req.url.endsWith('/token'));res.writeHead(400);res.end('{"error":"invalid_grant","private":"detail"}');});
  const a=profile('A',s.url);a.tokens.obtainedAt='2000-01-01T00:00:00.000Z';const [key]=await save(s,[a]);
  const r=await s.run(['reports','show','50']);
  assert.equal(r.code,9);assert.equal(r.stdout,'');assert.doesNotMatch(r.stderr,/private|detail/);
  const error=JSON.parse(r.stderr.trim().split('\n').at(-1)).error;
  assert.match(error.message,/Oracle did not renew the saved login/);assert.equal(error.hint,'Run ra auth login.');
  const registry=await s.store.loadCompanies();assert.equal(registry.activeCompany,key);
  assert.deepEqual(registry.companies[key],a);
  assert.equal(s.calls.length,1);
  assert.equal((await s.run(['reports','show','50'])).code,9);assert.equal(s.calls.length,2); // The next call tries once more.
});

test('an unreachable renewal is reported as a network failure, not as a request to log in',async t=>{
  const s=await setup(t,req=>{req.socket.destroy();});
  const a=profile('A',s.url);a.tokens.obtainedAt='2000-01-01T00:00:00.000Z';const [key]=await save(s,[a]);
  const r=await s.run(['reports','show','50']);
  assert.equal(r.code,10);assert.equal(r.stdout,'');assert.match(r.stderr,/Could not reach Oracle to renew/);assert.doesNotMatch(r.stderr,/auth login/);
  assert.deepEqual((await s.store.loadCompanies()).companies[key].tokens,a.tokens);assert.equal(s.calls.length,1);
});

test('explicit refresh renews every saved company, including expired ID tokens',async t=>{
  const s=await setup(t,(req,res)=>renew(req,res));
  const a=profile('A',s.url),b=profile('B',s.url);a.tokens.obtainedAt='2000-01-01T00:00:00.000Z';const [ka,kb]=await save(s,[a,b]);
  const r=await s.run(['auth','refresh','--quiet']);assert.equal(r.code,0,r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).data.companies.map(c=>[c.company,c.status]),[[ka,'refreshed'],[kb,'refreshed']]);
  const state=await s.store.loadCompanies();assert.equal(state.companies[ka].tokens.idToken,'A-new');assert.equal(state.companies[kb].tokens.refreshToken,'B-rotated');
});

test('help, status, dry run and invalid input never renew',async t=>{
  const s=await setup(t),a=profile('A',s.url);a.tokens.obtainedAt='2000-01-01T00:00:00.000Z';await save(s,[a]); // A network call would renew.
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
