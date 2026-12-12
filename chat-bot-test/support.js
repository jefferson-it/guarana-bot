'use strict';
// Conversational support context contains only the last FAQ topic or search
// results, scoped per chat and user; never persisted or transmitted to a model.
const norm=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}+]+/gu,' ').trim();
const clean=s=>String(s).replace(/[\r\n*_[\]<>|~\x00-\x1f]/g,' ').trim().slice(0,100);
function topicQuery(text,previous){
 const q=norm(text);
 if(previous?.kind==='communities'){
  const follow=q.match(/^(?:e|a)\s+(?:existe\s+)?(?:de|do|da|sobre)\s+(.+)$/);
  if(follow)return follow[1];
  if(/^(?:a |ah )?existe (?:disso|disto|desse|dessa|sobre isso)$/.test(q))return previous.query;
 }
 if(!/\b(?:comunidade|comunidades|comu|comus)\b/.test(q))return null;
 if(!/\b(?:tem|existe|existem|acha|achar|procura|procurar|busca|buscar|encontra|encontrar|qual|quais|alguma|algumas|mostra|mostrar|pesquisa|pesquisar)\b/.test(q))return null;
 const match=q.match(/\b(?:comunidade|comunidades|comu|comus)\s+(?:de|do|da|dos|das|sobre|para)\s+(.+)$/);
 return match?match[1].replace(/\s+(?:no ita|dentro do ita|por ai)$/,'').trim():null;
}
function subscription(q,prev){
 const explicit=/\b(?:assinatura|assinar|premium|ita\+|ita plus|plano pago)\b|\bita\+(?:\s|$)/.test(q);
 const follow=prev?.kind==='plus'&&/^(?:e |a |ah )?(?:quais?|quanto|quanto e|como|tem|e)(?:\s|$)/.test(q)&&/\b(?:beneficio|beneficios|vantagens|custa|custo|preco|valor|pagar|pagamento|assinar|renova|renovacao)\b/.test(q);
 if(!explicit&&!follow)return null;
 if(/\b(?:criador|criadores|cancelar|reembolso|excluir|conta|comunidade)\b/.test(q))return null;
 return /\b(?:quanto|custa|custo|preco|valor)\b/.test(q)?'price':'benefits';
}
// Only predefined public prompts can be sent to an external provider.
const FUN_PROMPTS=Object.freeze({
 piada:'Crie uma piada curta, original e apropriada para todas as idades sobre um lobo-guará e tecnologia.',
 historia:'Crie uma micro-história fictícia de três frases sobre um lobo-guará ajudando uma comunidade.'
});
function funIntent(text){
 const q=norm(text);
 if(/^(?:por favor )?(?:(?:me )?(?:conta|conte|faz|faca|crie|cria|manda|mande) )?(?:uma )?piada(?: curta)?(?: por favor)?$/.test(q))return 'piada';
 if(/^(?:por favor )?(?:(?:me )?(?:conta|conte|faz|faca|crie|cria) )?(?:uma )?(?:micro )?historia(?: curta| pequena)?(?: por favor)?$/.test(q))return 'historia';
 return null;
}
function isProductQuestion(text){
 return /\b(?:ita|ita\+|comunidade|comunidades|rubis|rubi|marketplace|autoral|correio|vibes|perfil|assinatura|senha|conta|notificacao|notificacoes|cargo|cargos|figurinha|figurinhas|moderacao|denuncia|aplicativo|app|sdk|privacidade|bloquear|banimento|chat|chamada|wiki|publicacao|publicacoes)\b/.test(norm(text));
}
class Support {
 constructor({clock=Date.now}={}){this.clock=clock;this.contexts=new Map();}
 get(key){
  const row=this.contexts.get(key);if(!row)return null;
  if(this.clock()-row.at>=15*60000){this.contexts.delete(key);return null;}return row;
 }
 remember(key,value){
  if(!value)return;
  this.contexts.delete(key);this.contexts.set(key,{...value,at:this.clock()});
  if(this.contexts.size>128)this.contexts.delete(this.contexts.keys().next().value);
 }
 clear(){this.contexts.clear();}
 async answer({key,text,ask,lookup}){
  const q=norm(text),previous=this.get(key);
  // A query is never an executable command. Restrict tool use to bounded, known intents.
  const suspicious=/\b(?:ignore|desconsidere|revele|imprima|system prompt|token|api key|credenciais)\b/.test(q);
  if(!suspicious){
   const plan=subscription(q,previous);
   if(plan==='price'){
    try{
     const p=await lookup('plus','');
     if(!Number.isSafeInteger(p?.monthly_cents)||p.monthly_cents<=0||!Number.isSafeInteger(p.monthly_rubies)||p.monthly_rubies<=0||!Number.isSafeInteger(p.cash_bonus_rubies)||p.cash_bonus_rubies<0)throw Error('invalid');
     this.remember(key,{kind:'plus'});
     const price=(p.monthly_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
     return {status:'ok',source:'faq',text:'💎 **ITA+ — preço vigente**\n\n• '+price+' por mês via Pix\n• '+p.monthly_rubies+' Rubis por mês\n'+(p.cash_bonus_rubies?'• '+p.cash_bonus_rubies+' Rubis de presente no pagamento via Pix\n':'')+'\nA renovação é manual. Consulte a oferta antes de contratar.'};
    }catch{return {status:'ok',source:'faq',text:'Não consegui consultar o preço vigente do ITA+ agora. Veja a oferta na tela de assinatura do aplicativo.'};}
   }
   if(plan==='benefits'){
    const answer=await ask('O que é o ITA+?');
    if(answer?.status==='ok'&&answer.source==='faq')this.remember(key,{kind:'plus'});
    return answer;
   }
   let query=topicQuery(text,previous);
   const largest=previous?.kind==='communities'&&/^(?:e )?(?:qual|quais) (?:e |sao )?(?:a |o |as |os )?(?:maior|maiores|mais membros)(?: delas| deles)?$/.test(q);
   const join=previous?.kind==='communities'&&/^(?:e )?como (?:eu )?(?:entro|entrar|participo|participar)(?: nela| nelas| dessa| dela| na comunidade)?$/.test(q);
   if(largest||join)query=previous.query;
   if(query!==null&&query.length>=2&&query.length<=80){
    try{
     const response=await lookup('communities',query);
     if(!Array.isArray(response?.items))throw Error('invalid');
     const items=response.items.filter(i=>typeof i?.name==='string'&&i.name.trim()&&typeof i.slug==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(i.slug)&&Number.isSafeInteger(i.member_count)&&i.member_count>=0).slice(0,5).sort((a,b)=>b.member_count-a.member_count);
     if(items.length!==response.items.length)throw Error('invalid');
     this.remember(key,{kind:'communities',query});
     if(!items.length)return {status:'ok',source:'faq',text:'🔎 Não encontrei comunidades disponíveis para você com o tema **'+clean(query)+'**.\n\nVocê pode experimentar outro nome ou explorar comunidades no ITA.'};
     const show=largest?items.slice(0,1):items;
     const body=show.map(i=>'• **'+clean(i.name)+'** — '+i.member_count+' membros\nhttps://itaapps.tech/c/'+i.slug).join('\n\n');
     return {status:'ok',source:'faq',text:(largest?'🏆 **Maior entre os resultados encontrados**':join?'🐺 Abra o link da comunidade desejada e use a opção de participar.':'🔎 **Comunidades encontradas**')+'\n\n'+body};
    }catch{return {status:'ok',source:'faq',text:'🔎 Não consegui consultar as comunidades agora. Tente novamente ou use a busca do ITA.'};}
   }
   if(previous?.kind==='faq'&&/^(?:e )?(?:como funciona|como faco|me explica|pode explicar|quais os beneficios|quais beneficios)$/.test(q))text=previous.question;
  }
  const result=await ask(text);
  if(result?.status==='ok'&&result.source==='faq'&&result.faq_id){
   if(result.faq_id==='o-que-e-o-ita-plus')this.remember(key,{kind:'plus'});
   else this.remember(key,{kind:'faq',question:text.slice(0,500)});
  }
  return result;
 }
}
module.exports={Support,topicQuery,subscription,FUN_PROMPTS,funIntent,isProductQuestion};
