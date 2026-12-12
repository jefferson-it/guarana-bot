'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const MAX=15*1024*1024;
class VisionAdapter {
 constructor({python=path.join(__dirname,'.vision-venv','bin','python'),timeout=12000,gore=false,gate=async()=>true,resourceGate=null}={}){
  this.python=python;this.timeout=timeout;this.gore=gore;this.gate=gate;this.resourceGate=resourceGate;this.active=null;this.closed=false;
 }
 async inspect(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>MAX)return Promise.resolve({status:'unsupported'});
  if(this.closed||this.active||!await this.gate())return {status:'unavailable'};
  if(this.closed||this.active)return {status:'unavailable'};
  const release=this.resourceGate?await this.resourceGate.acquire():()=>{};
  if(!release)return {status:"unavailable"};
  try{return await new Promise(resolve=>{
   const child=spawn(this.python,['-I',path.join(__dirname,'vision_worker.py')],{cwd:__dirname,shell:false,stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'1',MKL_NUM_THREADS:'1',NUMEXPR_NUM_THREADS:'1',GUARANA_ENABLE_GORE:this.gore?'1':'0'}});
   this.active=child;let done=false,output='',timer,monitor;
   const finish=result=>{if(done)return;done=true;clearTimeout(timer);clearInterval(monitor);if(this.active===child)this.active=null;resolve(result);};
   timer=setTimeout(()=>{child.kill('SIGKILL');finish({status:'unavailable'});},this.timeout);
   monitor=setInterval(()=>{void this.gate().then(ok=>{if(!ok&&!done){child.kill('SIGKILL');finish({status:'unavailable'});}}).catch(()=>{if(!done){child.kill('SIGKILL');finish({status:'unavailable'});}});},2000);
   child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{output+=s;if(output.length>4096){child.kill('SIGKILL');finish({status:'unavailable'});}});
   child.on('error',()=>finish({status:'unavailable'}));
   child.on('close',code=>{try{if(code!==0)throw Error();const v=JSON.parse(output);
    if(v.status==='unsupported')finish({status:'unsupported'});
    else if(v.status==='ok'&&typeof v.candidate==='boolean'&&Number.isFinite(v.score)&&v.score>=0&&v.score<=1){
     const findings=Array.isArray(v.findings)?v.findings.filter(x=>['sexual_content','violence'].includes(x.category)&&Number.isFinite(x.score)&&x.score>=0.85&&x.score<=1):[];
     if(this.gore&&(!Array.isArray(v.findings)||v.candidate!==Boolean(findings.length)||findings.length!==v.findings.length)){finish({status:'unavailable'});return;}
     finish({status:'ok',candidate:v.score>=0.85,score:v.score,...(this.gore?{findings}:{})});
    }
    else finish({status:'unavailable'});
   }catch{finish({status:'unavailable'});}});
   child.stdin.on('error',()=>finish({status:'unavailable'}));child.stdin.end(bytes);
  });}finally{release();}
 }
 close(){this.closed=true;if(this.active)this.active.kill('SIGKILL');}
}
module.exports={VisionAdapter,MAX};
