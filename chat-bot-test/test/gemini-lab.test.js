'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {buildTurn,generate,MODEL}=require('../gemini-lab');
test('lab sends only fixed fictional questions and relevant official FAQ',()=>{
 const contents=buildTurn(3);
 const payload=JSON.parse(contents[0].parts[0].text);
 assert.equal(payload.officialFAQ.length,1);
 assert.match(payload.officialFAQ[0].question,/blog/i);
 assert.throws(()=>buildTurn('private chat'));
});
test('Gemini request has bounded output, no tools and preserves context',async()=>{
 const contents=buildTurn(0);
 const answer=await generate({key:'fake-key',contents,fetchImpl:async(url,opts)=>{
  assert.match(url,new RegExp(MODEL+':generateContent$'));
  assert.equal(opts.headers['x-goog-api-key'],'fake-key');
  const body=JSON.parse(opts.body);
  assert.deepEqual(body.contents,contents);
  assert.equal(body.tools,undefined);
  assert.equal(body.generationConfig.maxOutputTokens,512);
  return Response.json({candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Opa, meu parça!'}]}}]});
 }});
 assert.equal(answer,'Opa, meu parça!');
});
test('rate limit fails without retry',async()=>{
 let calls=0;
 await assert.rejects(generate({key:'fake-key',contents:buildTurn(0),fetchImpl:async()=>{calls++;return new Response('{}',{status:429});}}),/HTTP 429/);
 assert.equal(calls,1);
});
