'use strict';
const path=require('node:path');
const {Client}=require('sdk-ita');
const {LocalAdapter}=require('./ai');
const {Provider,HybridAdapter,readProviders}=require('./providers');
const {GatewayClient,GatewayWorker}=require('./gateway-client');
const {ResourceGate}=require('./resource-gate');
const {VisionAdapter}=require('./vision');
const {State}=require('./state');
const {createBot,OFFICIAL_ID}=require('./bot');
function readConfig(env=process.env){
 const yes=k=>env[k]==='1';
 const base=env.ITA_BOT_BASE_URL||'http://127.0.0.1:3000/api/bot/v1/';
 const url=new URL(base);
 const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 if(!yes('GUARANA_ENABLE_LIVE'))throw Error('Execução real desativada. Utilize npm test; habilite explicitamente GUARANA_ENABLE_LIVE=1.');
 if(!loopback&&!(yes('GUARANA_ALLOW_PRODUCTION')&&url.origin==='https://api.itaapps.tech'&&url.pathname==='/api/bot/v1/'))throw Error('Destino não autorizado. Use backend de desenvolvimento ou habilitação explícita da API oficial.');
 if(!/^ita_bot_[a-f0-9]{64}$/.test(env.ITA_BOT_API_KEY||''))throw Error('Credencial do Guaraná ausente ou inválida.');
 const timeout=Number(env.GUARANA_AI_TIMEOUT_MS||15000);
 if(!Number.isInteger(timeout)||timeout<1000||timeout>60000)throw Error('Timeout inválido.');
 if((yes('GUARANA_ENABLE_REPORTS')||yes('GUARANA_ENABLE_PUBLIC_COMMENTS'))&&!yes('GUARANA_ENABLE_POST_SCAN'))throw Error('Ações públicas dependem do scanner habilitado.');
 if(yes('GUARANA_ENABLE_PUBLIC_COMMENTS')&&!yes('GUARANA_ENABLE_VISUAL_SCAN'))throw Error('Comentários espontâneos exigem verificação visual habilitada.');
 if(yes('GUARANA_ENABLE_VISUAL_SCAN')&&!yes('GUARANA_ENABLE_POST_SCAN'))throw Error('Análise visual exige scanner de posts.');
 if(yes('GUARANA_ENABLE_GORE')&&!yes('GUARANA_ENABLE_VISUAL_SCAN'))throw Error('Gore exige análise visual habilitada.');
 if(yes('GUARANA_ENABLE_VISUAL_REPORTS')&&!(yes('GUARANA_ENABLE_VISUAL_SCAN')&&yes('GUARANA_ENABLE_REPORTS')))throw Error('Denúncias visuais exigem scanner visual e autorização de denúncias.');
 const modelURL=env.GUARANA_AI_URL||'http://127.0.0.1:11435/api/chat';
 if(!['http://127.0.0.1:11435/api/chat','http://ollama:11434/api/chat'].includes(modelURL))throw Error('Endpoint da IA inválido.');
 return {base,key:env.ITA_BOT_API_KEY,modelURL,dir:path.resolve(env.GUARANA_STATE_DIR||path.join(__dirname,'state')),timeout,direct:env.GUARANA_ENABLE_DIRECT_CHAT!=='0',scan:yes('GUARANA_ENABLE_POST_SCAN'),reports:yes('GUARANA_ENABLE_REPORTS'),comments:yes('GUARANA_ENABLE_PUBLIC_COMMENTS'),readRoles:yes('GUARANA_ENABLE_ROLES'),visual:yes('GUARANA_ENABLE_VISUAL_SCAN'),gore:yes('GUARANA_ENABLE_GORE'),visualReports:yes('GUARANA_ENABLE_VISUAL_REPORTS'),visionPython:env.GUARANA_VISION_PYTHON||undefined};
}
function log(data){console.log(JSON.stringify({at:new Date().toISOString(),...data}));}
async function main(){
 const config=readConfig();
 if(process.env.GUARANA_LOCK_HELD!=='1')throw Error('Use npm start para obter a trava de instância.');
 const state=await new State(config.dir).load();
 let bot,gateway;
 try{
  const client=new Client({apiKey:config.key,baseURL:config.base,commandPrefix:'/',durableEvents:true,replaceConnection:false,retryStreamConflict:true});
  // Official UUID must be authenticated, not inferred from an environment flag.
  const identity=await client.me();
  if(identity.uuid!==OFFICIAL_ID)throw Error('Credencial não pertence ao Guaraná oficial.');
  delete config.key;
  const enabled=process.env.GUARANA_ENABLE_GATEWAY==='1';
  const hybrid=enabled||process.env.GUARANA_ENABLE_REMOTE==='1'||process.env.GUARANA_ENABLE_HYBRID==='1'||Boolean(process.env.GUARANA_RESOURCE_STATUS);
  const resources=new ResourceGate();
  const localGate=()=>resources.allowed();
  const selection=process.env.GUARANA_MODEL_SELECTION||'auto';
  if(!['auto','fast','quality','local','ollama','nvidia','openai'].includes(selection))throw Error('Seleção inválida');
  const gateClient=enabled?new GatewayClient({base:config.base,key:process.env.GUARANA_GATEWAY_API_KEY,node:'primary'}):null;
  const ai=hybrid?new HybridAdapter({providers:readProviders().map(s=>new Provider(s,{timeout:config.timeout,resourceGate:resources,reserve:gateClient?(p,n)=>gateClient.reserve(p,n):null})),timeout:config.timeout,modelURL:config.modelURL,selection,localGate}):new LocalAdapter({timeout:config.timeout,modelURL:config.modelURL});
  if(enabled){
   gateway=new GatewayWorker({client:gateClient,ai,slots:4,log,gate:()=>bot?.isReady()===true,delegate:true});
   config.gateway=true;config.direct=false;
  }
  bot=createBot({client,ai,vision:config.visual?new VisionAdapter({python:config.visionPython,gore:config.gore,gate:localGate,resourceGate:resources}):null,state,config,log});
  let closing=false;
  const stop=async()=>{if(closing)return;closing=true;if(gateway)await gateway.close();await bot.close();};
  process.once('SIGTERM',()=>void stop().catch(()=>{process.exitCode=1;}));
  process.once('SIGINT',()=>void stop().catch(()=>{process.exitCode=1;}));
  bot.start();
  if(gateway)void gateway.start();
 }catch(e){if(gateway)await gateway.close();if(bot)await bot.close();throw e;}
}
if(require.main===module)main().catch(e=>{console.error('Guaraná não iniciou:',e instanceof Error&&['BotError','TypeError'].includes(e.name)?e.name:'Verifique configuração, identidade e disponibilidade.');process.exitCode=1;});
module.exports={readConfig};
