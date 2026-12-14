'use strict';
// The API owns all visibility, consent, sampling, budgets and content.
// This worker receives references only. It cannot invent public messages.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createPresenceWorker({baseURL,key,fetchImpl=fetch,log=()=>{}}){
 const base=new URL(baseURL);
 if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash||base.pathname!=='/api/bot/v1/')throw Error('Invalid presence endpoint');
 if(!/^ita_bot_[a-f0-9]{64}$/.test(key||''))throw Error('Invalid presence credential');
 let busy=false,closed=false;
 const controller=new AbortController();
 const request=async(path,body)=>{
  const result=await fetchImpl(new URL('official/presence/'+path,base),{
   method:body?'POST':'GET',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),
   headers:{authorization:'Bearer '+key,...(body?{'content-type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})
  });
  if(!result.ok){
   const error=Error('Presence HTTP '+result.status);
   error.status=result.status;
   throw error;
  }
  return result.json();
 };
 return {
  async mention(ctx){
   if(closed||ctx?.isPrivate!==false||ctx?.message?.is_private!==false||ctx?.scope?.kind!=='chat'||ctx.message.media||ctx.message.sender_bot_uuid)return;
   if(!UUID.test(ctx.scope.id||'')||!UUID.test(ctx.message.uuid||'')||!/(^|[^\p{L}\p{N}_@.])@guaran[aá](?![\p{L}\p{N}_@])/iu.test(ctx.message.body||''))return;
   try{const result=await request('chats/'+ctx.scope.id+'/mention',{message_uuid:ctx.message.uuid});log(result.status==='paused'?'presence_chat_paused':'presence_mention_replied');}
   catch(e){if(!closed&&![403,404,409,429].includes(e.status))log('presence_unavailable',e.status||0);}
  },
  async poll(){
   if(busy||closed)return;
   busy=true;
   try{
    const page=await request('candidates');
    if(!Array.isArray(page?.items)||page.items.length>5)throw Error('Invalid presence page');
    for(const item of page.items){
     if(closed)return;
     if(!UUID.test(item?.post_uuid||'')||!['comment','review'].includes(item.kind)||typeof item.revision!=='string'||!Number.isFinite(Date.parse(item.revision)))continue;
     try{
      await request('posts/'+item.post_uuid+'/'+item.kind,{revision:item.revision});
      log(item.kind==='comment'?'presence_comment_created':'presence_review_pending');
     }catch(e){
      if([404,409].includes(e.status))continue;
      throw e;
     }
    }
    if(closed)return;
    const rooms=await request('chats');
    if(!Array.isArray(rooms?.items)||rooms.items.length>3)throw Error('Invalid presence chat page');
    for(const item of rooms.items){
     if(closed)return;
     if(!UUID.test(item?.chat_uuid||'')||item.kind!=='idle'||typeof item.revision!=='string'||!Number.isFinite(Date.parse(item.revision)))continue;
     try{await request('chats/'+item.chat_uuid+'/idle',{revision:item.revision});log('presence_chat_created');}
     catch(e){if([404,409].includes(e.status))continue;throw e;}
    }
   }catch(e){if(!closed)log('presence_unavailable',e.status||0);}
   finally{busy=false;}
  },
  close(){closed=true;controller?.abort();}
 };
}
module.exports={createPresenceWorker};
