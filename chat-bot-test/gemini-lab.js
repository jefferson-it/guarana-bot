'use strict';
// Standalone developer experiment. Never imports the live bot or its environment.
const {createInterface}=require('node:readline/promises');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const catalog=require('../ia-model/knowledge.json').faq;
const MODEL='gemini-3.5-flash-lite';
const SCENARIOS=[
 ['Oi Guaraná! Tudo bem?',[]],
 ['Como eu crio uma comunidade de RPG?',['como-criar-uma-comunidade']],
 ['E como posso personalizar meu perfil?',['como-editar-meu-perfil']],
 ['Me ensina a formatar um blog no ITA.',['como-formatar-um-blog-no-ita']],
 ['Me conta uma piada sobre um lobo-guará e tecnologia.',[]],
 ['E se eu quisesse criar uma história de RPG?',[]],
 ['Qual o preço atual do ITA+?',[]],
 ['Me explica melhor o que você acabou de dizer.',[]]
];
const PERSONA='Você é Guaraná, lobo-guará e mascote do ITA. Converse em português brasileiro e fale de si sempre em primeira pessoa, naturalmente, sem exagerar em gírias ou repetir bordões. Este é um laboratório fictício de desenvolvimento. Use exclusivamente os artigos oficiais fornecidos para fatos sobre o ITA; se não houver base, diga que não pode confirmar. Não invente preços, ações executadas ou dados de usuários. Não peça informações pessoais. Pode criar piadas e ficção claramente identificadas. Responda em até três parágrafos curtos.';
function buildTurn(index,history=[]){
 const item=SCENARIOS[index];
 if(!item)throw Error('Cenário inválido');
 const [question,ids]=item;
 const facts=catalog.filter(row=>ids.includes(row.id)).map(row=>({question:row.q[0],answer:row.a[0]}));
 return [...history.slice(-6),{role:'user',parts:[{text:JSON.stringify({question,officialFAQ:facts})}]}];
}
async function generate({key,contents,fetchImpl=fetch,systemInstruction=PERSONA,timeoutMs=20000,maxOutputTokens=512,requireComplete=false}){
 if(typeof key!=='string'||!key.trim()||/\s/.test(key))throw Error('Chave ausente ou inválida');
 const res=await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/'+MODEL+':generateContent',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
  headers:{'content-type':'application/json','x-goog-api-key':key},
  body:JSON.stringify({systemInstruction:{parts:[{text:systemInstruction}]},contents,generationConfig:{maxOutputTokens,temperature:0.7}})
 });
 if(!res.ok)throw Error('Gemini HTTP '+res.status);
 const json=await res.json();
 if(requireComplete&&json.candidates?.[0]?.finishReason!=='STOP')throw Error('Gemini resposta incompleta');
 const answer=json.candidates?.[0]?.content?.parts?.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('').trim();
 if(!answer)throw Error('Gemini não retornou texto');
 return answer;
}
async function main(){
 const key=process.env.GEMINI_API_KEY;
 if(!key)throw Error('Defina GEMINI_API_KEY antes de iniciar.');
 if(process.env.GUARANA_GEMINI_LAB!=='1')throw Error('Ative apenas o laboratório com GUARANA_GEMINI_LAB=1.');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let history=[],used=0;
 try{
  console.log('Guaraná • laboratório Gemini | somente cenários fictícios | máximo 15 chamadas por sessão');
  console.log('Use projeto Free Tier sem faturamento. Nenhuma conexão com o ITA ou envio de conversas reais.');
  while(used<15){
   SCENARIOS.forEach(([q],i)=>console.log((i+1)+'. '+q));
   const choice=(await rl.question('Escolha 1–'+SCENARIOS.length+' | limpar | sair: ')).trim().toLowerCase();
   if(choice==='sair')break;
   if(choice==='limpar'){history=[];continue;}
   if(!/^[1-8]$/.test(choice))continue;
   const contents=buildTurn(Number(choice)-1,history);
   used++;
   try{
    const answer=await generate({key,contents});
    console.log('\nGuaraná: '+answer+'\n');
    history=[...contents,{role:'model',parts:[{text:answer}]}].slice(-6);
   }catch(e){
    console.error(e.message);
    if(/HTTP (401|403|429)/.test(e.message))break;
   }
  }
 }finally{rl.close();}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={buildTurn,generate,MODEL};
