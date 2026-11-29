'use strict';
const {csrfSync}=require('csrf-sync');
const protection=csrfSync({getTokenFromRequest:req=>
  req.is('application/x-www-form-urlencoded')||req.is('multipart/form-data')
    ? req.body._csrf : req.get('x-csrf-token')});
const publicForms=new Set(['/login','/register','/forgot-password','/reset-password']);
function assertMultipartCsrf(req,fields){
  const submitted=fields._csrf;
  const token=Array.isArray(submitted)?submitted[0]:submitted;
  const check={session:req.session,body:{_csrf:token},is:()=>true};
  if(!protection.isRequestValid(check))throw protection.invalidCsrfTokenError;
}
function csrfProtection(req,res,next){
  if(req.path.startsWith('/integration/v1/')||req.path.startsWith('/feed/'))return next();
  // Anonymous protected requests still reach the authentication redirect. Public
  // login/register/reset writes and every authenticated unsafe action require CSRF.
  const formPath=req.path.endsWith('/')?req.path.slice(0,-1):req.path;
  if(!req.user&&!publicForms.has(formPath)&&!['GET','HEAD','OPTIONS'].includes(req.method))return next();
  res.locals.csrf_token=protection.generateToken(req);
  if(req.path==='/users/import/'&&req.is('multipart/form-data')){
    req.assertMultipartCsrf=fields=>assertMultipartCsrf(req,fields);
    return next(); // checked after bounded multipart parsing, before any import
  }
  return protection.csrfSynchronisedProtection(req,res,next);
}
module.exports=csrfProtection;
