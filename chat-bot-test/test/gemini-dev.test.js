'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createDevGeminiPool,POST_FIXTURE}=require('../gemini-dev');
test('FAQ belongs exclusively to NVIDIA and does not call Gemini',async()=>{
 const data={terms:['comunidade'],candidates:[{question:'Como criar uma comunidade?',answer:'canonical'}]};
 const p=createDevGeminiPool({select:async input=>{assert.equal(input,data);return 'canonical';}},{key:'fake',generateImpl:async()=>assert.fail('no Gemini for FAQ')});
 assert.equal(await p.select(data),'canonical');
});
test('social replies use fixed prompts, not raw chat',async()=>{
 let calls=0;
 const p=createDevGeminiPool({},{key:'fake',generateImpl:async req=>{calls++;assert.match(req.contents[0].parts[0].text,/cumprimento casual/);assert.doesNotMatch(JSON.stringify(req.contents),/Oi Guaraná/);return 'Olá!';}});
 assert.equal(await p.social('greeting'),'Olá!');
 assert.equal(await p.social('Meu nome é privado'),null);
 assert.equal(calls,1);
});
test('dev post fixture uses Gemini, other posts keep the existing route',async()=>{
 let calls=0;
 const base={comment:async(job,provider)=>provider?provider({messages:[{content:'fixture'}]}):'existing'};
 const p=createDevGeminiPool(base,{key:'fake',generateImpl:async req=>{calls++;assert.match(JSON.stringify(req.contents),/fixture/);return 'Comentário';}});
 assert.equal(await p.comment({post:POST_FIXTURE}),'Comentário');
 assert.equal(await p.comment({post:{...POST_FIXTURE,body:'private text'}}),'existing');
 assert.equal(calls,1);
});
test('dev entertainment uses fixed synthetic prompt and stops on quota',async()=>{
 let n=0;
 const p=createDevGeminiPool({},{key:'fake',generateImpl:async req=>{n++;assert.match(req.contents[0].parts[0].text,/piada/);throw Error('Gemini HTTP 429');}});
 assert.equal(await p.fun('piada'),null);
 assert.equal(await p.fun('piada'),null);
 assert.equal(await p.fun('private text'),null);
 assert.equal(n,1);
});

test('chat sequence Eae / Tudo e tu is social, with offline fallback when Gemini fails',async()=>{
 const {createFAQ,lookup}=require('../faq-only');
 const replies=[],requests=[];
 const base={select:async()=>assert.fail('casual exchange must not enter NVIDIA FAQ')};
 const pool=createDevGeminiPool(base,{key:'fake',generateImpl:async req=>{
  const text=req.contents[0].parts[0].text;
  requests.push(text);
  if(requests.length===1){assert.match(text,/cumprimento casual/);return 'E aí! Tudo bem?';}
  assert.match(text,/perguntou como você está/);
  throw Error('Gemini HTTP 429');
 }});
 const bot=createFAQ({client:{sendMessage:async(_c,text)=>replies.push(text)},state:{has:()=>false,mark:async()=>{}},pool,query:lookup});
 const ctx=body=>({isPrivate:true,scope:{kind:'chat',id:'00000000-0000-4000-8000-000000000003'},message:{uuid:'00000000-0000-4000-8000-000000000001',sender_uuid:'00000000-0000-4000-8000-000000000002',is_private:true,body}});
 await bot.handle(ctx('Eae'));
 await bot.handle(ctx('Tudo e tu?'));
 assert.equal(requests.length,2);
 assert.equal(replies[0],'E aí! Tudo bem?');
 assert.match(replies[1],/Tudo tranquilo|Tô de boa/);
 assert.doesNotMatch(replies[1],/FAQ|Não encontrei/);
 for(const question of ['Tudo e vc?', 'Tudo bem e você?', 'E tu?', 'To bem e vc?','De boa e tu?']){
  const result=await lookup(question);
  assert.equal(result.social,true,question);
  assert.equal(result.candidates,undefined,question);
 }
 const faq=await lookup('Como criar uma comunidade?');
 assert.equal(faq.faq_id,'como-criar-uma-comunidade');
 assert.equal(await pool.social('Como criar uma comunidade?'),null);
});

test('composed greetings use the shared classifier, not FAQ or raw text',async()=>{
 const {createFAQ,lookup}=require('../faq-only');
 const variants=['Eae, guaraná, como vai?', 'Oi Guaraná, tudo bem?', 'Bom dia meu parça, como cê tá?', 'Fala mano, beleza?', 'Como você está?', 'Opa, tudo certo por aí?'];
 for(const question of variants){
  const result=await lookup(question);
  assert.equal(result.social_intent,'checkin',question);
  assert.equal(result.faq_id,undefined,question);
  assert.equal(result.candidates,undefined,question);
 }
 const sent=[];
 const pool=createDevGeminiPool({select:async()=>assert.fail('no FAQ selection')},{key:'fake',generateImpl:async req=>{
  assert.match(req.contents[0].parts[0].text,/perguntou como você está/);
  assert.doesNotMatch(JSON.stringify(req.contents),/Eae, guaraná/);
  return 'Tudo certo por aqui! E contigo?';
 }});
 const bot=createFAQ({client:{sendMessage:async(_c,text)=>sent.push(text)},state:{has:()=>false,mark:async()=>{}},pool,query:lookup});
 const ctx=body=>({isPrivate:true,scope:{kind:'chat',id:'00000000-0000-4000-8000-000000000003'},message:{uuid:'00000000-0000-4000-8000-000000000001',sender_uuid:'00000000-0000-4000-8000-000000000002',is_private:true,body}});
 await bot.handle(ctx(variants[0]));
 assert.equal(sent[0],'Tudo certo por aqui! E contigo?');
 assert.equal((await lookup('Oi Guaraná, como criar uma comunidade?')).faq_id,'como-criar-uma-comunidade');
});

test('Guaraná introduces himself in first person, including FAQ aliases and provider fallback',async()=>{
 const {lookup,createFAQ}=require('../faq-only');
 for(const q of ['Quem é tu?', 'Quem é você?', 'Quem é o Guaraná?', 'Qual seu nome?', 'Você é um bot?', 'Se apresenta']){
  const result=await lookup(q);
  assert.equal(result.social_intent,'identity',q);
  assert.equal(result.faq_id,'quem-e-o-guarana',q);
  assert.match(result.text,/^Sou o Guaraná/);
  assert.doesNotMatch(result.text,/Guaraná é|Ele aparece/);
 }
 assert.match((await lookup('Who are you?')).text,/^I'm Guaraná/);
 assert.match((await lookup('Quién eres?')).text,/^¡Soy Guaraná/);
 const messages=[];
 const pool=createDevGeminiPool({select:async()=>assert.fail('identity must not enter NVIDIA')},{key:'fake',generateImpl:async req=>{
  assert.match(req.contents[0].parts[0].text,/PRIMEIRA PESSOA/);
  return 'Guaraná é o mascote e bot do ITA. Ele ajuda os usuários.';
 }});
 const bot=createFAQ({client:{sendMessage:async(_c,text)=>messages.push(text)},state:{has:()=>false,mark:async()=>{}},pool,query:lookup});
 await bot.handle({isPrivate:true,scope:{kind:'chat',id:'00000000-0000-4000-8000-000000000003'},message:{uuid:'00000000-0000-4000-8000-000000000001',sender_uuid:'00000000-0000-4000-8000-000000000002',is_private:true,body:'Quem é tu?'}});
 assert.match(messages[0],/^Sou o Guaraná/);
 const valid=createDevGeminiPool({},{key:'fake',generateImpl:async()=> 'Eu sou o Guaraná, mascote e bot oficial do ITA!'});
 assert.match(await valid.social('identity'),/^Eu sou/);
});
