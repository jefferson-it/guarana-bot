'use strict';
// Private developer-only experiment. Do not send live chat text, identifiers or
// conversation history to Gemini. Only fixed prompts and synthetic fixtures.
const {generate}=require('./gemini-lab');
// A fixed fixture makes it possible to test a post and its mentions without
// transmitting user-authored text or identifiers to the free API.
const POST_FIXTURE=Object.freeze({title:'Guaraná Dev — comunidade RPG',body:'Estou criando uma comunidade fictícia de RPG sobre exploradores de florestas mágicas.'});
const socialPrompts=Object.freeze({
 checkin:'A pessoa cumprimentou você e perguntou como você está. Responda diretamente de forma natural como Guaraná e pergunte como ela está, em uma frase.',
 acknowledgement:'A pessoa acabou de responder ou reagir brevemente. Continue o papo de maneira leve, sem repetir saudação nem inventar o que ela disse.',
 clarify:'Você não conseguiu identificar o assunto da mensagem. Peça um pouco mais de contexto de forma simpática e natural, sem mencionar FAQ nem inventar o que foi dito.',
 reciprocal:'A pessoa disse que está bem e perguntou como você está. Responda diretamente e de maneira natural como Guaraná, em uma frase. Não repita a saudação inicial nem pergunte se ela está bem de novo; puxe uma conversa leve.',
 greeting:'Responda a um cumprimento casual como Guaraná, de maneira simpática e natural, em uma frase.',
 thanks:'Responda gentilmente a um agradecimento como Guaraná, em uma frase.',
 encouragement:'Responda com uma mensagem breve, gentil e acolhedora a alguém que teve um dia difícil. Não diagnostique, não faça promessas e não finja ser humano.',
 farewell:'Despeça-se de forma simpática como Guaraná, em uma frase.',
 apology:'Aceite um pedido de desculpas de maneira respeitosa, em uma frase.',
 identity:'Apresente-se em PRIMEIRA PESSOA, começando com Sou o Guaraná ou Eu sou o Guaraná. Você é o lobo-guará, mascote e bot oficial do ITA, não um atendente humano. Explique brevemente que ajuda com dúvidas e novidades. Nunca fale de si na terceira pessoa (Guaraná é, ele, seu perfil). Não invente informações.'
});
function isFixture(job){
 const p=job?.post;
 return p?.title===POST_FIXTURE.title&&p.body===POST_FIXTURE.body&&(!p.summary||p.summary===POST_FIXTURE.body)&&!job.instruction&&(!job.mention||['@guarana','@guaraná','oi','oi guaraná'].includes(job.mention.trim().toLowerCase()))&&(!p.type||p.type==='blog');
}
const prompts=Object.freeze({
 piada:'Crie uma piada curta, original e apropriada para todas as idades sobre um lobo-guará e tecnologia.',
 historia:'Crie uma micro-história fictícia de três frases sobre um lobo-guará ajudando uma comunidade.'
});
function createDevGeminiPool(base,{key,keys=key?[key]:[],clock=Date.now,generateImpl=generate,log=()=>{},limit=15}={}){
 if(!keys.length)throw Error('Chave Gemini ausente');
 const requestGemini=require('./gemini-keys').createGeminiRequester(keys,generateImpl);
 let used=0,day='',paused=false,active=false;
 async function request(question,event){
  const date=new Date(clock()).toISOString().slice(0,10);
  if(date!==day){day=date;used=0;paused=false;}
  if(paused||active||used>=limit)return null;
  active=true;used++;
  try{
   const answer=await requestGemini({contents:[{role:'user',parts:[{text:question}]}]});
   log(event);return answer;
  }catch(e){
   if(/HTTP (401|403|429)/.test(e.message))paused=true;
   const code=/^Gemini HTTP (\d{3})$/.exec(e.message)?.[1];
   log('gemini_dev_unavailable',code?Number(code):undefined);return null;
  }finally{active=false;}
 }
 return {
  select:data=>base.select(data),
  async social(intent){
   if(!Object.hasOwn(socialPrompts,intent))return null;
   const answer=await request(socialPrompts[intent],'gemini_dev_social');
   if(intent==='identity'&&typeof answer==='string'){
    const normalized=answer.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[*_]/g,'').trim();
    // Reject a third-person or incomplete introduction; the executor has
    // an authoritative first-person local response for the same intent.
    if(!/^(?:eu )?sou (?:o )?guarana\b/.test(normalized)||!/\bmascote\b/.test(normalized)||!/\bbot\b/.test(normalized)||!/\bita\b/.test(normalized)||/\b(?:guarana e|ele|seu perfil)\b/.test(normalized))return null;
   }
   return answer;
  },
  async fun(intent){
   if(!Object.hasOwn(prompts,intent))return null;
   return request(prompts[intent],'gemini_dev_fun');
  },
  comment:job=>isFixture(job)?base.comment(job, payload=>request(payload.messages.map(m=>m.content).join('\n'),'gemini_dev_comment')):base.comment(job),
  close:()=>base.close()
 };
}
module.exports={createDevGeminiPool,POST_FIXTURE};
