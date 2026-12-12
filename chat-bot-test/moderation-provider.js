'use strict';
const {boundedJSON,retryDelay}=require('./providers');
const {sensitiveInput}=require('./bot');
const URL='https://api.openai.com/v1/moderations';
const IMAGE_TYPES=new Set(['image/png','image/jpeg','image/webp','image/gif']);
const MAP={'sexual':'sexual_content','violence/graphic':'violence','violence':'violence','hate':'hate_speech','hate/threatening':'hate_speech','harassment':'harassment','harassment/threatening':'harassment','self-harm':'self_harm','self-harm/intent':'self_harm','self-harm/instructions':'self_harm'};
class ModerationProvider {
 constructor({key,fetchImpl=globalThis.fetch,timeout=12000,reserve=null,clock=()=>Date.now()}){
  if(typeof key!=='string'||key.length<8)throw Error('Chave ausente');
  this.key=key;this.fetch=fetchImpl;this.timeout=timeout;this.reserve=reserve;this.clock=clock;this.active=false;this.cooldown=0;this.controller=null;this.closed=false;
 }
 async inspect({text,bytes,mime,approvedExternal=false,childSafetyReviewed=false}={}){
  // Images require explicit authorization AND separate child-safety screening.
  // No ordinary post or DM is automatically eligible for external transmission.
  if(!approvedExternal||this.closed||this.active||this.clock()<this.cooldown)return {status:'unavailable'};
  if(bytes&&(!childSafetyReviewed||!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>15*1024*1024||!IMAGE_TYPES.has(mime)))return {status:'unsupported'};
  if(text!==undefined&&(typeof text!=='string'||text.length>2000||sensitiveInput(text)))return {status:'unsupported'};
  if(!bytes&&!text)return {status:'unsupported'};
  this.active=true;
  const controller=new AbortController();this.controller=controller;
  const timer=setTimeout(()=>controller.abort(),this.timeout);let reservation;
  try{
   if(this.reserve){reservation=await this.reserve('openai-moderation');if(!reservation)return {status:'quota'};}
   const input=[];
   if(text)input.push({type:'text',text});
   if(bytes)input.push({type:'image_url',image_url:{url:'data:'+mime+';base64,'+bytes.toString('base64')}});
   const result=await this.fetch(URL,{method:'POST',signal:controller.signal,redirect:'error',headers:{authorization:'Bearer '+this.key,'content-type':'application/json'},body:JSON.stringify({model:'omni-moderation-latest',input})});
   if(result.status===429){this.cooldown=this.clock()+retryDelay(result.headers.get('retry-after'),this.clock());return {status:'rate_limited'};}
   if(!result.ok)throw Error('http');
   const json=await boundedJSON(result);
   const row=json.results?.[0];
   if(!row||typeof row.flagged!=='boolean'||!row.categories||!row.category_scores)throw Error('invalid_response');
   if(row.categories['sexual/minors']===true)return {status:'restricted_review'};
   const found=new Map();
   for(const [category,mapped] of Object.entries(MAP)){
    const score=row.category_scores[category];
    if(row.categories[category]===true&&Number.isFinite(score)&&score>=0&&score<=1)found.set(mapped,Math.max(score,found.get(mapped)||0));
   }
   return {status:'ok',candidate:found.size>0,findings:[...found].map(([category,score])=>({category,score})),uncertain:row.flagged&&found.size===0};
  }catch{this.cooldown=this.clock()+5000;return {status:'unavailable'};}
  finally{clearTimeout(timer);this.active=false;this.controller=null;if(reservation?.release)await reservation.release().catch(()=>{});}
 }
 close(){this.closed=true;this.controller?.abort();}
}
module.exports={ModerationProvider};
