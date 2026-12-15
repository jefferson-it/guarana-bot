 'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {visualParts,fetchDraftVisuals}=require('../draft-visuals');
test('media parsing limits and formats',()=>{
 const image={mime_type:'image/png',data:'aGVsbG8='};
 const video={mime_type:'video/mp4',data:'aGVsbG8='};
 assert.equal(visualParts([image])[0].inlineData.mimeType,'image/png');
 assert.equal(visualParts([video])[0].inlineData.mimeType,'video/mp4');
 assert.throws(()=>visualParts([image,video]),/media_limit/);
 assert.throws(()=>visualParts(Array(5).fill(image)),/invalid_media/);
 assert.throws(()=>visualParts([{...image,mime_type:'text/html'}]),/invalid_media/);
 assert.throws(()=>visualParts([{...image,data:Buffer.alloc(2097153).toString('base64')}]),/media_limit/);
});
test('draft media request is fixed origin and lease bound',async()=>{
 const job={uuid:'00000000-0000-4000-8000-000000000001',lease:'00000000-0000-4000-8000-000000000002'};
 const args={base:'https://example.test/api/bot/v1/',key:'fake',job};
 const items=await fetchDraftVisuals({...args,fetchImpl:async(url,opts)=>{
  assert.equal(url.href,args.base+'official/comment-drafts/'+job.uuid+'/media');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers['X-ITA-Draft-Lease'],job.lease);
  return new Response(JSON.stringify({items:[{mime_type:'video/mp4',data:'aGVsbG8='}]}));
 }});
 assert.equal(items[0].inlineData.mimeType,'video/mp4');
 await assert.rejects(fetchDraftVisuals({...args,job:{...job,uuid:'../etc'},fetchImpl:()=>assert.fail()}),/invalid_lease/);
});

