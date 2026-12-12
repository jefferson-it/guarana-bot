'use strict';
const {execFile}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs/promises');
async function readHostStatus(file,now=Date.now()){
 try{const data=JSON.parse(await fs.readFile(file,'utf8'));return data.allowed===true&&['normal','eco'].includes(data.profile)&&Number.isFinite(data.at)&&data.at<=now+1000&&now-data.at<=20000;}catch{return false;}
}
class ResourceGate{
 constructor({clock=()=>Date.now(),probe}={}){
  this.clock=clock;this.probe=probe||(process.env.GUARANA_RESOURCE_STATUS?()=>readHostStatus(process.env.GUARANA_RESOURCE_STATUS,this.clock()):()=>new Promise(resolve=>execFile('python3',['-I',path.join(__dirname,'resource-check.py')],{timeout:5000,maxBuffer:4096,env:{PATH:'/usr/local/bin:/usr/bin:/bin',LANG:'C.UTF-8'}},(err,stdout)=>{try{resolve(!err&&JSON.parse(stdout).allowed===true);}catch{resolve(false);}})));
  this.last=0;this.allowedValue=false;this.pending=null;this.held=false;
 }
 async allowed(){
  if(this.last&&this.clock()-this.last<5000)return this.allowedValue;
  if(!this.pending)this.pending=Promise.resolve().then(()=>this.probe()).then(v=>{this.allowedValue=v===true;this.last=this.clock();return this.allowedValue;},()=>{this.allowedValue=false;this.last=this.clock();return false;}).finally(()=>{this.pending=null;});
  return this.pending;
 }
 async acquire(){
  if(!await this.allowed()||this.held)return null;
  this.held=true;let released=false;
  return ()=>{if(!released){released=true;this.held=false;}};
 }
}
module.exports={ResourceGate,readHostStatus};
