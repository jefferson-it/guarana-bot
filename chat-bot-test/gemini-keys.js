'use strict';
function readGeminiKeys(env=process.env) {
 const keys=['GEMINI_API_KEY','GEMINI_API_KEY_2','GEMINI_API_KEY_3'].map(name=>String(env[name]||'').trim()).filter(Boolean);
 if(keys.some(key=>/\s/.test(key)))throw Error('Chave Gemini inválida');
 return [...new Set(keys)];
}
// Rotate only for availability, never to circumvent a provider limit or safety refusal.
function createGeminiRequester(keys,generate) {
 let cursor=0;
 const invalid=new Set();
 return async payload=>{
  for(let i=0;i<keys.length;i++){
   const index=cursor++%keys.length;
   if(invalid.has(index))continue;
   try{return await generate({...payload,key:keys[index]});}
   catch(e){
    if(/^Gemini HTTP 401$/.test(e.message||'')){invalid.add(index);continue;}
    throw e;
   }
  }
  throw Error('Gemini HTTP 403');
 };
}
module.exports={readGeminiKeys,createGeminiRequester};
