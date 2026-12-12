'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {digest,actionKey}=require('./state');
const DAY=86400000, TTL=7*DAY, LIMIT=2000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function classifyBody(body){
 if(typeof body!=='string'||!body.trim()||body.length>2000)return null;
 const value=body.trim();
 if(/^\/faq\s+ia\s+/i.test(value))return {mode:'faq',text:value.replace(/^\/faq\s+ia\s+/i,'')};
 if(/^\/guarana\s+/i.test(value)){
  const text=value.replace(/^\/guarana\s+/i,'');
  if(/^memoria(?:\s|$)/i.test(text))return null;
  return {mode:'chat',text};
 }
 return value.startsWith('/')?null:{mode:'chat',text:value};
}
class SocialQueue {
 constructor(dir,clock=()=>Date.now()){
  this.dir=dir;this.file=path.join(dir,'social-queue.json');this.clock=clock;this.chain=Promise.resolve();
  this.data={version:1,since:null,items:[],receipts:{},batch:null,lastGroup:null,presence:{state:'offline',reason:'offline',since:clock()}};
 }
 async load(){
  await fs.mkdir(this.dir,{recursive:true,mode:0o700});
  try{
   const x=JSON.parse(await fs.readFile(this.file,'utf8'));
   if(x.version!==1||!Array.isArray(x.items)||!x.receipts||!x.presence)throw Error('invalid');
   // Legacy prototype may contain a discarded personal profile field.
   delete x.profiles;
   this.data=x;
  }catch(e){if(e.code!=='ENOENT')throw Error('Fila social inválida; não reinicializar automaticamente.');}
  // Preserve existing outage timestamp; never assume an old process is online.
  await this.update(d=>{if(d.presence.state!=='offline'){d.presence={state:'offline',reason:'offline',since:d.presence.since||this.clock()};}});
  return this;
 }
 update(fn){
  const job=this.chain.then(async()=>{
   const next=structuredClone(this.data),result=fn(next);
   const now=this.clock();
   next.receipts=Object.fromEntries(Object.entries(next.receipts).filter(([,at])=>now-at<TTL));
   const tmp=path.join(this.dir,'.social-'+randomUUID());
   let f;
   try{f=await fs.open(tmp,'wx',0o600);await f.writeFile(JSON.stringify(next));await f.sync();await f.close();f=null;await fs.rename(tmp,this.file);const dir=await fs.open(this.dir,'r');try{await dir.sync();}finally{await dir.close();}this.data=next;return result;}
   finally{if(f)await f.close();await fs.unlink(tmp).catch(()=>{});}
  });
  this.chain=job.catch(()=>{});return job;
 }
 get count(){return this.data.items.length;}
 get since(){return this.data.since;}
 get presence(){return this.data.presence;}
 async setSince(at){return this.update(d=>{d.since=Math.max(d.since||0,at);});}
 async setPresence(state,reason){
  if(this.data.presence.state===state&&this.data.presence.reason===reason)return;
  return this.update(d=>{const old=d.presence;d.presence={state,reason,since:state==='offline'&&old.state==='offline'?old.since:this.clock()};});
 }
 async enqueue({chat,user,id,at,mode}){
  if(![chat,user,id].every(v=>typeof v==='string'&&UUID.test(v))||!['chat','faq'].includes(mode)||!Number.isFinite(at))return false;
  return this.update(d=>{
   if(d.receipts[digest(id)]!==undefined||d.items.some(x=>x.id===id))return false;
   if(this.clock()-at>TTL)return false;
   if(d.items.length>=LIMIT)throw Error('social_queue_full');
   d.items.push({chat,user,id,at,mode});
   return true;
  });
 }
 async next(){
  if(!this.data.batch&&!this.count)return null;
  return this.update(d=>{
   if(d.batch)return structuredClone(d.batch);
   d.items.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
   const group=x=>x.chat+':'+x.user;
   const first=d.items.find(x=>group(x)!==d.lastGroup)||d.items[0];
   if(!first)return null;
   const same=d.items.filter(x=>group(x)===group(first));
   const chosen=[];
   for(const x of same){if(x.mode!==first.mode||chosen.length>=5)break;chosen.push(x);if(first.mode==='faq')break;}
   d.batch={key:actionKey('guarana-queue:'+chosen.map(x=>x.id).join(':')),items:chosen,created:this.clock(),reason:d.presence.reason};
   return structuredClone(d.batch);
  });
 }
 async finish(batch){
  return this.update(d=>{
   if(d.batch?.key!==batch.key)return;
   const ids=new Set(batch.items.map(x=>x.id));
   for(const id of ids)d.receipts[digest(id)]=this.clock();
   d.items=d.items.filter(x=>!ids.has(x.id));
   const first=batch.items[0];
   d.lastGroup=first.chat+':'+first.user;
   d.batch=null;
  });
 }
 async purge(chat,user){
  return this.update(d=>{
   const matching=x=>x.chat===chat&&x.user===user;
   for(const x of d.items.filter(matching))d.receipts[digest(x.id)]=this.clock();
   d.items=d.items.filter(x=>!matching(x));
   if(d.batch?.items.some(matching))d.batch=null;
  });
 }
}
module.exports={SocialQueue,classifyBody,TTL,UUID};
