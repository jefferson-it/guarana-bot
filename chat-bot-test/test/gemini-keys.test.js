'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readGeminiKeys,createGeminiRequester}=require('../gemini-keys');
test('up to three distinct configured keys',()=>{
 assert.deepEqual(readGeminiKeys({GEMINI_API_KEY:'a',GEMINI_API_KEY_2:'b',GEMINI_API_KEY_3:'a',GEMINI_API_KEY_4:'c'}),['a','b']);
 assert.throws(()=>readGeminiKeys({GEMINI_API_KEY:'a b'}));
});
test('rotates credentials and isolates invalid authentication',async()=>{
 const calls=[];
 const req=createGeminiRequester(['a','b','c'],async({key})=>{calls.push(key);if(key==='a')throw Error('Gemini HTTP 401');return key});
 assert.equal(await req({}),'b');assert.equal(await req({}),'c');assert.equal(await req({}),'b');
 assert.deepEqual(calls,['a','b','c','b']);
});
test('never rotates on provider quota, permission refusal or safety rejection',async()=>{
 for(const message of ['Gemini HTTP 429','Gemini HTTP 403','Gemini não retornou texto']){
  let calls=0;const req=createGeminiRequester(['a','b','c'],async()=>{calls++;throw Error(message)});
  await assert.rejects(req({}),{message});assert.equal(calls,1);
 }
});
