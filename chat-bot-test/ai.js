'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const worker=path.join(__dirname,'worker.py');
class LocalAdapter {
 constructor({timeout=15000,python=process.env.GUARANA_PYTHON||'python3',modelURL='http://127.0.0.1:11435/api/chat'}={}){if(!['http://127.0.0.1:11435/api/chat','http://ollama:11434/api/chat'].includes(modelURL))throw Error('Endpoint de IA não autorizado.');this.timeout=timeout;this.python=python;this.modelURL=modelURL;this.active=null;this.closed=false;}
 ask(input,{onInference}={}){
  if(this.closed||this.active)return Promise.resolve({status:'unavailable'});
  return new Promise(resolve=>{
   let done=false,output='',timer,notice='',announced=false,activity=Promise.resolve();
   // Deliberately do not inherit ITA credentials, proxy settings or shell environment.
   const child=spawn(this.python,['-I',worker],{cwd:__dirname,env:{PATH:'/usr/local/bin:/usr/bin:/bin',LANG:'C.UTF-8',PYTHONIOENCODING:'utf-8',GUARANA_AI_URL:this.modelURL},stdio:['pipe','pipe',onInference?'pipe':'ignore'],shell:false});
   this.active=child;
   const finish=value=>{if(done)return;done=true;clearTimeout(timer);if(this.active===child)this.active=null;activity.then(()=>resolve(value),()=>resolve(value));};
   timer=setTimeout(()=>{child.kill('SIGKILL');finish({status:'unavailable'});},this.timeout);
   if(onInference){child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{if(announced||done)return;notice=(notice+chunk).slice(-256);if(notice.includes('GUARANA_INFERENCE\n')){announced=true;activity=Promise.resolve().then(onInference).catch(()=>{});}});}
   child.stdout.setEncoding('utf8');
   child.stdout.on('data',s=>{output+=s;if(output.length>32000){child.kill('SIGKILL');finish({status:'unavailable'});}});
   child.on('error',()=>finish({status:'unavailable'}));
   child.on('close',code=>{try{if(code!==0)throw Error();const v=JSON.parse(output);finish(v&&typeof v==='object'?v:{status:'unavailable'});}catch{finish({status:'unavailable'});}});
   child.stdin.on('error',()=>finish({status:'unavailable'}));
   child.stdin.end(JSON.stringify(input));
  });
 }
 close(){this.closed=true;if(this.active)this.active.kill('SIGKILL');}
}
module.exports={LocalAdapter};
