'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
function digest(value){return createHash('sha256').update(String(value)).digest('hex');}
function actionKey(value){
 const b=Buffer.from(digest(value).slice(0,32),'hex');
 b[6]=(b[6]&15)|80;b[8]=(b[8]&63)|128;
 const s=b.toString('hex');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-');
}
const TTL=48*60*60*1000;
class State {
 constructor(dir){this.dir=dir;this.file=path.join(dir,'state.json');this.data={version:1,cursor:null,done:{},lastComment:0};this.chain=Promise.resolve();}
 async load(){
  await fs.mkdir(this.dir,{recursive:true,mode:0o700});
  try{
   const raw=JSON.parse(await fs.readFile(this.file,'utf8'));
   if(raw.version!==1||!(raw.cursor===null||typeof raw.cursor==='string'&&/^\d+:\d+$/.test(raw.cursor))||!raw.done||Array.isArray(raw.done)||typeof raw.done!=='object'||!Number.isFinite(raw.lastComment))throw new Error('invalid state');
   this.data={version:1,cursor:raw.cursor,done:Object.fromEntries(Object.entries(raw.done).filter(([k,v])=>/^[a-f0-9]{64}$/.test(k)&&Number.isFinite(v)&&Date.now()-v<TTL)),lastComment:raw.lastComment};
  }catch(e){if(e.code!=='ENOENT')throw new Error('Estado inválido: não reinicializar cursor automaticamente.');}
  return this;
 }
 has(id){return Object.hasOwn(this.data.done,digest(id));}
 get cursor(){return this.data.cursor;}
 get lastComment(){return this.data.lastComment;}
 update(change){
  const job=this.chain.then(async()=>{
   const next=structuredClone(this.data);
   change(next);
   const now=Date.now();
   next.done=Object.fromEntries(Object.entries(next.done).filter(([,v])=>now-v<TTL).sort((a,b)=>b[1]-a[1]).slice(0,10000));
   const tmp=path.join(this.dir,'.state-'+randomUUID());
   let f;
   try{f=await fs.open(tmp,'wx',0o600);await f.writeFile(JSON.stringify(next));await f.sync();await f.close();f=null;await fs.rename(tmp,this.file);const dir=await fs.open(this.dir,'r');try{await dir.sync();}finally{await dir.close();}this.data=next;}
   finally{if(f)await f.close();await fs.unlink(tmp).catch(()=>{});}
  });
  this.chain=job.catch(()=>{});return job;
 }
 mark(id){return this.update(d=>{d.done[digest(id)]=Date.now();});}
 advance(cursor){if(typeof cursor!=='string'||!/^\d+:\d+$/.test(cursor))throw new Error('invalid cursor');return this.update(d=>{d.cursor=cursor;});}
 reserveComment(now){return this.update(d=>{d.lastComment=now;});}
}
module.exports={State,digest,actionKey};
