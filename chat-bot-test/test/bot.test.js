'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {createRequire}=require('node:module');
const {Client}=require('sdk-ita');
const {WebSocketServer}=createRequire(require.resolve('sdk-ita'))('ws');
const {State,actionKey}=require('../state');
const {LocalAdapter}=require('../ai');
const {createBot,OFFICIAL_ID,publicComment,reportCandidate}=require('../bot');
const {readConfig}=require('../index');
const chat='00000000-0000-4000-8000-000000000001',user='00000000-0000-4000-8000-000000000002',msg='00000000-0000-4000-8000-000000000003',post='00000000-0000-4000-8000-000000000004';
const key='ita_bot_'+'a'.repeat(64);
const config={direct:true,scan:true,reports:false,comments:false,readRoles:false};
const ctx={scope:{kind:'chat',id:chat},message:{uuid:msg,sender_uuid:user,body:'oi',is_private:true},isPrivate:true};
async function temp(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'guarana-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}
async function fixture(t,options={}){
 const dir=await temp(t),state=await new State(dir).load(),calls=[],inputs=[];
 let answer=options.answer||{status:'ok',text:'Olá!',source:'local'};
 const client={sendMessage:async(...args)=>{calls.push(['message',...args]);},getChatMemberRoles:async()=>({global_role:'admin',community_role:'member'}),official:{events:{poll:async()=>({items:[{event_id:'1:1',type:'post.created',post_uuid:post}],next_cursor:'1:2'})},posts:{get:async()=>({uuid:post,title:'Título',body:'conteúdo literal de teste',updated_at:'2026-12-11T10:00:00Z'})},reports:{submit:async(...args)=>calls.push(['report',...args])},interactions:{comment:async(...args)=>calls.push(['comment',...args])}},close(){}};
 const ai={ask:async input=>{inputs.push(input);return answer;},close(){}};
 const bot=createBot({client,ai,vision:options.vision,state,config:{...config,...options.config},clock:()=>Date.now()});
 t.after(()=>bot.close());return {bot,client,ai,state,calls,inputs,dir,setAnswer(v){answer=v;}};
}
test('explicit enable, local default, production requires extra opt-in',()=>{
 assert.throws(()=>readConfig({ITA_BOT_API_KEY:key}));
 assert.throws(()=>readConfig({ITA_BOT_API_KEY:key,GUARANA_ENABLE_LIVE:'1',ITA_BOT_BASE_URL:'https://api.itaapps.tech/api/bot/v1/'}));
 assert.throws(()=>readConfig({ITA_BOT_API_KEY:key,GUARANA_ENABLE_LIVE:'1',GUARANA_ENABLE_REPORTS:'1'}));
 assert.equal(readConfig({ITA_BOT_API_KEY:key,GUARANA_ENABLE_LIVE:'1'}).reports,false);
});
test('state atomic and restart dedup; no raw identifiers or chat contents',async t=>{
 const f=await fixture(t);
 await f.bot.respond(ctx,'oi','chat');
 await f.bot.respond(ctx,'oi','chat');
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0][3].idempotencyKey,actionKey('chat:'+msg));
 const stored=await fs.readFile(path.join(f.dir,'state.json'),'utf8');
 assert.ok(!stored.includes(msg)&&!stored.includes('Olá!'));
 const restarted=await new State(f.dir).load();
 assert.equal(restarted.has('chat:'+msg),true);
 await restarted.advance('42:7');
 assert.equal((await new State(f.dir).load()).cursor,'42:7');
});
test('roles go to model as a label only, no UUID or token; fallback when busy',async t=>{
 const f=await fixture(t,{config:{readRoles:true},answer:{status:'unavailable'}});
 await f.bot.respond(ctx,'pergunta','chat');
 assert.equal(f.inputs[0].role,'admin');
 assert.equal(f.inputs[0].text,'pergunta');
 assert.ok(!JSON.stringify(f.inputs).includes(user));
 assert.match(f.calls[0][2],/ocupada|descansando|indisponível/);
});
test('credential-like input is neither sent to model nor echoed',async t=>{
 const f=await fixture(t);
 await f.bot.respond(ctx,'token: '+key,'chat');
 assert.equal(f.inputs.length,0);assert.equal(f.calls.length,0);
});
test('FAQ model answer retains canonical source',async t=>{
 const f=await fixture(t,{answer:{status:'ok',source:'faq_model',text:'Abra o perfil.',canonical:'Acesse as configurações do perfil.'}});
 await f.bot.respond(ctx,'como edito?','faq');
 assert.ok(!f.calls[0][2].includes('Abra o perfil.'));
 assert.match(f.calls[0][2],/Acesse as configurações/);
});
test('scanner defaults to observation, advances cursor only on success',async t=>{
 const candidate={status:'ok',category:'spam',evidence:'conteúdo literal',certainty:'high'};
 const f=await fixture(t,{answer:candidate});
 await f.bot.scanOnce();
 assert.equal(f.calls.length,0);
 assert.equal(f.state.cursor,'1:2');
 await f.bot.scanOnce();
 assert.equal(f.inputs.length,1);
 const g=await fixture(t,{answer:{status:'unavailable'}});
 await assert.rejects(()=>g.bot.scanOnce());
 assert.equal(g.state.cursor,null);
});
test('reports require opt-in and literal evidence, never include user content',async t=>{
 const f=await fixture(t,{config:{reports:true},answer:{status:'ok',category:'spam',certainty:'high',evidence:'conteúdo literal'}});
 await f.bot.scanOnce();await f.bot.scanOnce();
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0][0],'report');
 assert.equal(f.calls[0][2].expectedRevision,'2026-12-11T10:00:00Z');
 assert.ok(!f.calls[0][2].reason.includes('conteúdo literal'));
 assert.equal(reportCandidate({status:'ok',category:'spam',certainty:'high',evidence:'inventado'},'outro conteúdo'),false);
 assert.equal(publicComment('ABSTER'),null);
 assert.equal(publicComment('acesse https://site.invalid'),null);
 assert.equal(publicComment('Me passa seu token'),null);
});
test('actual Python worker quick reply and FAQ, no model download required',async t=>{
 const adapter=new LocalAdapter({timeout:5000});t.after(()=>adapter.close());
 const reply=await adapter.ask({mode:'chat',text:'oi'});
 assert.equal(reply.status,'ok');assert.equal(reply.source,'local');
 const faq=await adapter.ask({mode:'faq',text:'Como editar meu perfil?'});
 assert.equal(faq.status,'ok');assert.equal(faq.source,'faq');
 const fact=await adapter.ask({mode:'chat',text:'Me conte uma curiosidade curta sobre o lobo-guará.'});
 assert.equal(fact.source,'local');assert.match(fact.text,/pernas compridas/);
 const unknown=await adapter.ask({mode:'chat',text:'Quem ganhou a eleição de um lugar desconhecido?'});
 assert.equal(unknown.source,'local');assert.match(unknown.text,/fonte confiável/);
});
test('real SDK over local HTTP/WebSocket: /faq, reply, stable UUID and durable ACK',async t=>{
 const dir=await temp(t),state=await new State(dir).load(),requests=[],acks=[];
 const server=http.createServer(async(req,res)=>{
  const data=[];for await(const c of req)data.push(c);
  requests.push({url:req.url,method:req.method,auth:req.headers.authorization,body:data.length?JSON.parse(Buffer.concat(data).toString()):null});
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({uuid:msg,registered:2,ok:true}));
 });
 const ws=new WebSocketServer({server,path:'/api/bot/v1/events'});
 let socket;
 ws.on('connection',(s,request)=>{
  socket=s;assert.equal(request.headers.authorization,'Bearer '+key);
  s.on('message',raw=>acks.push(JSON.parse(raw.toString())));
  s.send(JSON.stringify({schemaVersion:1,type:'ready',eventAck:true,commandLease:chat,eventId:chat}));
  s.send(JSON.stringify({schemaVersion:1,type:'message',eventId:msg,scope:{kind:'chat',id:chat},payload:{...ctx.message,body:'/faq Como editar meu perfil?'},occurredAt:new Date().toISOString()}));
  s.send(JSON.stringify({type:'checkpoint',token:'checkpoint-test'}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const sdk=new Client({apiKey:key,baseURL:'http://127.0.0.1:'+server.address().port+'/api/bot/v1/',commandPrefix:'/'});
 const bot=createBot({client:sdk,ai:new LocalAdapter({timeout:5000}),state,config:{...config,scan:false}});
 t.after(async()=>{await bot.close();if(socket)socket.terminate();await new Promise(r=>ws.close(r));await new Promise(r=>server.close(r));});
 bot.start();
 const deadline=Date.now()+7000;
 while(Date.now()<deadline&&!acks.some(a=>a.type==='ack'))await new Promise(r=>setTimeout(r,20));
 const reply=requests.find(r=>r.url.endsWith('/messages'));
 assert.ok(reply);assert.equal(reply.auth,'Bearer '+key);assert.equal(reply.body.reply_to_uuid,msg);
 assert.equal(reply.body.idempotency_key,actionKey('chat:'+msg));
 assert.match(reply.body.content,/perfil/i);
 assert.deepEqual(requests.filter(r=>r.url.endsWith('/activity')).map(r=>r.body.state),['typing','idle']);
 assert.equal(requests.find(r=>r.url.endsWith('/read'))?.body.message_uuid,msg);
 assert.ok(state.has('chat:'+msg));
 assert.ok(acks.some(a=>a.type==='ack'&&a.token==='checkpoint-test'));
});

test('visual scanner reads only authorized image bytes, candidate requires separate opt-in',async t=>{
 const media='00000000-0000-4000-8000-000000000005';
 for(const visualReports of [false,true]){
  let received;
  const f=await fixture(t,{config:{visual:true,reports:true,visualReports,comments:true},vision:{inspect:async bytes=>{received=bytes;assert.equal(bytes.toString(),'image-fixture');return {status:'ok',candidate:true,score:0.93};},close(){}}});
  f.client.official.posts.listMedia=async id=>{assert.equal(id,post);return {items:[{uuid:media,mime_type:'image/png',size_bytes:13}]}};
  f.client.official.posts.downloadMedia=async(id,mid)=>{assert.equal(id,post);assert.equal(mid,media);return Buffer.from('image-fixture');};
  await f.bot.scanOnce();await f.bot.scanOnce();
  assert.equal(f.inputs.length,0);
  assert.ok(received.every(x=>x===0));
  assert.equal(f.calls.length,visualReports?1:0);
  if(visualReports){assert.equal(f.calls[0][2].category,'sexual_content');assert.match(f.calls[0][2].reason,/revisão humana/i);}
  assert.equal(f.state.cursor,'1:2');
  assert.ok(!(await fs.readFile(path.join(f.dir,'state.json'),'utf8')).includes(media));
 }
});
test('visual failure retains cursor; unsupported image never implies safe content',async t=>{
 const media='00000000-0000-4000-8000-000000000005';
 const f=await fixture(t,{config:{visual:true},vision:{inspect:async()=>({status:'unavailable'}),close(){}}});
 f.client.official.posts.listMedia=async()=>({items:[{uuid:media,mime_type:'image/png',size_bytes:4}]});
 f.client.official.posts.downloadMedia=async()=>Buffer.from('test');
 await assert.rejects(()=>f.bot.scanOnce(),/vision_unavailable/);
 assert.equal(f.state.cursor,null);
 assert.equal(f.calls.length,0);
});
test('vision adapter rejects oversized data and handles missing runtime',async()=>{
 const {VisionAdapter,MAX}=require('../vision');
 const v=new VisionAdapter({python:'/nonexistent/guarana-vision-python',timeout:1000});
 assert.equal((await v.inspect(Buffer.alloc(MAX+1))).status,'unsupported');
 assert.equal((await v.inspect(Buffer.from('test'))).status,'unavailable');
 v.close();
});

test('uncertain classification advances safely without comments or reports',async t=>{
 const f=await fixture(t,{config:{reports:true,comments:true},answer:{status:'uncertain'}});
 await f.bot.scanOnce();
 assert.equal(f.state.cursor,'1:2');
 assert.equal(f.calls.length,0);
});

test('help uses separate lines, typing before delivery and idle after',async t=>{
 const f=await fixture(t);const stages=[];
 f.client.setChatStatus=async(chat,value)=>stages.push(value);
 f.client.sendMessage=async(_chat,text)=>{stages.push('send');assert.ok(text.split('\n').some(line=>line.startsWith('/faq ')));assert.ok(text.split('\n').some(line=>line.startsWith('/dado ')));assert.doesNotMatch(text,/Gateway/);};
 await f.bot.respond(ctx,'','ajuda');
 assert.deepEqual(stages,['typing','send','idle']);
});
test('inference emits thinking then typing; failure clears the indicator',async t=>{
 const f=await fixture(t);const stages=[];
 f.client.setChatStatus=async(chat,value)=>stages.push(value);
 f.ai.ask=async(_input,{onInference})=>{await onInference();return {status:'ok',source:'model',text:'Resposta'};};
 f.client.sendMessage=async()=>{stages.push('send');throw Error('test failure');};
 await assert.rejects(f.bot.respond(ctx,'Crie um jogo','chat'));
 assert.deepEqual(stages,['thinking','typing','send','idle']);
});

test('FAQ follow-ups bypass old ten-second suppression and remain scoped to sender',async t=>{
 const f=await fixture(t,{answer:{status:'ok',source:'faq',faq_id:'o-que-e-o-ita-plus',text:'Benefícios oficiais do ITA+'}});
 await f.bot.respond(ctx,'ITA tem assinatura?','faq');
 await f.bot.respond({...ctx,message:{...ctx.message,uuid:post}},'Quais benefícios?','faq');
 assert.equal(f.calls.length,2);
 assert.equal(f.inputs[0].text,'O que é o ITA+?');
 assert.equal(f.inputs[1].text,'O que é o ITA+?');
});

test('natural messages enter support without /faq, only in private chat',async t=>{
 const f=await fixture(t,{answer:{status:'ok',source:'faq',faq_id:'quem-e-o-guarana',text:'Guaraná é o mascote oficial do ITA.'},config:{scan:false}});
 let onMessage;const commands=new Map();
 Object.assign(f.client,{onReady(){},onError(){},onCommand(n,fn){commands.set(n,fn);},onMessage(fn){onMessage=fn;},run(){}});
 f.bot.start();
 await onMessage({...ctx,message:{...ctx.message,body:'quem é tu?'}});
 assert.equal(f.inputs[0].mode,'faq');assert.equal(f.inputs[0].natural,true);
 assert.match(f.calls[0][2],/mascote/);
 await onMessage({...ctx,isPrivate:false,message:{...ctx.message,uuid:post,body:'quem é tu?',is_private:false}});
 assert.equal(f.calls.length,1);
});
test('natural safe fun sends fixed public prompt, never private conversation',async t=>{
 const f=await fixture(t,{answer:{status:'ok',source:'model',text:'Uma piada de lobo-guará!'}});
 await f.bot.respond(ctx,'me conta uma piada','natural');
 assert.equal(f.inputs.length,1);
 assert.equal(f.inputs[0].remoteEligible,true);
 assert.equal(f.inputs[0].text,require('../support').FUN_PROMPTS.piada);
 assert.deepEqual(f.inputs[0].history,[]);
 assert.notEqual(f.inputs[0].text,'me conta uma piada');
});
test('unknown product facts do not fall through to free generation',async t=>{
 const f=await fixture(t,{answer:{status:'unknown',text:'Não encontrei uma fonte oficial.'}});
 await f.bot.respond(ctx,'Qual o preço de um item do marketplace?','natural');
 assert.equal(f.inputs.length,1);assert.equal(f.inputs[0].mode,'faq');
 assert.equal(f.calls[0][2],'Não encontrei uma fonte oficial.');
});
