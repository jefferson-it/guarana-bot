'use strict';
const {Provider,HybridAdapter,readProviders}=require('./providers');
const {GatewayClient,GatewayWorker}=require('./gateway-client');
async function main(){
 if(process.env.GUARANA_ENABLE_LIVE!=='1'||process.env.GUARANA_ENABLE_GATEWAY!=='1')throw Error('Execução desativada');
 const base=process.env.ITA_BOT_BASE_URL||'http://127.0.0.1:3000/api/bot/v1/';
 if(new URL(base).hostname==='api.itaapps.tech'&&process.env.GUARANA_ALLOW_PRODUCTION!=='1')throw Error('Produção desativada');
 const client=new GatewayClient({base,key:process.env.GUARANA_GATEWAY_API_KEY,node:'fallback'});
 const ai=new HybridAdapter({providers:readProviders(process.env,'fallback').map(s=>new Provider(s,{reserve:(p,n)=>client.reserve(p,n)})),selection:process.env.GUARANA_MODEL_SELECTION||'auto'});
 const worker=new GatewayWorker({client,ai,slots:2,log:x=>console.log(JSON.stringify(x))});
 const stop=()=>void worker.close();process.once('SIGTERM',stop);process.once('SIGINT',stop);
 await worker.start();
}
if(require.main===module)main().catch(()=>{console.error('Fallback não iniciou. Confira configuração e permissões.');process.exitCode=1;});
