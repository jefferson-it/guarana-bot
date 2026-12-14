'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createPresenceWorker}=require('../presence');
const post='00000000-0000-4000-8000-000000000001',revision='2026-12-14T20:00:00Z';
const baseURL='http://localhost:3000/api/bot/v1/',key='ita_bot_'+'a'.repeat(64);
test('presence executes only references and revisions; no generated text or private history',async()=>{
 const calls=[],events=[];
 const worker=createPresenceWorker({baseURL,key,log:e=>events.push(e),fetchImpl:async(url,opts)=>{
  calls.push([url.pathname,opts.method,opts.body]);
  assert.equal(opts.redirect,'error');
  if(url.pathname.endsWith('/chats'))return Response.json({items:[]});
  if(opts.method==='GET')return Response.json({items:[
   {post_uuid:post,revision,kind:'comment',body:'private text'},
   {post_uuid:post,revision,kind:'ban'},
   {post_uuid:'bad-id',revision,kind:'review'}
  ]});
  return Response.json({status:'created'});
 }});
 await worker.poll();
 assert.deepEqual(calls,[
  ['/api/bot/v1/official/presence/candidates','GET',undefined],
  ['/api/bot/v1/official/presence/posts/'+post+'/comment','POST',JSON.stringify({revision})],
  ['/api/bot/v1/official/presence/chats','GET',undefined]
 ]);
 assert.deepEqual(events,['presence_comment_created']);
});
test('presence does not retry server rejections and stops on permission or quota failure',async()=>{
 const calls=[];
 const worker=createPresenceWorker({baseURL,key,fetchImpl:async(url,opts)=>{
  calls.push(opts.method);
  if(opts.method==='GET')return Response.json({items:Array.from({length:3},()=>({post_uuid:post,revision,kind:'review'}))});
  return new Response('{}',{status:calls.length===2?409:429});
 }});
 await worker.poll();assert.deepEqual(calls,['GET','POST','POST']);
 worker.close();await worker.poll();assert.equal(calls.length,3);
});

test('idle and public mentions send references only and never inspect private conversations',async()=>{
 const calls=[];
 const worker=createPresenceWorker({baseURL,key,fetchImpl:async(url,opts)=>{
  calls.push([url.pathname,opts.body]);
  if(url.pathname.endsWith('/candidates'))return Response.json({items:[]});
  if(url.pathname.endsWith('/chats'))return Response.json({items:[{chat_uuid:post,kind:'idle',revision}]});
  return Response.json({status:'created'});
 }});
 await worker.poll();
 const ctx={isPrivate:false,scope:{kind:'chat',id:post},message:{uuid:post,is_private:false,body:'@Guaraná oi'}};
 await worker.mention({...ctx,isPrivate:true});await worker.mention({...ctx,message:{...ctx.message,is_private:true}});
 await worker.mention(ctx);
 assert.deepEqual(calls,[
  ['/api/bot/v1/official/presence/candidates',undefined],
  ['/api/bot/v1/official/presence/chats',undefined],
  ['/api/bot/v1/official/presence/chats/'+post+'/idle',JSON.stringify({revision})],
  ['/api/bot/v1/official/presence/chats/'+post+'/mention',JSON.stringify({message_uuid:post})]
 ]);
});
