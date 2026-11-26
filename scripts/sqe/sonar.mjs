import fs from 'node:fs';
import crypto from 'node:crypto';
import {scan} from '@sonar/scan';
const host=process.env.SONAR_HOST_URL||'http://127.0.0.1:9000';
const output=process.env.SQE_SONAR_OUTPUT||'evidence/runs/static';fs.mkdirSync(output,{recursive:true});fs.mkdirSync('.sqe',{recursive:true});
let token=process.env.SONAR_TOKEN;
if(!token&&fs.existsSync('.sqe/sonar-auth.json'))token=JSON.parse(fs.readFileSync('.sqe/sonar-auth.json','utf8')).token;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(endpoint,params={},method='GET',authorization){
  const url=new URL(endpoint,host);
  if(method==='GET')url.search=new URLSearchParams(params);
  const response=await fetch(url,{method,headers:{Authorization:authorization||'Bearer '+token},
    body:method==='POST'?new URLSearchParams(params):undefined,signal:AbortSignal.timeout(15000)});
  const text=await response.text();
  let body;try{body=JSON.parse(text);}catch{body={text};}
  if(!response.ok)throw new Error(`Sonar ${endpoint}: ${response.status} ${JSON.stringify(body)}`);
  return body;
}
async function main(){
  let ready=false;
  for(let i=0;i<120;i++){
    try{const r=await fetch(new URL('/api/system/status',host));const b=await r.json();if(b.status==='UP'){ready=true;break;}}catch{}
    await sleep(1000);
  }
  if(!ready)throw new Error('SonarQube is not reachable/UP; analysis is not complete');
  if(!token){
    if(!['127.0.0.1','localhost'].includes(new URL(host).hostname))throw new Error('SONAR_TOKEN required for non-local service');
    const password='SQE-'+crypto.randomBytes(32).toString('hex')+'aA1!';
    const basic='Basic '+Buffer.from('admin:admin').toString('base64');
    await api('/api/users/change_password',{login:'admin',previousPassword:'admin',password},'POST',basic);
    const credentials='Basic '+Buffer.from('admin:'+password).toString('base64');
    const generated=await api('/api/user_tokens/generate',{name:'sqe-local-'+Date.now()},'POST',credentials);
    token=generated.token;
    fs.writeFileSync('.sqe/sonar-auth.json',JSON.stringify({token,password}));
  }
  try{await api('/api/projects/create',{project:'sqe-timeoff-management',name:'SQE TimeOff.Management'},'POST');}
  catch(error){if(!error.message.includes('already exists'))throw error;}
  // Apply an explicit full-project gate rather than rely on a new-code default
  // that might hide untested legacy business logic.
  const name='SQE full-server assurance';
  let gates=await api('/api/qualitygates/list');let gate=gates.qualitygates.find(g=>g.name===name);
  if(!gate){
    gate=await api('/api/qualitygates/create',{name},'POST');
    for(const condition of [{metric:'coverage',op:'LT',error:'100'},
      {metric:'branch_coverage',op:'LT',error:'100'}, {metric:'bugs',op:'GT',error:'0'},
      {metric:'vulnerabilities',op:'GT',error:'0'},{metric:'duplicated_lines_density',op:'GT',error:'3'}]){
      await api('/api/qualitygates/create_condition',{gateName:name,...condition},'POST');
    }
  }
  await api('/api/qualitygates/select',{projectKey:'sqe-timeoff-management',gateName:name},'POST');
  const lcov=fs.existsSync('coverage/unit/lcov.info')?'coverage/unit/lcov.info':'coverage/lcov.info';
  await scan({serverUrl:host,token,options:{'sonar.projectKey':'sqe-timeoff-management',
    'sonar.projectName':'SQE TimeOff.Management','sonar.sources':'lib,app.js,bin',
    'sonar.tests':'tests/team','sonar.javascript.lcov.reportPaths':lcov}});
  const taskText=fs.readFileSync('.scannerwork/report-task.txt','utf8');
  fs.writeFileSync(output+'/report-task.txt',taskText);
  const taskId=/ceTaskId=(.+)/.exec(taskText)?.[1].trim();
  if(!taskId)throw new Error('Scanner did not produce a compute-engine task ID');
  let task;
  for(let i=0;i<180;i++){
    task=(await api('/api/ce/task',{id:taskId})).task;
    if(['SUCCESS','FAILED','CANCELED'].includes(task.status))break;
    await sleep(1000);
  }
  fs.writeFileSync(output+'/compute-task.json',JSON.stringify(task,null,2));
  if(task.status!=='SUCCESS')throw new Error('Sonar compute task did not succeed: '+task.status);
  const metrics='ncloc,complexity,cognitive_complexity,duplicated_lines_density,code_smells,bugs,vulnerabilities,security_hotspots,coverage,line_coverage,branch_coverage,sqale_index,sqale_rating,reliability_rating,security_rating';
  const measures=await api('/api/measures/component',{component:'sqe-timeoff-management',metricKeys:metrics});
  const issues=await api('/api/issues/search',{componentKeys:'sqe-timeoff-management',ps:500});
  const quality=await api('/api/qualitygates/project_status',{analysisId:task.analysisId});
  const decision=await api('/api/measures/component',{component:'sqe-timeoff-management:lib/model/auto_approval.js',metricKeys:'complexity,functions'});
  fs.writeFileSync(output+'/auto-approval-complexity.json',JSON.stringify(decision,null,2));
  for(const [file,data]of Object.entries({'metrics.json':measures,'issues.json':issues,'quality-gate.json':quality}))
    fs.writeFileSync(output+'/'+file,JSON.stringify(data,null,2));
  console.log('Sonar quality gate: '+quality.projectStatus.status);
  if(quality.projectStatus.status!=='OK')process.exitCode=1;
}
main().catch(error=>{fs.writeFileSync(output+'/error.json',JSON.stringify({timestamp:new Date().toISOString(),error:error.stack},null,2));console.error(error.message);process.exitCode=1;});
