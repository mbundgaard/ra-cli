import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { setup, tokens } from './helpers.mjs';
import { DAY, HOUR } from '../dist/state.js';
import { refreshCompanies } from '../dist/companies.js';
import { ResponseCollector, INLINE_MAX_BYTES } from '../dist/responses.js';
import { executeRead, apiRequest } from '../dist/execute.js';

test('save failure after refresh retains full registry recovery; no second auth attempt',async t=>{
  const s=await setup(t,(_,res)=>res.end(JSON.stringify({id_token:'rotated-id',refresh_token:'rotated-refresh',expires_in:3600})));
  await s.store.mutate(async p=>{p.tokens=tokens();});
  await s.store.mutateCompanies(async r=>{r.companies[r.activeCompany].refreshAfter=new Date(Date.now()-HOUR).toISOString();});
  t.mock.method(fs,'rename',async()=>{throw Error('synthetic disk failure');});syncBuiltinESMExports();
  try{await assert.rejects(refreshCompanies(s.store,true,30,true),e=>e.exitCode===12);}
  finally{t.mock.restoreAll();syncBuiltinESMExports();}
  assert.equal(s.calls.length,1);
  const file=(await fs.readdir(s.directory)).find(n=>n.endsWith('.tmp'));assert.ok(file);
  const r=JSON.parse(await fs.readFile(path.join(s.directory,file),'utf8'));
  assert.equal(r.companies[r.activeCompany].tokens.refreshToken,'rotated-refresh');
  assert.equal((await s.store.load()).tokens.refreshToken,'synthetic-refresh');
});

for(const extra of [0,1])test(`raw response boundary: ${INLINE_MAX_BYTES+extra} bytes`,async t=>{
  const s=await setup(t),collector=new ResponseCollector(s.directory);
  const input=Buffer.alloc(INLINE_MAX_BYTES+extra,65);
  await new Promise((resolve,reject)=>collector.end(input,error=>error?reject(error):resolve()));
  const result=await collector.complete();
  assert.equal(result.kind,extra?'file':'inline');
  assert.deepEqual(extra?await fs.readFile(result.path):result.body,input);
});

test('501 lines spill privately even below byte threshold',async t=>{
  const s=await setup(t),collector=new ResponseCollector(s.directory),input=Buffer.from('x\n'.repeat(501));
  await new Promise((resolve,reject)=>collector.end(input,error=>error?reject(error):resolve()));
  const result=await collector.complete();assert.equal(result.kind,'file');assert.deepEqual(await fs.readFile(result.path),input);
});

test('same auth executor can read iQuery metadata and execute two explicit synthetic subjects',async t=>{
  const bodies=[];
  const s=await setup(t,async(req,res)=>{
    assert.equal(req.headers.authorization,'Bearer synthetic-id');assert.equal(req.headers.cookie,undefined);
    if(req.method==='POST'){const chunks=[];for await(const c of req)chunks.push(c);bodies.push(JSON.parse(Buffer.concat(chunks).toString()));res.end('[[1]]');}
    else res.end('{"subjects":[]}');
  });
  await s.store.mutate(async p=>{p.tokens=tokens();});
  let output='';t.mock.method(process.stdout,'write',(chunk,callback)=>{output+=chunk.toString();if(typeof callback==='function')callback();return true;});
  const opts={quiet:true};
  assert.equal(await executeRead(s.store,'metadata',p=>apiRequest(p,'/query-service/v1/metadata'),opts),0);
  for(const subjectName of ['Synthetic totals','Synthetic checks']){
    const body=JSON.stringify({subjectName,columns:[{name:'value',index:0}],filters:[]});
    assert.equal(await executeRead(s.store,'query',p=>apiRequest(p,'/query-service/v1/reports/execute',body),opts),0);
  }
  assert.equal(bodies.length,2);assert.equal(bodies[1].subjectName,'Synthetic checks');assert.equal(s.calls.length,3);
});
