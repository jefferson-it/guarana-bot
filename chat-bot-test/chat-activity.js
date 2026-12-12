'use strict';
const {setTimeout:sleep}=require('node:timers/promises');
// Ephemeral activity is best effort: never block delivery on failure.
function chatActivity(publish,{signal,delay=350,refresh=7000}={}){
 let state='idle',timer,closed=false,chain=Promise.resolve();
 function emit(value){
  chain=chain.then(async()=>{try{await publish(value,AbortSignal.timeout(1500));}catch{}});
  return chain;
 }
 async function set(value){
  if(closed||signal?.aborted||state===value)return;
  clearInterval(timer);state=value;
  await emit(value);
  if(!closed&&state===value&&!signal?.aborted)timer=setInterval(()=>{
   if(!closed&&!signal?.aborted&&state===value)void emit(value);
  },refresh);
 }
 async function typing(){
  await set('typing');
  if(!signal?.aborted&&delay>0)try{await sleep(delay,undefined,{signal});}catch{}
 }
 async function close(){
  if(closed)return;
  closed=true;clearInterval(timer);
  if(state!=='idle')await emit('idle');
 }
 return {thinking:()=>set('thinking'),typing,close};
}
// Multiple replies in a community chat must not clear each other's status.
function chatActivities(publish,options={}){
 const chats=new Map();
 return chat=>{
  const token=Symbol();
  return chatActivity(async(value,signal)=>{
   let entry=chats.get(chat);
   if(!entry){entry={active:new Map(),chain:Promise.resolve()};chats.set(chat,entry);}
   if(value==='idle')entry.active.delete(token);else entry.active.set(token,value);
   const next=[...entry.active.values()].includes('typing')?'typing':entry.active.size?'thinking':'idle';
   // Refresh even unchanged, because the backend expires activity after 10s.
   entry.chain=entry.chain.then(async()=>{try{await publish(chat,next,signal);}catch{}});
   await entry.chain;
   if(!entry.active.size&&chats.get(chat)===entry)chats.delete(chat);
  },options);
 };
}
module.exports={chatActivity,chatActivities};
