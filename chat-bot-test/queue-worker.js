'use strict';
const {classifyBody,TTL,UUID}=require('./social-queue');
const {safeText,sensitiveInput}=require('./bot');
const {digest}=require('./state');
const apology='Foi mal a demora, meu parça! Tava descansando, mas voltei à ativa. 🐺';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function createQueueWorker({queue,client,ai,state,clock=()=>Date.now(),signal,log=()=>{},available=async()=>true}){
 let busy=false,recovering=false,lastRecovery=0;
 async function history(chat,needed=null,cutoff=null){
  const found=new Map();let offset=0;
  for(let page=0;page<20;page++){
   const result=await client.listMessages(chat,{limit:20,offset,signal});
   if(!Array.isArray(result?.items))throw Error('invalid_history');
   for(const m of result.items){
    if(UUID.test(m?.uuid||'')&&UUID.test(m?.sender_uuid||'')&&typeof m.body==='string'&&Number.isFinite(Date.parse(m.sent_at)))found.set(m.uuid,m);
   }
   if(needed&&needed.every(id=>found.has(id)))return {found,complete:true};
   if(result.next_offset==null)return {found,complete:true};
   if(cutoff!==null&&result.items.some(m=>Date.parse(m.sent_at)<cutoff))return {found,complete:true};
   if(!Number.isSafeInteger(result.next_offset)||result.next_offset<=offset)throw Error('invalid_history_cursor');
   offset=result.next_offset;
  }
  return {found,complete:false};
 }
 async function recover(){
  if(recovering||signal?.aborted)return;
  recovering=true;
  try{
   const now=clock();
   if(queue.since===null){await queue.setSince(now);return;}
   const cutoff=Math.max(queue.since-60000,now-TTL);
   const chats=await client.getDirectChats({signal});
   if(!Array.isArray(chats))throw Error('invalid_direct_chats');
   let complete=chats.length<200;
   for(const c of chats){
    if(signal?.aborted)return;
    if(!UUID.test(c?.uuid||'')||!Number.isFinite(Date.parse(c.last_message_at))||Date.parse(c.last_message_at)<cutoff)continue;
    try{
     const result=await history(c.uuid,null,cutoff);complete&&=result.complete;
     for(const m of result.found.values()){
      const at=Date.parse(m.sent_at),parsed=classifyBody(m.body);
      if(at<cutoff||at>now||!parsed||sensitiveInput(parsed.text)||state.has('chat:'+m.uuid))continue;
      await queue.enqueue({chat:c.uuid,user:m.sender_uuid,id:m.uuid,at,mode:parsed.mode});
     }
    }catch(e){if([403,404].includes(e.statusCode))continue;throw e;}
   }
   if(complete)await queue.setSince(now);
   else log({event:'queue_recovery_truncated'});
   lastRecovery=now;
  }finally{recovering=false;}
 }
 async function tick(){
  if(busy||recovering||signal?.aborted)return;
  busy=true;
  try{
   if(!await available()){await queue.setPresence('offline','resources');return;}
   if(clock()-lastRecovery>=60000||queue.since===null)await recover();
   if(signal?.aborted)return;
   if(!queue.count){await queue.setPresence('available','ready');return;}
   const batch=await queue.next();
   if(!batch)return;
   const first=batch.items[0];
   if(batch.items.every(x=>clock()-x.at>TTL)){await queue.finish(batch);return;}
   const direct=await client.getDirectChats({signal});
   if(!Array.isArray(direct))throw Error('invalid_direct_chats');
   if(!direct.some(c=>c.uuid===first.chat)){
    // A full page is not proof of revocation.
    if(direct.length<200)await queue.finish(batch);
    return;
   }
   let fetched;
   try{fetched=await history(first.chat,batch.items.map(x=>x.id));}
   catch(e){if([403,404].includes(e.statusCode)){await queue.finish(batch);return;}throw e;}
   const texts=[];
   for(const item of batch.items){
    const m=fetched.found.get(item.id),parsed=m&&classifyBody(m.body);
    if(!m&&!fetched.complete)return;
    if(!m||m.sender_uuid!==item.user||!parsed||parsed.mode!==item.mode||sensitiveInput(parsed.text)||clock()-item.at>TTL){await queue.finish(batch);return;}
    texts.push(parsed.text);
   }
   const joined=texts.join('\n');
   // All messages are retained separately; if the batch exceeds inference capacity,
   // return to a single item at enqueue time by bounding grouping before inference.
   if(joined.length>2000){
    // Use each bounded text in a single sequential request instead of dropping it.
    // Split persisted batch before any send, preserving deterministic idempotency.
    await queue.update(d=>{if(d.batch?.key===batch.key){const item=batch.items[0];d.batch={...batch,key:require('./state').actionKey('guarana-queue:'+item.id),items:[item]};}});
    return;
   }
   const answer=await ai.ask({mode:first.mode,text:joined,history:[]});
   if(signal?.aborted)return;
   if(answer?.status==='unavailable'||!answer){await queue.setPresence('offline','resources');return;}
   let content=answer?.status==='ok'?safeText(answer.text):null;
   if(first.mode==='faq'){
    if(answer?.source==='faq_model')content=safeText(answer.canonical);
    else if(!['faq','policy'].includes(answer?.source))content=null;
    if(!content)content='Não encontrei uma resposta segura no FAQ oficial. Consulte a Central de Ajuda do ITA.';
   }
   if(!content){await queue.setPresence('offline','resources');return;}
   const delayed=clock()-first.at>=120000;
   if(delayed){
    const noticeKey='resume:'+digest(first.chat+':'+first.user+':'+queue.presence.since);
    if(!state.has(noticeKey)){
     await client.sendMessage(first.chat,apology,{idempotencyKey:require('./state').actionKey(noticeKey),signal});
     await state.mark(noticeKey);
    }
   }
   try{
    await client.sendMessage(first.chat,content,{replyToUuid:batch.items.at(-1).id,idempotencyKey:batch.key,signal});
   }catch(e){if([400,403,404].includes(e.statusCode)){await queue.finish(batch);return;}throw e;}
   for(const item of batch.items)await state.mark('chat:'+item.id);
   await queue.finish(batch);
  }finally{busy=false;}
 }
 return {tick,recover,get busy(){return busy||recovering;}};
}
module.exports={createQueueWorker};
