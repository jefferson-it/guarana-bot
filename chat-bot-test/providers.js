'use strict';
const {LocalAdapter}=require('./ai');
const {sensitiveInput}=require('./bot');
const ENDPOINTS=Object.freeze({nvidia:'https://integrate.api.nvidia.com/v1/chat/completions',openai:'https://api.openai.com/v1/chat/completions',ollama:'http://127.0.0.1:11435/api/chat'});
const LOCAL_MODELS=new Set(['qwen2.5:0.5b-instruct-q4_K_M','qwen2.5:1.5b-instruct-q4_K_M','qwen2.5:3b-instruct-q4_K_M']);
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
function readProviders(env=process.env,node='primary'){
 const entries=[];
 if(node==='primary')entries.push({id:'ollama',kind:'ollama',model:null,slots:1,url:env.GUARANA_AI_URL||ENDPOINTS.ollama});
 if(env.GUARANA_ENABLE_REMOTE==='1'){
  for(const kind of ['nvidia','openai']){
   const prefix='GUARANA_'+kind.toUpperCase()+(node==='fallback'?'_FALLBACK':'');
   const key=env[prefix+'_KEY'],model=env[prefix+'_MODEL'];
   if(!key&&!model)continue;
   if(typeof key!=='string'||key.length<8||!model||!/^[A-Za-z0-9._:/-]{1,160}$/.test(model))throw Error('Configuração de provedor inválida: '+kind);
   const slots=Number(env[prefix+'_SLOTS']||2),daily=Number(env[prefix+'_DAILY_REQUESTS']||50);
   if(!integer(slots,1,4)||!integer(daily,1,10000))throw Error('Limite inválido: '+kind);
   entries.push({id:kind,kind,key,model,slots,daily,url:ENDPOINTS[kind]});
  }
 }
 return entries;
}
function retryDelay(value,now=Date.now()){
 const n=Number(value);
 if(value&&Number.isFinite(n)&&n>=0)return Math.min(3600000,Math.max(1000,n*1000));
 const date=Date.parse(value);
 return Number.isFinite(date)?Math.min(3600000,Math.max(1000,date-now)):30000;
}
async function boundedJSON(response,max=131072){
 const reader=response.body?.getReader();
 if(!reader)throw Error('empty_body');
 const parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('response_limit');parts.push(Buffer.from(value));}
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
 }finally{await reader.cancel().catch(()=>{});}
}
class Provider {
 constructor(spec,{fetchImpl=globalThis.fetch,clock=()=>Date.now(),timeout=15000,reserve=null,resourceGate=null}={}){
  if(!['ollama','nvidia','openai'].includes(spec.kind)||!integer(spec.slots,1,4))throw Error('Provedor inválido');
  if(spec.kind==='ollama'?![ENDPOINTS.ollama,'http://ollama:11434/api/chat'].includes(spec.url):spec.url!==ENDPOINTS[spec.kind])throw Error('Destino não autorizado');
  this.spec=spec;this.fetch=fetchImpl;this.clock=clock;this.timeout=timeout;this.reserve=reserve;this.resourceGate=resourceGate;this.active=0;this.cooldown=0;this.failures=0;this.day='';this.used=0;this.controllers=new Set();this.closed=false;
 }
 get available(){return !this.closed&&this.active<this.spec.slots&&this.clock()>=this.cooldown;}
 status(){return {id:this.spec.id,kind:this.spec.kind,model:this.spec.model,active:this.active,slots:this.spec.slots,cooldownUntil:this.cooldown};}
 async generate(payload){
  if(!this.available)return {status:'unavailable'};
  this.active++;
  const controller=new AbortController();this.controllers.add(controller);
  const timer=setTimeout(()=>controller.abort(),this.timeout);
  let release,reservation;
  try{
   const local=this.spec.kind==='ollama';
   if(local&&this.resourceGate){release=await this.resourceGate.acquire();if(!release)return {status:"unavailable"};}
   if(!local){
    const day=new Date(this.clock()).toISOString().slice(0,10);
    if(day!==this.day){this.day=day;this.used=0;}
    if(this.used>=this.spec.daily)return {status:'quota'};
    this.used++;
    if(this.reserve){reservation=await this.reserve(this.spec.kind,this.spec.daily);if(!reservation)return {status:"quota"};}
   }
   const model=this.spec.model||payload.model;
   if(local&&!LOCAL_MODELS.has(model))return {status:'invalid'};
   const body=local?{...payload,model,stream:false}:{model,messages:payload.messages,temperature:typeof payload.options?.temperature==="number"?Math.max(0,Math.min(1,payload.options.temperature)):0.2,max_tokens:Math.min(256,payload.options?.num_predict||180),stream:false,...(this.spec.kind==='nvidia'&&model==='nvidia/nemotron-3.5-lightning-30b-a3b'?{chat_template_kwargs:{enable_thinking:false}}:{})};
   const response=await this.fetch(this.spec.url,{method:'POST',redirect:'error',signal:controller.signal,headers:{'content-type':'application/json',...(!local?{authorization:'Bearer '+this.spec.key}:{})},body:JSON.stringify(body)});
   if(response.status===429){this.cooldown=this.clock()+retryDelay(response.headers.get('retry-after'),this.clock());return {status:'rate_limited'};}
   if(!response.ok){if([401,403].includes(response.status))this.cooldown=this.clock()+300000;throw Error('http');}
   const json=await boundedJSON(response);
   const text=local?json.message?.content:json.choices?.[0]?.message?.content;
   if(typeof text!=='string'||!text.trim()||text.length>8000)throw Error('invalid_response');
   this.failures=0;return {status:'ok',text};
  }catch{
   this.failures++;this.cooldown=Math.max(this.cooldown,this.clock()+Math.min(60000,1000*2**Math.min(6,this.failures)));return {status:'unavailable'};
  }finally{clearTimeout(timer);this.controllers.delete(controller);this.active--;release?.();if(reservation?.release)await reservation.release().catch(()=>{});}
 }
 close(){this.closed=true;for(const c of this.controllers)c.abort();}
}
class HybridAdapter {
 constructor({providers,timeout=15000,modelURL=ENDPOINTS.ollama,policyFactory,selection='auto',allowFallback=false,maxRequests=8,localGate=async()=>true}){
  this.providers=providers;this.factory=policyFactory||(()=>new LocalAdapter({timeout,modelURL}));this.selection=selection;this.allowFallback=allowFallback;this.maxRequests=maxRequests;this.localGate=localGate;this.active=0;this.workers=new Set();this.closed=false;
 }
 async policy(input){const worker=this.factory();this.workers.add(worker);try{return await worker.ask(input);}finally{worker.close();this.workers.delete(worker);}}
 status(){return this.providers.map(p=>p.status());}
 async ask(input,{onInference}={}){
  if(this.closed||this.active>=this.maxRequests||!input||typeof input.text!=='string'||sensitiveInput(input.text))return {status:'unavailable'};
  this.active++;
  try{
   const prepared=await this.policy({...input,phase:'prepare'});
   if(prepared?.status!=='prepared')return prepared||{status:'unavailable'};
   if(this.closed)return {status:'unavailable'};
   // Only trusted application data or synthetic tests may leave the machine.
   // Ordinary live chat and moderation events never set remoteEligible.
   const external=input.remoteEligible===true&&['faq','chat','classify'].includes(input.mode)&&!input.history?.length&&!input.role;
   let selection=input.selection||this.selection;
   if(!external&&['nvidia','openai'].includes(selection))selection='local';
   let eligible=this.providers.filter(p=>p.spec.kind==='ollama'||external);
   if(selection==='local')eligible=eligible.filter(p=>p.spec.kind==='ollama');
   else if(!['auto','fast','quality'].includes(selection)){
    const chosen=eligible.filter(p=>p.spec.id===selection);
    eligible=this.allowFallback?[...chosen,...eligible.filter(p=>p.spec.id!==selection)]:chosen;
   }else if(selection==='fast'||selection==='quality'){
    eligible.sort((a,b)=>Number(a.spec.kind==='ollama')-Number(b.spec.kind==='ollama'));
   }
   for(const p of eligible){
    if(this.closed)return {status:'unavailable'};
    if(p.spec.kind==='ollama'&&!await this.localGate())continue;
    if(!p.available)continue;
    const payload=structuredClone(prepared.payload);
    if(p.spec.kind==='ollama'&&selection==='quality')payload.model='qwen2.5:3b-instruct-q4_K_M';
    if(p.spec.kind==='ollama'&&selection==='fast')payload.model='qwen2.5:0.5b-instruct-q4_K_M';
    if(onInference)await onInference();
    const result=await p.generate(payload);
    if(result.status!=='ok')continue;
    const checked=await this.policy({...input,phase:'finish',generated:result.text});
    if(checked?.status==='ok'||checked?.status==='uncertain'||(input.mode==='faq'&&checked?.status==='unknown'))return checked;
   }
   if(input.mode==='faq')return await this.policy({...input,phase:'finish',generated:'0'});
   return {status:'unavailable'};
  }catch{return {status:'unavailable'};}finally{this.active--;}
 }
 close(){this.closed=true;for(const w of this.workers)w.close();for(const p of this.providers)p.close();}
}
module.exports={Provider,HybridAdapter,readProviders,retryDelay,boundedJSON,ENDPOINTS};
