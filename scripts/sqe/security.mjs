import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import http from 'node:http';
const output=process.env.SQE_SECURITY_OUTPUT||'evidence/runs/security';fs.mkdirSync(output,{recursive:true});
const proxy=process.env.SQE_ZAP_PROXY||'http://127.0.0.1:8090';
if(!['127.0.0.1','localhost'].includes(new URL(proxy).hostname))throw new Error('Assessment proxy must be local');
const apiCalls=[];
async function zapResponse(endpoint,params={}){
  apiCalls.push(endpoint);
  const url=new URL(endpoint,proxy);url.search=new URLSearchParams(params);
  return new Promise((resolve,reject)=>{
    const request=http.get(url,{headers:{Host:'zap'}},incoming=>{
      const chunks=[];incoming.on('data',v=>chunks.push(v));incoming.on('end',()=>resolve({status:incoming.statusCode,text:Buffer.concat(chunks).toString()}));
    });request.on('error',reject);request.setTimeout(10000,()=>request.destroy(new Error('ZAP API timeout')));
  });
}
async function zap(component,kind,action,params={}){
  const response=await zapResponse(`/JSON/${component}/${kind}/${action}/`,params);
  if(response.status!==200)throw new Error('ZAP API '+response.status);const body=JSON.parse(response.text);
  if(body.code)throw new Error(JSON.stringify(body));return body;
}
async function main(){
  let ready=false;
  for(let attempt=0;attempt<180;attempt++){
    try{await zap('core','view','version');ready=true;break;}catch{await new Promise(r=>setTimeout(r,1000));}
  }
  if(!ready)throw new Error('ZAP did not become ready; passive assessment not run');
  await zap('core','action','setMode',{mode:'safe'});
  const contextName='SQE-local-'+Date.now();
  await zap('context','action','newContext',{contextName});
  await zap('context','action','includeInContext',{contextName,regex:'^http://host\\.docker\\.internal:[0-9]+/.*'});
  await zap('context','action','setContextInScope',{contextName,booleanInScope:'true'});
  await zap('pscan','action','setScanOnlyInScope',{onlyInScope:'true'});
  await zap('pscan','action','setEnabled',{enabled:'true'});
  const mode=await zap('core','view','mode');
  if(mode.mode!=='safe')throw new Error('ZAP must be in safe mode before workflow traffic');
  fs.writeFileSync(output+'/mode.json',JSON.stringify(mode,null,2));
  const run=await new Promise((resolve,reject)=>{
    const selection=process.env.SQE_SECURITY_ALL_BROWSER_TESTS==='1'?[]:
      ['tests/team/e2e/workflows.spec.cjs','tests/team/e2e/defensive-security.spec.cjs'];
    const child=spawn(process.execPath,['node_modules/playwright/cli.js','test',...selection,'--project=chromium'],{
      env:{...process.env,SQE_ZAP_PROXY:proxy,SQE_SECURITY_OUTPUT:output,
        SQE_PLAYWRIGHT_JSON_OUTPUT:output+'/playwright-results.json'},windowsHide:true});const out=[],err=[];
    child.stdout.on('data',v=>out.push(v));child.stderr.on('data',v=>err.push(v));child.on('error',reject);
    child.on('close',code=>resolve({code,stdout:Buffer.concat(out).toString(),stderr:Buffer.concat(err).toString()}));
  });
  fs.writeFileSync(output+'/proxied-browser.log',run.stdout+'\n'+run.stderr);
  let pending;
  for(let i=0;i<120;i++){
    pending=await zap('pscan','view','recordsToScan');if(Number(pending.recordsToScan)===0)break;
    await new Promise(r=>setTimeout(r,500));
  }
  const alerts=await zap('core','view','alerts',{start:'0',count:'10000'});
  const urls=await zap('core','view','urls');
  fs.writeFileSync(output+'/zap-alerts.json',JSON.stringify(alerts,null,2));
  fs.writeFileSync(output+'/zap-urls.json',JSON.stringify(urls,null,2));
  fs.writeFileSync(output+'/zap-passive-queue.json',JSON.stringify(pending,null,2));
  const html=await zapResponse('/OTHER/core/other/htmlreport/');
  if(html.status!==200||!html.text.toLowerCase().includes('<html'))throw new Error('ZAP HTML report not generated');
  fs.writeFileSync(output+'/zap-report.html',html.text);
  const active=await zap('ascan','view','scans'),spider=await zap('spider','view','scans');
  const scope=await zap('context','view','context',{contextName});
  fs.writeFileSync(output+'/scope-and-activity.json',JSON.stringify({scope,active,spider,apiCalls},null,2));
  if(active.scans.length||spider.scans.length)throw new Error('A dedicated passive-only proxy must have no active scans or spiders');
  for(const endpoint of ['/calendar/bookleave/','/requests/approve/','/requests/reject/']){
    if(!urls.urls.some(url=>url.includes('host.docker.internal')&&url.includes(endpoint)))
      throw new Error('ZAP did not observe required workflow '+endpoint);
  }
  if(Number(pending.recordsToScan)!==0)throw new Error('Passive scan queue did not finish');
  const npmCli=process.env.npm_execpath||path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  if(process.env.SQE_SKIP_SUPPLEMENTAL_NPM_AUDIT==='1'){
    fs.writeFileSync(output+'/summary.json',JSON.stringify({timestamp:new Date().toISOString(),zapMode:'safe',
      activeScanInvoked:false,spiderInvoked:false,scanOnlyInScope:true,proxiedBrowserExitCode:run.code,
      passiveAlerts:alerts.alerts.length,queueRemaining:Number(pending.recordsToScan),
      supplementalNpmAudit:'Not requested; OWASP Dependency-Check is assessed separately'},null,2));
    if(run.code!==0)process.exitCode=1;return;
  }
  const audit=spawnSync(process.execPath,[npmCli,'audit','--json','--offline=false'],{encoding:'utf8',windowsHide:true,maxBuffer:20*1024*1024});
  fs.writeFileSync(output+'/npm-audit.json',audit.stdout||'');fs.writeFileSync(output+'/npm-audit.stderr.log',audit.stderr||'');
  let auditData;try{auditData=JSON.parse(audit.stdout);}catch{throw new Error('Dependency audit did not produce valid JSON');}
  fs.writeFileSync(output+'/summary.json',JSON.stringify({timestamp:new Date().toISOString(),zapMode:'safe',
    activeScanInvoked:false,proxiedBrowserExitCode:run.code,passiveAlerts:alerts.alerts.length,
    dependencyAuditExitCode:audit.status,auditMetadata:auditData.metadata},null,2));
  if(run.code!==0)process.exitCode=1;
}
main().catch(error=>{console.error(error);fs.writeFileSync(output+'/error.json',JSON.stringify({error:error.stack},null,2));process.exitCode=1;});
