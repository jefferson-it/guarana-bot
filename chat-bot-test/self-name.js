'use strict';
// New, narrowly scoped API operation. Keep sdk-ita from npm unchanged until
// the published SDK exposes this support kind.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const prefix=/^(?:o+i+e*|o+l+a+|o+p+a+|e+ *a+(?:i+|e+|re)|salve|fala|bom dia|boa tarde|boa noite|guarana|mano|meu parca)(?: |$)/;
const question=/^(?:(?:qual (?:e )?o? ?meu nome|como (?:eu )?me chamo|voce sabe (?:qual (?:e )?)?(?:o )?meu nome|(?:vc|tu|ce) sabe (?:qual (?:e )?)?(?:o )?meu nome|sabe (?:qual (?:e )?)?(?:o )?meu nome|lembra (?:do )?meu nome|quem sou eu)(?: guarana| mano| por favor)?|what is my name|whats my name|do you know my name|como me llamo|cual es mi nombre)$/;
function ownNameIntent(text){
 if(typeof text!=='string'||[...text].length>200)return false;
 let q=text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 while(prefix.test(q))q=q.replace(prefix,'').trim();
 return question.test(q);
}
function createSelfNameLookup({baseURL,key,fetchImpl=fetch}){
 const url=new URL(baseURL),local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
 if((url.protocol!=='https:'&&!(local&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash||!/^\/api\/bot\/v1\/?$/.test(url.pathname)||!/^ita_bot_[a-f0-9]{64}$/.test(key||''))throw Error('Invalid self-name endpoint');
 const base=url.href.replace(/\/?$/,'/');
 return async(chat,message)=>{
  if(!UUID.test(chat||'')||!UUID.test(message||''))throw Error('Invalid reference');
  const res=await fetchImpl(new URL('chats/'+chat+'/support',base),{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
   headers:{authorization:'Bearer '+key,'content-type':'application/json'},
   body:JSON.stringify({message_uuid:message,kind:'self_name',query:''})
  });
  if(!res.ok)throw Error('Self-name unavailable');
  const data=await res.json();
  return data?.display_name;
 };
}
function displayName(value){
 if(typeof value!=='string'||[...value].length>100)return null;
 // Render only plain text, not links, markup, mentions, or control characters.
 const name=value.replace(/\[(?:[rclj]|[ts][1-3])\]/gi,'').replace(/[\p{C}\[\]{}<>*_~@`|#]/gu,'').replace(/\s+/gu,' ').trim();
 if(!name||!/[\p{L}\p{N}]/u.test(name)||/https?:|www\.|ita_bot_/i.test(name))return null;
 return name;
}
module.exports={ownNameIntent,createSelfNameLookup,displayName};
