'use strict';
const {randomUUID}=require('node:crypto');
const {commandReply}=require('./commands');
const {chatActivity}=require('./chat-activity');
const {Support}=require('./support');
const {safeText,sensitiveInput}=require('./bot');
const {boundedJSON}=require('./providers');
const {setTimeout:sleep}=require('node:timers/promises');
const ID=/^[0-9a-f-]{36}$/i;
class GatewayClient {
 constructor({base,key,node,fetchImpl=globalThis.fetch,timeout=10000}){
  const u=new URL(base);
  if(!['primary','fallback'].includes(node)||u.username||u.password||u.search||u.hash||!(u.origin==='https://api.itaapps.tech'&&u.pathname==='/api/bot/v1/'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&u.pathname==='/api/bot/v1/'))throw Error('Gateway inválido');
  if(!/^ita_bot_[a-f0-9]{64}$/.test(key||''))throw Error('Credencial do Gateway inválida');
  this.base=u;this.key=key;this.node=node;this.fetch=fetchImpl;this.timeout=timeout;this.session=randomUUID();this.controllers=new Set();this.closed=false;
 }
 async request(action,body,signal){
  if(this.closed)throw Error('closed');
  const controller=new AbortController();this.controllers.add(controller);const timer=setTimeout(()=>controller.abort(),this.timeout);
  try{
   const r=await this.fetch(new URL('official/gateway/'+this.node+'/'+action,this.base),{method:'POST',redirect:'error',signal:signal?AbortSignal.any([controller.signal,signal]):controller.signal,headers:{authorization:'Bearer '+this.key,'content-type':'application/json'},body:JSON.stringify(body)});
   if(!r.ok){const err=Error('gateway_http');err.status=r.status;throw err;}
   return await boundedJSON(r,65536);
  }finally{clearTimeout(timer);this.controllers.delete(controller);}
 }
 heartbeat(accepting,slots){return this.request('heartbeat',{session:this.session,accepting,slots});}
 claim(){return this.request('claim',{session:this.session});}
 async reserve(provider,limit){const result=await this.request('reserve',{provider,limit});return result.allowed===true?{}:null;}
 activity(job,state,signal){return this.request('activity',{message_uuid:job.message_uuid,generation:job.generation,state},signal);}
 lookupSupport(job,kind,query){return this.request('support',{message_uuid:job.message_uuid,generation:job.generation,kind,query},AbortSignal.timeout(5000));}
 finish(job,action,content=''){return this.request('finish',{message_uuid:job.message_uuid,generation:job.generation,action,content});}
 close(){this.closed=true;for(const c of this.controllers)c.abort();}
}
class GatewayWorker {
 constructor({client,ai,slots=1,clock=()=>Date.now(),log=()=>{},gate=async()=>true,delegate=false}){
  if(!Number.isInteger(slots)||slots<1||slots>8)throw Error('Slots inválidos');
  this.client=client;this.ai=ai;this.slots=slots;this.clock=clock;this.log=log;this.gate=gate;this.delegate=delegate;this.running=false;this.closed=false;this.active=new Set();this.lastHeartbeat=0;this.pumping=false;this.accepting=false;this.controller=new AbortController();this.support=new Support({clock});
 }
 async execute(j){
  if(!j||!ID.test(j.message_uuid)||!ID.test(j.conversation_uuid)||!Number.isSafeInteger(j.generation)||j.generation<1||typeof j.text!=='string'||j.text.length>2000)return;
  const activity=chatActivity((value,signal)=>this.client.activity?.(j,value,signal),{signal:this.controller.signal,delay:typeof this.client.activity==='function'?350:0});
  try{
  try{await this.client.activity?.(j,'read',AbortSignal.timeout(1500));}catch{}
  let text=commandReply(j.mode,j.text.split(/\s+/).filter(Boolean),undefined,{gateway:true});
  if(sensitiveInput(j.text))text='Não envie senhas, tokens ou outros segredos ao Guaraná. 🐺';
  else if(text===null){
   if(!['faq','chat','fun_ai'].includes(j.mode))return;
   const ask=text=>this.ai.ask({mode:j.mode==='fun_ai'?'chat':j.mode,text,history:[],remoteEligible:j.mode==='fun_ai'&&j.remote_eligible===true,selection:j.selection},{onInference:activity.thinking});
   const answer=j.mode==='faq'?await this.support.answer({key:j.conversation_uuid,text:j.text,ask,lookup:(kind,query)=>this.client.lookupSupport(j,kind,query)}):await ask(j.text);
   if(this.closed)return;
   if(answer?.status==='unknown'&&j.mode==='faq')text=safeText(answer.text)||'📚 Não encontrei uma resposta oficial. Tente reformular a dúvida.';
   else if(answer?.status==='ok'&&(j.mode!=='faq'||['faq','policy'].includes(answer.source)))text=safeText(answer.text);
   else text=null;
  }
  if(this.closed)return;
  const action=text?'done':this.client.node==='primary'&&this.delegate&&j.remote_eligible===true&&!['local','ollama'].includes(j.selection)?'delegate':'retry';
  if(text)await activity.typing();
  await activity.close();
  if(this.closed)return;
  try{await this.client.finish(j,action,text||'');}
  catch(e){this.log({event:'gateway_finish_failed',code:e.status||'network'});}
  }finally{await activity.close();}
 }
 async tick(){
  if(this.closed||this.pumping)return;
  this.pumping=true;
  try{
   const allowed=await this.gate();
   if(this.client.node==='primary'&&(this.clock()-this.lastHeartbeat>=15000||this.accepting!==allowed||!this.lastHeartbeat)){
    await this.client.heartbeat(allowed,allowed?this.slots:0);this.lastHeartbeat=this.clock();this.accepting=allowed;
   }
   if(!allowed)return;
   while(!this.closed&&this.active.size<this.slots){
    const {job}=await this.client.claim();
    if(!job)break;
    if(this.closed)break;
    let work;work=this.execute(job).catch(()=>this.log({event:'gateway_work_failed'})).finally(()=>this.active.delete(work));
    this.active.add(work);
   }
  }catch(e){this.log({event:'gateway_poll_failed',code:e.status||'network'});}
  finally{this.pumping=false;}
 }
 async start(){
  if(this.running||this.closed)return;
  this.running=true;
  while(!this.closed){
   await this.tick();
   try{await sleep(this.active.size?1500:3000,undefined,{signal:this.controller.signal});}catch{break;}
  }
 }
 async close(){
  if(this.closed)return;
  this.closed=true;this.controller.abort();
  if(this.client.node==='primary')try{await this.client.heartbeat(false,0);}catch{}
  this.client.close();this.ai.close();this.support.clear();
  await Promise.allSettled([...this.active]);
 }
}
module.exports={GatewayClient,GatewayWorker};
