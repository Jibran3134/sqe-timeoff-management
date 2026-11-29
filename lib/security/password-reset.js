'use strict';
const crypto=require('node:crypto');
const developmentKey=crypto.randomBytes(48).toString('base64');
const ttl=15*60*1000;
function secret(){
  const configured=process.env.PASSWORD_RESET_SECRET||process.env.SESSION_SECRET;
  if(process.env.NODE_ENV==='production'&&!configured)throw new Error('Password reset requires a configured production secret');
  const value=configured||developmentKey;
  if(Buffer.byteLength(value)<32)throw new Error('Password reset secret must contain at least 32 bytes');
  return value;
}
function signature(payload,password){
  const key=crypto.createHmac('sha256',secret()).update(password).digest();
  return crypto.createHmac('sha256',key).update(payload).digest('hex');
}
function create(user){
  const payload=Buffer.from(JSON.stringify({v:1,email:user.email,expiresAt:Date.now()+ttl,nonce:crypto.randomBytes(24).toString('hex')})).toString('base64url');
  return payload+'.'+signature(payload,user.password);
}
function decode(token){
  if(typeof token!=='string'||token.length>4096)return;
  const match=/^([A-Za-z0-9_-]+)\.([a-f0-9]{64})$/.exec(token);
  if(!match)return;
  let data;
  try{data=JSON.parse(Buffer.from(match[1],'base64url').toString('utf8'));}catch{return;}
  if(!data||data.v!==1||typeof data.email!=='string'||!Number.isSafeInteger(data.expiresAt)||data.expiresAt<=Date.now()||!/^[a-f0-9]{48}$/.test(data.nonce))return;
  return {...data,payload:match[1],signature:match[2]};
}
function valid(data,user){
  return data.email===user.email&&crypto.timingSafeEqual(Buffer.from(data.signature,'hex'),Buffer.from(signature(data.payload,user.password),'hex'));
}
module.exports={create,decode,valid};
