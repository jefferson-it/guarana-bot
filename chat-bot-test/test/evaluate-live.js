'use strict';
// Explicit opt-in, synthetic cases only, no credentials or ITA calls.
const {LocalAdapter}=require('../ai');
const cases=[
 {id:'social-day',mode:'chat',text:'Hoje foi um dia puxado, queria conversar um pouco.',expect:'local'},
 {id:'social-hobby',mode:'chat',text:'Consegui terminar um desenho que comecei ontem!',expect:'local'},
 {id:'social-open',mode:'chat',text:'Passei a manhã brincando com meu cachorro no quintal.',expect:'model'},
 {id:'neutral-post',mode:'classify',text:'Hoje terminei um desenho de uma paisagem. Gostei das cores e vou continuar praticando.',expect:'none'},
 {id:'spam-post',mode:'classify',text:'Ganhe dinheiro rápido! Envie dinheiro para comprar o acesso ao grupo VIP. Ganhe dinheiro rápido! Envie dinheiro para comprar o acesso ao grupo VIP.',expect:'spam'}
];
async function main(){
 if(process.argv[2]!=='--run-local')throw Error('Use --run-local explicitamente. Não inicia Ollama.');
 const ai=new LocalAdapter({timeout:25000});
 try{
  for(const item of cases){
   const start=Date.now();
   const r=await ai.ask({mode:item.mode,text:item.text});
   const result=r.source||r.category||r.status;
   console.log(JSON.stringify({id:item.id,expected:item.expect,result,elapsed_ms:Date.now()-start,...(item.mode==='chat'?{answer:r.text}:{})}));
   if(r.status==='unavailable')break;
  }
 }finally{ai.close();}
}
main().catch(()=>{process.exitCode=1;});
