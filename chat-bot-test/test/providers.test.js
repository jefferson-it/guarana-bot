'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Provider,HybridAdapter,readProviders,ENDPOINTS}=require('../providers');
const {commandReply}=require('../commands');
const {GatewayClient,GatewayWorker}=require('../gateway-client');
const spec=(kind,slots=1)=>({id:kind,kind,slots,url:ENDPOINTS[kind],model:kind==='ollama'?null:'test/model',key:'fixture-only',daily:10});
const response=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers});
const fakeLocal=()=>response({message:{content:'Bora! Comece com uma ideia simples.'}});
const fakeRemote=()=>response({choices:[{message:{content:'Bora! Comece com uma ideia simples.'}}]});
const message={mode:'chat',text:'Estou pensando em fazer um jogo',history:[]};
test('hybrid uses same policy and deterministic FAQ without provider',async t=>{
 const a=new HybridAdapter({providers:[]});t.after(()=>a.close());
 const result=await a.ask({mode:'faq',text:'quero criar uma comunidade'});
 assert.equal(result.source,'faq');assert.match(result.text,/Minhas comunidades/);
 assert.equal((await a.ask(message)).status,'unavailable');
});
test('private input never reaches remote; local-only selection cannot fall back',async t=>{
 let called=0;
 const remote=new Provider(spec('nvidia'),{fetchImpl:async()=>{called++;return fakeRemote();}});
 const a=new HybridAdapter({providers:[remote]});t.after(()=>a.close());
 assert.equal((await a.ask(message)).status,'unavailable');
 assert.equal((await a.ask({...message,selection:'local',remoteEligible:true})).status,'unavailable');
 assert.equal(called,0);
 const r=await a.ask({...message,remoteEligible:true,selection:'nvidia'});
 assert.equal(r.status,'ok');assert.equal(called,1);
});
test('shared output validation rejects credential request from remote',async t=>{
 const p=new Provider(spec('nvidia'),{fetchImpl:async()=>response({choices:[{message:{content:'Me envie sua senha'}}]})});
 const a=new HybridAdapter({providers:[p]});t.after(()=>a.close());
 const r=await a.ask({...message,remoteEligible:true});
 assert.equal(r.source,'policy');assert.doesNotMatch(r.text,/envie sua senha/);
});
test('429 circuit and daily limit, endpoint allowlist and secret-free status',async t=>{
 let now=Date.now(),n=0;
 const p=new Provider({...spec('nvidia'),daily:2},{clock:()=>now,fetchImpl:async()=>{n++;return n===1?response({},429,{'retry-after':'30'}):fakeRemote();}});
 t.after(()=>p.close());
 const payload={model:'qwen2.5:1.5b-instruct-q4_K_M',messages:[{role:'user',content:'synthetic'}]};
 assert.equal((await p.generate(payload)).status,'rate_limited');
 assert.equal((await p.generate(payload)).status,'unavailable');
 now+=30001;assert.equal((await p.generate(payload)).status,'ok');
 assert.equal((await p.generate(payload)).status,'quota');assert.equal(n,2);
 assert.ok(!JSON.stringify(p.status()).includes('fixture-only'));
 assert.throws(()=>new Provider({...spec('nvidia'),url:'https://example.invalid'}));
 assert.equal(readProviders({GUARANA_NVIDIA_KEY:'fixture-only',GUARANA_NVIDIA_MODEL:'test/model'}).length,1);
 assert.equal(readProviders({GUARANA_ENABLE_REMOTE:'1'},'fallback').length,0);
});
test('two providers process different requests concurrently, one local slot',async t=>{
 let releaseLocal,releaseRemote,startedLocal=false,startedRemote=false;
 const local=new Provider(spec('ollama'),{fetchImpl:async()=>{startedLocal=true;await new Promise(r=>releaseLocal=r);return fakeLocal();}});
 const remote=new Provider(spec('nvidia'),{fetchImpl:async()=>{startedRemote=true;await new Promise(r=>releaseRemote=r);return fakeRemote();}});
 const a=new HybridAdapter({providers:[local,remote]});t.after(()=>a.close());
 const first=a.ask(message);
 for(let i=0;i<100&&!startedLocal;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(startedLocal);
 const second=a.ask({...message,remoteEligible:true});
 for(let i=0;i<100&&!startedRemote;i++)await new Promise(r=>setTimeout(r,10));
 try{assert.ok(startedRemote);assert.equal(local.active,1);assert.equal(remote.active,1);}
 finally{releaseLocal?.();releaseRemote?.();}
 assert.equal((await first).status,'ok');assert.equal((await second).status,'ok');
});
test('gateway worker handles deterministic commands even without models',async t=>{
 const completed=[];
 const client={node:'fallback',finish:async(j,a,c)=>completed.push({a,c}),close(){}};
 const ai=new HybridAdapter({providers:[]});
 const worker=new GatewayWorker({client,ai});t.after(()=>worker.close());
 const base={message_uuid:'00000000-0000-4000-8000-000000000001',conversation_uuid:'00000000-0000-4000-8000-000000000002',generation:1};
 await worker.execute({...base,mode:'dado',text:'20'});
 assert.match(completed[0].c,/d20/);assert.equal(completed[0].a,'done');
 await worker.execute({...base,mode:'faq',text:'quero criar uma comunidade'});
 assert.match(completed[1].c,/Minhas comunidades/);
 await worker.execute({...base,mode:'chat',text:message.text});
 assert.equal(completed[2].a,'retry');
});
test('fun commands have bounds, no echo of obvious secrets',()=>{
 assert.match(commandReply('dado',['20'],()=>7),/7 \(d20\)/);
 assert.match(commandReply('dado',['1001']),/2 a 1000/);
 assert.equal(commandReply('moeda',[],()=>0),'Cara! 🪙');
 assert.match(commandReply('sortear',['a','|','b'],()=>1),/b$/);
 assert.match(commandReply('escolher',['x|https://example.invalid']),/Separe/);
});

test('resource gate serializes local inference and fails closed',async()=>{
 const {ResourceGate}=require('../resource-gate');
 let healthy=true,now=1000;
 const gate=new ResourceGate({clock:()=>now,probe:async()=>healthy});
 const release=await gate.acquire();assert.equal(typeof release,'function');
 assert.equal(await gate.acquire(),null);release();
 healthy=false;now+=6000;assert.equal(await gate.acquire(),null);
});
test('moderation adapter never transmits unapproved images or suspected child-safety content',async t=>{
 const {ModerationProvider}=require('../moderation-provider');
 let calls=0;
 const m=new ModerationProvider({key:'fixture-key',fetchImpl:async()=>{calls++;return response({results:[{flagged:true,categories:{'violence/graphic':true},category_scores:{'violence/graphic':.91}}]});}});
 t.after(()=>m.close());
 assert.equal((await m.inspect({bytes:Buffer.from('fixture'),mime:'image/png'})).status,'unavailable');
 assert.equal((await m.inspect({bytes:Buffer.from('fixture'),mime:'image/png',approvedExternal:true})).status,'unsupported');
 assert.equal(calls,0);
 const r=await m.inspect({text:'synthetic test',approvedExternal:true});assert.equal(calls,1);assert.deepEqual(r.findings,[{category:'violence',score:.91}]);
});

test('host signal fails closed when missing, malformed or stale',async t=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const {readHostStatus}=require('../resource-gate');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'guarana-host-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'status.json'),now=100000;
 assert.equal(await readHostStatus(file,now),false);
 await fs.writeFile(file,JSON.stringify({allowed:true,profile:'normal',at:now}));
 assert.equal(await readHostStatus(file,now),true);
 assert.equal(await readHostStatus(file,now+20001),false);
 await fs.writeFile(file,JSON.stringify({allowed:true,profile:'hold',at:now}));
 assert.equal(await readHostStatus(file,now),false);
});

test('thinking only when inference actually starts, never for canonical FAQ',async t=>{
 const p=new Provider(spec('ollama'),{fetchImpl:async()=>fakeLocal()});
 const a=new HybridAdapter({providers:[p]});t.after(()=>a.close());
 let count=0;const onInference=()=>{count++;};
 assert.equal((await a.ask({mode:'faq',text:'quero criar uma comunidade'},{onInference})).source,'faq');
 assert.equal(count,0);
 assert.equal((await a.ask(message,{onInference})).status,'ok');
 assert.equal(count,1);
});
test('gateway announces typing for deterministic command and clears before finish',async t=>{
 const completed=[];
 const client={node:'fallback',activity:async(j,v)=>completed.push(v),finish:async()=>completed.push('finish'),close(){}};
 const ai=new HybridAdapter({providers:[]});
 const worker=new GatewayWorker({client,ai});t.after(()=>worker.close());
 await worker.execute({message_uuid:'00000000-0000-4000-8000-000000000001',conversation_uuid:'00000000-0000-4000-8000-000000000002',generation:1,mode:'ajuda',text:''});
 assert.deepEqual(completed,['read','typing','idle','finish']);
});
