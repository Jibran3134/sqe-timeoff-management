'use strict';
const load=require('./load-unit.cjs');
const DataTypes=require('sequelize');
module.exports=function unitModel(name,substitutes={}){
  const scopes={},associations=[];
  const sequelize={models:{},define(modelName,attributes,options){
    const model={name:modelName,attributes,options,scopes,associations,
      addScope:(name,value)=>{scopes[name]=value;},
      build(values={}){
        const data={},instance={...options.instanceMethods,sequelize,Model:model,
          getDataValue:key=>data[key],setDataValue:(key,value)=>{data[key]=value;},
          get:key=>instance[key],set:(key,value)=>{instance[key]=value;return instance;}};
        for(const [key,attribute] of Object.entries(attributes)){
          Object.defineProperty(instance,key,{enumerable:true,configurable:true,
            get:()=>attribute.get?attribute.get.call(instance):data[key],
            set:value=>attribute.set?attribute.set.call(instance,value):(data[key]=value)});
          if(attribute.defaultValue!==undefined)data[key]=typeof attribute.defaultValue==='function'?attribute.defaultValue():attribute.defaultValue;
        }
        Object.assign(instance,values);return instance;
      },...options.classMethods};
    for(const kind of ['belongsTo','hasMany','belongsToMany','hasOne'])model[kind]=(...args)=>associations.push({kind,args});
    sequelize.models[modelName]=model;return model;
  }};
  const model=load('lib/model/db/'+name+'.js',substitutes)(sequelize,DataTypes);
  return {model,sequelize,build:values=>model.build(values)};
};
