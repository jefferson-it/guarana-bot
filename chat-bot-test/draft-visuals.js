 'use strict';
const MAX_BYTES=8*1024*1024;
const MAX_JSON=12*1024*1024;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function visualParts(items){
 if(!Array.isArray(items)||items.length>4)throw Error('invalid_media');
 let total=0,video=false;
 return items.map(item=>{
  const mimeType=item?.mime_type,data=item?.data;
  if(!['image/jpeg','image/png','image/webp','video/mp4'].includes(mimeType)||typeof data!=='string'||!data.length||data.length>MAX_JSON||! /^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length%4!==0)throw Error('invalid_media');
  const bytes=Buffer.byteLength(data,'base64');
  total+=bytes;video||=mimeType==='video/mp4';
  if(total>MAX_BYTES||(video&&items.length!==1)||(mimeType.startsWith('image/')&&bytes>2*1024*1024))throw Error('media_limit');
  return {inlineData:{mimeType,data}};
 });
}
async function fetchDraftVisuals({base,key,job,fetchImpl=fetch}){
 if(!UUID.test(job?.uuid||'')||!UUID.test(job?.lease||''))throw Error('invalid_lease');
 const root=new URL(base);
 if(!(['http:','https:'].includes(root.protocol)&&root.pathname==='/api/bot/v1/'&&!root.username&&!root.password&&!root.search&&!root.hash))throw Error('invalid_base');
 const url=new URL('official/comment-drafts/'+job.uuid+'/media',root);
 const res=await fetchImpl(url,{headers:{Authorization:'Bearer '+key,'X-ITA-Draft-Lease':job.lease},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error('media_http_'+res.status);
 if(Number(res.headers.get('content-length')||0)>MAX_JSON)throw Error('media_limit');
 const chunks=[];let total=0;
 for await(const chunk of res.body){total+=chunk.length;if(total>MAX_JSON)throw Error('media_limit');chunks.push(Buffer.from(chunk));}
 return visualParts(JSON.parse(Buffer.concat(chunks).toString('utf8')).items);
}
module.exports={fetchDraftVisuals,visualParts};

