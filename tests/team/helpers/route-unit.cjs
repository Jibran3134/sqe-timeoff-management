'use strict';
const load=require('./load-unit.cjs');
const moment=require('moment');
module.exports={
  load(file,stubs={},factoryArgs){
    const result=load(file,{'lib/model/db/index.js':{},...stubs});
    return factoryArgs?result(...factoryArgs):result;
  },
  async invoke(router,method,path,{user,body={},query={},params={},model={},sessionData={},...extras}={}){
    const handlers=router.stack.filter(layer=>layer.route&&String(layer.route.path)===String(path)&&layer.route.methods[method==='all'?'_all':method]);
    if(handlers.length!==1)throw new Error('Expected exactly one handler for '+method+' '+path);
    const errors=[],messages=[],responses=[],attachments=[];
    let finish,fail;const done=new Promise((resolve,reject)=>{finish=resolve;fail=reject;});
    const timer=setTimeout(()=>fail(new Error('Controller did not complete: '+method+' '+path)),2500);
    // Controller-only fixtures substitute the separately tested CSRF middleware.
    const req={user,body,query,params,assertMultipartCsrf:()=>{},app:{get:()=>model},session:{regenerate:done=>done(),...sessionData,flash_error:v=>errors.push(v),flash_message:v=>messages.push(v),flash_has_errors:()=>errors.length>0,keep_old:()=>{}},...extras};
    const res={locals:{custom_java_script:[],custom_css:[],url_to_the_site_root:'/'},
      status(code){res.statusCode=code;return res;},attachment:name=>attachments.push(name)};
    for(const kind of ['render','send','json','redirect_with_session'])res[kind]=(...args)=>{responses.push({kind,args});finish();return res;};
    const next=error=>{if(error)fail(error);else {responses.push({kind:'next',args:[]});finish();}};
    try{
      const result=handlers[0].route.stack.at(-1).handle(req,res,next);
      if(result?.catch)result.catch(fail);
      await done;await new Promise(setImmediate);
      return {req,res,errors,messages,responses,attachments,reply:responses[0]};
    }finally{clearTimeout(timer);}
  }
};
