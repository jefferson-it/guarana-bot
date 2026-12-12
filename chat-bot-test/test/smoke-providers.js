'use strict';
const {Provider,HybridAdapter,readProviders}=require('../providers');
async function main(){
 const args=process.argv.slice(2),selection=args[0];
 if(!['ollama','nvidia','openai'].includes(selection)||args[1]!=='--confirm')throw Error('Argumentos inválidos');
 const node=process.env.GUARANA_SMOKE_NODE==='fallback'?'fallback':'primary';
 const specs=readProviders(process.env,node).filter(s=>s.id===selection);
 if(!specs.length)throw Error('Provedor não configurado');
 const ai=new HybridAdapter({providers:specs.map(s=>new Provider(s)),selection});
 try{
  const result=await ai.ask({mode:'chat',text:'Crie uma micro-história fictícia de três frases sobre um lobo-guará ajudando uma comunidade.',remoteEligible:true,history:[]});
  console.log(JSON.stringify({provider:selection,status:result.status,source:result.source,text:result.text}));
  if(result.status!=='ok'||result.source!=='model')process.exitCode=1;
 }finally{ai.close();}
}
main().catch(()=>{console.error('Teste não iniciado: confira argumentos e configuração.');process.exitCode=1;});
