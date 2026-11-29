'use strict';
const Module=require('node:module');
const path=require('node:path');
const root=path.resolve(__dirname,'../../..');
// Inject collaborators while loading the ORIGINAL CommonJS source. No source
// rewriting, generated substitute implementation or coverage-counter manipulation.
module.exports=function loadUnit(file,substitutes={}){
  const target=path.join(root,file), previous=require.cache[target], original=Module._load;
  const entries=new Map(Object.entries(substitutes).map(([name,value])=>[
    /^(lib|config|bin|t)\//.test(name)||name==='app.js'?path.join(root,name):name,value]));
  delete require.cache[target];
  try{
    Module._load=function(request,parent,...rest){
      const resolved=Module._resolveFilename(request,parent);
      if(entries.has(resolved))return entries.get(resolved);
      if(entries.has(request))return entries.get(request);
      return original.call(this,request,parent,...rest);
    };
    return require(target);
  }finally{
    Module._load=original;delete require.cache[target];
    if(previous)require.cache[target]=previous;
  }
};
