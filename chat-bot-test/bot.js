'use strict';
const {actionKey,digest}=require('./state');
const {COMMANDS,commandReply}=require('./commands');
const {chatActivities}=require('./chat-activity');
const {Support,FUN_PROMPTS,funIntent,isProductQuestion}=require('./support');
const OFFICIAL_ID='00000000-0000-4000-8000-000000000478';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES=new Set(['spam','harassment','hate_speech','sexual_content','violence','child_safety','grooming']);
const ROLE=new Set(['user','volunteer','dev','admin','master','agent','leader','auxiliary','member']);
const unavailable='🐺 **Minha IA está indisponível agora.**\n\nTente novamente mais tarde. Enquanto isso, você pode usar /ajuda e /faq lista.';
const faqUnavailable='📚 **Não consegui consultar o FAQ agora.**\n\nTente novamente ou consulte a Central de Ajuda do ITA.';
function safeText(v,max=1800){
 if(typeof v!=='string')return null;
 const t=v.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
 if(!t||[...t].length>max||/ita_bot_[a-f0-9]{64}|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(t)||/^[\[{]/.test(t))return null;
 return t;
}
function sensitiveInput(text){
 return /ita_bot_[a-f0-9]{64}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:senha|password|token|api.?key|chave privada)\s*[:=]\s*\S+/i.test(text);
}
function publicComment(value){
 const t=safeText(value,180);
 if(!t||/^ABSTER[.!]?$/i.test(t)||/https?:|www\.|@|#|\b(?:pix|senha|token|whatsapp|telegram|cpf|rg|contato|telefone|admin|master|banir|denuncia|denúncia)\b|\d{5,}/i.test(t)||t.includes('\n')||t.startsWith('/'))return null;
 return t;
}
function reportCandidate(v,text){
 return v?.status==='ok'&&CATEGORIES.has(v.category)&&v.certainty==='high'&&typeof v.evidence==='string'&&v.evidence.length>=8&&v.evidence.length<=160&&text.includes(v.evidence);
}
function createBot({client,ai,vision=null,state,config,log=()=>{},clock=()=>Date.now()}){
 let stopped=false,ready=false,scanBusy=false,heartbeatBusy=false;
 const controller=new AbortController();
 const recent=new Map(),histories=new Map(),timers=new Set(),inflight=new Set();
 const support=new Support({clock});
 const supportChains=new Map();
 const signal=controller.signal;
 const activityFor=chatActivities((chat,value,requestSignal)=>client.setChatStatus?.(chat,value,{signal:requestSignal}),{signal,delay:typeof client.setChatStatus==='function'?350:0});
 function note(event,code){log({event,...(code?{code}: {})});}
 function schedule(fn,ms){
  const id=setTimeout(()=>{timers.delete(id);if(!stopped){const work=Promise.resolve().then(fn);inflight.add(work);work.finally(()=>inflight.delete(work)).catch(()=>{});}},ms);
  timers.add(id);
 }
 async function respond(ctx,text,mode){
  if(stopped||!ctx||!UUID.test(ctx.scope?.id||'')||ctx.scope.kind!=='chat'||!UUID.test(ctx.message?.uuid||'')||!UUID.test(ctx.message?.sender_uuid||'')||ctx.message.sender_bot_uuid||ctx.message.sender_uuid===OFFICIAL_ID)return;
  if(typeof text!=='string'||(!text.trim()&&mode!=='faq'&&!COMMANDS.includes(mode))||text.length>2000)return;
  if(config.gateway&&ctx.isPrivate===true&&ctx.message?.is_private===true)return;
  const id='chat:'+ctx.message.uuid;
  if(state.has(id))return;
  try{await client.markMessageRead?.(ctx.scope.id,ctx.message.uuid,{signal:AbortSignal.timeout(1500)});}catch{}
  // Never persist message contents or send obvious credentials to inference.
  if(sensitiveInput(text)){await state.mark(id);return;}
  const now=clock(),userKey=digest(ctx.scope.id+':'+ctx.message.sender_uuid);
  if(!['faq','natural'].includes(mode)&&now-(recent.get(userKey)||0)<10000){await state.mark(id);return;}
  recent.set(userKey,now);
  if(recent.size>1024)recent.delete(recent.keys().next().value);
  let role;
  if(config.readRoles){
   try{const roles=await client.getChatMemberRoles(ctx.scope.id,ctx.message.sender_uuid,{signal});role=ROLE.has(roles.community_role)&&roles.community_role!=='member'?roles.community_role:ROLE.has(roles.global_role)?roles.global_role:undefined;}
   catch(e){if(stopped)return;note('roles_unavailable',String(e.statusCode||'network'));}
  }
  if(stopped)return;
  const prior=histories.get(userKey);
  const history=['chat','natural'].includes(mode)&&prior&&now-prior.at<15*60000?prior.items:[];
  const fixed=commandReply(mode,text.split(/\s+/).filter(Boolean),undefined,{gateway:config.gateway===true,direct:config.direct===true});
  const activity=activityFor(ctx.scope.id);
  try{
  const callbacks={onInference:activity.thinking};
  const lookup=(kind,query)=>client.lookupSupport(ctx.scope.id,ctx.message.uuid,kind,query,{signal:AbortSignal.timeout(5000)});
  const ask=question=>ai.ask({mode:mode==='natural'?'faq':mode,text:question,...(mode==='natural'?{natural:true}:{}),...(role?{role}:{}),history:mode==='natural'?[]:history},callbacks);
  let answer;
  const fun=mode==='natural'?funIntent(text):mode==='fun_ai'?text:null;
  if(fun&&Object.hasOwn(FUN_PROMPTS,fun)){
   answer=await ai.ask({mode:'chat',text:FUN_PROMPTS[fun],history:[],remoteEligible:true},callbacks);
  }else if(fixed!==null)answer={status:"ok",source:"local",text:fixed};
  else if(mode==='faq'||mode==='natural'){
   answer=await support.answer({key:userKey,text,ask,lookup});
   // A failed official lookup never turns into invented ITA facts.
   if(mode==='natural'&&answer?.status==='unknown'&&!isProductQuestion(text)&&!support.get(userKey)){
    const chatAnswer=await ai.ask({mode:'chat',text,...(role?{role}:{}),history},callbacks);
    if(chatAnswer?.status==='ok')answer=chatAnswer;
    else answer={status:'ok',source:'local',text:'🐺 Ainda não consegui responder a isso. Posso ajudar com dúvidas do ITA, procurar comunidades ou contar uma piada. O que você quer saber?'};
   }
  }else answer=await ask(text);
  if(stopped)return;
  // Only canonical FAQ answers, never unverified model paraphrases.
  let content=answer?.status==='ok'?safeText(answer.text):null;
  if(mode==='faq'||(mode==='natural'&&answer?.status==='unknown')){
   if(answer?.source==='faq_model')content=safeText(answer.canonical,1800);
   else if(answer?.status==='unknown')content=safeText(answer.text);
   else if(!['faq','policy'].includes(answer?.source))content=null;
  }
  if(!content)content=['faq','natural'].includes(mode)?faqUnavailable:unavailable;
  try{
   await activity.typing();
   if(stopped)return;
   await client.sendMessage(ctx.scope.id,content,{replyToUuid:ctx.message.uuid,idempotencyKey:actionKey(id),signal});
   await state.mark(id);
   if(['chat','natural'].includes(mode)&&answer?.status==='ok'&&!['faq','policy'].includes(answer.source)){
    histories.set(userKey,{at:now,items:[...history,{role:'user',content:text.slice(0,500)},{role:'assistant',content:content.slice(0,500)}].slice(-4)});
    if(histories.size>128)histories.delete(histories.keys().next().value);
   }
  }catch(e){
   if(stopped)return;
   if([400,403,404,409].includes(e.statusCode)){await state.mark(id);note('reply_refused',String(e.statusCode));return;}
   recent.delete(userKey);throw e;
  }
  }finally{await activity.close();}
 }
 function handle(ctx,text,mode){
  const key=['faq','natural','fun_ai'].includes(mode)?digest(ctx.scope?.id+':'+ctx.message?.sender_uuid):null;
  const work=key?(supportChains.get(key)||Promise.resolve()).catch(()=>{}).then(()=>respond(ctx,text,mode)):respond(ctx,text,mode);
  if(key){supportChains.set(key,work);work.finally(()=>{if(supportChains.get(key)===work)supportChains.delete(key);}).catch(()=>{});}
  inflight.add(work);work.finally(()=>inflight.delete(work)).catch(()=>{});
  return work;
 }
 // Image bytes come exclusively from the SDK's authenticated attachment endpoint.
 // No model-visible URL, filenames, bounding boxes, or image data in logs/state.
 async function scanImages(post,revision){
  if(!config.visual)return {candidate:false,complete:true};
  if(!vision)throw Error('vision_unavailable');
  let media;
  try{media=await client.official.posts.listMedia(post.uuid,{signal});}
  catch(e){if([403,404].includes(e.statusCode))return {candidate:false,complete:false};throw e;}
  if(!Array.isArray(media?.items))throw Error('invalid_media_list');
  let complete=media.items.length<=4;
  for(const item of media.items.slice(0,4)){
   if(stopped)throw Error('stopping');
   if(!UUID.test(item?.uuid||'')||!['image/png','image/jpeg','image/webp','image/gif'].includes(item.mime_type)||!Number.isSafeInteger(item.size_bytes)||item.size_bytes<=0||item.size_bytes>15*1024*1024){complete=false;continue;}
   const receipt='vision:'+revision+':'+item.uuid;
   const remembered=['sexual_content','violence'].filter(c=>state.has(receipt+':candidate:'+c));
   if(remembered.length)return {candidate:true,complete:false,categories:remembered};
   if(!config.gore&&state.has(receipt+':candidate'))return {candidate:true,complete:false,categories:['sexual_content']};
   if(state.has(receipt+':clear'))continue;
   let bytes;
   try{bytes=await client.official.posts.downloadMedia(post.uuid,item.uuid,{signal});}
   catch(e){if([403,404].includes(e.statusCode)){complete=false;continue;}throw e;}
   if(!Buffer.isBuffer(bytes)||bytes.length!==item.size_bytes){if(Buffer.isBuffer(bytes))bytes.fill(0);complete=false;continue;}
   let result;
   try{result=await vision.inspect(bytes);}finally{bytes.fill(0);}
   if(stopped||!result||result.status==='unavailable')throw Error('vision_unavailable');
   if(result.status!=='ok'){complete=false;note('vision_unsupported');continue;}
   if(result.candidate===true&&Number.isFinite(result.score)&&result.score>=0.85&&result.score<=1){
    const categories=Array.isArray(result.findings)?[...new Set(result.findings.filter(f=>['sexual_content','violence'].includes(f.category)&&Number.isFinite(f.score)&&f.score>=0.85&&f.score<=1).map(f=>f.category))]:['sexual_content'];
    if(!categories.length)throw Error('vision_invalid_candidate');
    for(const category of categories)await state.mark(receipt+':candidate:'+category);
    return {candidate:true,complete:false,categories};
   }
   await state.mark(receipt+':clear');
  }
  return {candidate:false,complete};
 }
 async function processPost(event){
  if(!UUID.test(event?.post_uuid||'')||!['post.created','post.updated'].includes(event.type)||typeof event.event_id!=='string'||!/^\d+:\d+$/.test(event.event_id))return;
  const id='event:'+event.event_id;
  if(state.has(id))return;
  let post;
  try{post=await client.official.posts.get(event.post_uuid,{signal});}
  catch(e){if([403,404].includes(e.statusCode)){await state.mark(id);return;}throw e;}
  if(!post||post.uuid!==event.post_uuid||typeof post.updated_at!=='string'||!Number.isFinite(Date.parse(post.updated_at))){await state.mark(id);return;}
  const revision='post:'+post.uuid+':'+post.updated_at+(config.gore?':visual-v2':config.visual?':visual-v1':'');
  if(state.has(revision)){await state.mark(id);return;}
  const text=[post.title,post.summary,post.body].filter(x=>typeof x==='string').join('\n').slice(0,2000);
  if(sensitiveInput(text)){await state.mark(revision);await state.mark(id);return;}
  const visual=await scanImages(post,revision);
  if(stopped)return;
  if(visual.candidate){
   if(config.reports&&config.visualReports){
    for(const category of visual.categories||['sexual_content']){
     try{await client.official.reports.submit(post.uuid,{category,reason:category==='violence'?'Detector visual local sinalizou possível violência gráfica em imagem anexada. Resultado não conclusivo; revisão humana necessária.':'Detector visual local sinalizou possível conteúdo sexual em imagem anexada. Resultado não conclusivo; revisão humana necessária.',expectedRevision:post.updated_at,signal});note('visual_report_submitted',category);}
     catch(e){if(![403,404,409].includes(e.statusCode))throw e;note('visual_report_refused',String(e.statusCode));}
    }
   }else note('visual_candidate');
   await state.mark(revision);await state.mark(id);return;
  }
  const candidate=text.trim()?await ai.ask({mode:'classify',text}):{status:'ok',category:'none'};
  if(stopped||!candidate||!['ok','uncertain'].includes(candidate.status))throw new Error('classifier_unavailable');
  if(candidate.status==='uncertain'){
   note('classification_uncertain');
   await state.mark(revision);await state.mark(id);return;
  }
  if(reportCandidate(candidate,text)){
   // No original excerpt, sensitive evidence or model-generated instruction goes to the report.
   if(config.reports){
    try{await client.official.reports.submit(post.uuid,{category:candidate.category,reason:'Possível violação sinalizada por classificação automatizada local. Revisão humana necessária.',expectedRevision:post.updated_at,signal});note('report_submitted',candidate.category);}
    catch(e){if(![403,404,409].includes(e.statusCode))throw e;note('report_refused',String(e.statusCode));}
   }else note('report_candidate',candidate.category);
  }else if(candidate.category==='none'&&text.trim()&&config.visual&&visual.complete&&event.type==='post.created'&&config.comments&&clock()-state.lastComment>6*3600000&&parseInt(digest(post.uuid).slice(0,4),16)%100===0){
   // Sparse opt-in interactions only; reserve frequency before network action.
   const suggestion=await ai.ask({mode:'comment',text});
   const comment=suggestion?.status==='ok'?publicComment(suggestion.text):null;
   if(comment&&!stopped){
    await state.reserveComment(clock());
    try{await client.official.interactions.comment(post.uuid,comment,{idempotencyKey:actionKey('comment:'+post.uuid),signal});note('public_comment_sent');}
    catch(e){if(![403,404,409].includes(e.statusCode))throw e;note('public_comment_refused',String(e.statusCode));}
   }
  }
  if(!stopped){await state.mark(revision);await state.mark(id);}
 }
 async function scanOnce(){
  if(stopped||scanBusy||!config.scan)return;
  scanBusy=true;
  try{
   const page=await client.official.events.poll({cursor:state.cursor||undefined,signal});
   if(!page||!Array.isArray(page.items)||page.items.length>100||typeof page.next_cursor!=='string'||!/^\d+:\d+$/.test(page.next_cursor))throw new Error('invalid_event_page');
   for(const event of page.items){if(stopped)return;await processPost(event);}
   if(!stopped)await state.advance(page.next_cursor);
  }finally{scanBusy=false;}
 }
 async function scanLoop(){
  let delay=15000;
  try{if(ready)await scanOnce();}catch(e){if(!stopped){note('scan_paused',String(e.statusCode||'unavailable'));delay=60000;}}
  if(!stopped)schedule(scanLoop,delay);
 }
 async function heartbeat(){
  if(stopped||heartbeatBusy)return;
  heartbeatBusy=true;
  for(const [id,entry] of histories)if(clock()-entry.at>=15*60000)histories.delete(id);
  try{if(ready)await client.official.presence.heartbeat({signal});}
  catch(e){if(!stopped)note('heartbeat_unavailable',String(e.statusCode||'network'));}
  finally{heartbeatBusy=false;if(!stopped)schedule(heartbeat,20000);}
 }
 function start(){
  client.onReady(()=>{ready=true;note('connected');});
  client.onDisconnect?.(()=>{ready=false;note('disconnected');});
  client.onError(e=>{ready=false;note('sdk_error',String(e.statusCode||'network'));});
  client.onCommand('faq',(args,ctx)=>{return handle(ctx,(args[0]?.toLowerCase()==='ia'?args.slice(1):args).join(' '),'faq');});
  client.onCommand('guarana',(args,ctx)=>handle(ctx,args.join(' '),'chat'));
  client.onCommand('novidades',(_args,ctx)=>handle(ctx,'novidades do ita','faq'));
  client.onCommand('comandos',(_args,ctx)=>handle(ctx,'','ajuda'));
  for(const command of Object.keys(FUN_PROMPTS))client.onCommand(command,(args,ctx)=>{
   if(args.length)return handle(ctx,'ajuda','faq');
   return handle(ctx,command,'fun_ai');
  });
  for(const command of COMMANDS)client.onCommand(command,(args,ctx)=>handle(ctx,args.join(' '),command));
  client.onMessage(ctx=>{
   const text=ctx.message?.body;
   if(ctx.isPrivate!==true||ctx.message?.is_private!==true||ctx.message?.sender_bot_uuid||ctx.message?.media||typeof text!=='string'||!text.trim()||text.trimStart().startsWith('/'))return;
   if(config.direct)return handle(ctx,text,'natural');
   if(support.get(digest(ctx.scope.id+':'+ctx.message.sender_uuid)))return handle(ctx,text,'faq');
  });
  client.run();
  schedule(heartbeat,1000);
  if(config.scan)schedule(scanLoop,2000);
 }
 async function close(){
  if(stopped)return;
  stopped=true;ready=false;controller.abort();
  for(const timer of timers)clearTimeout(timer);
  timers.clear();histories.clear();recent.clear();support.clear();supportChains.clear();client.close();ai.close();vision?.close();
  await Promise.allSettled([...inflight]);await state.chain;
 }
 return {start,close,scanOnce,processPost,respond,isReady:()=>ready&&!stopped};
}
module.exports={createBot,OFFICIAL_ID,safeText,publicComment,reportCandidate,sensitiveInput};
