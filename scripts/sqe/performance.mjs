import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {provenance} from './provenance.mjs';
const require=createRequire(import.meta.url);
const {createHarness}=require('../../tests/team/helpers/harness.cjs');
const output=path.resolve('evidence/runs/performance');fs.mkdirSync(output,{recursive:true});
const runId=new Date().toISOString().replace(/[:.]/g,'-');
const seriesRoot=path.join(output,'series-'+runId);fs.mkdirSync(seriesRoot,{recursive:true});
const executionStatus=status=>fs.writeFileSync(path.join(output,'execution-status.json'),JSON.stringify({runId,status,completedRuns:results.length,timestamp:new Date().toISOString()},null,2));
const image=process.env.SQE_K6_IMAGE||'grafana/k6@sha256:3d8e5c7f1d53ec59408c2ffbd9943602a0985ffcbd4a2430ec00f3ffca89796e';
const results=[];let h;
process.on('uncaughtExceptionMonitor',error=>{
  fs.writeFileSync(path.join(seriesRoot,'fatal-application-error.json'),JSON.stringify({runId,error:error.stack,completedRuns:results.length},null,2));
  executionStatus('FATAL_APPLICATION_ERROR');
});
async function fixture(){
  await h.reset();
  for(let i=0;i<25;i++){
    const user=await h.db.User.create({email:`load${i}@team.test`,password:h.db.User.hashify_password(h.password),
      name:'Load',lastname:`User${String(i).padStart(2,'0')}`,activated:true,admin:false,auto_approve:false,
      start_date:'2025-01-01',companyId:h.users.admin.companyId,DepartmentId:h.department.id});
    for(let day=6;day<10;day++)await h.db.Leave.create({userId:user.id,approverId:h.users.supervisor.id,leaveTypeId:h.type.id,
      status:2,date_start:`2025-01-${String(day).padStart(2,'0')}`,date_end:`2025-01-${String(day).padStart(2,'0')}`,day_part_start:1,day_part_end:1});
    if(i<10)await h.db.Leave.create({userId:user.id,approverId:h.users.supervisor.id,leaveTypeId:h.type.id,
      status:1,date_start:'2026-12-07',date_end:'2026-12-07',day_part_start:1,day_part_end:1});
  }
}
async function main(){
  const metadata=provenance();
  fs.writeFileSync(path.join(seriesRoot,'provenance.json'),JSON.stringify(metadata,null,2));
  fs.writeFileSync(path.join(output,'provenance.json'),JSON.stringify(metadata,null,2));
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({runId,image,results:[]},null,2));
  executionStatus('RUNNING');
  process.env.SQE_NETWORK_BIND='1';h=await createHarness();
  for(const vus of [1,5])for(const repeat of [1,2]){
    await fixture();const id=`vu${vus}-run${repeat}`,dir=path.join(seriesRoot,id);fs.mkdirSync(dir,{recursive:true});
    const startedAt=new Date().toISOString();
    const hostUser=process.platform==='linux'?['--user',`${process.getuid()}:${process.getgid()}`]:[];
    const args=['run','--rm',...hostUser,'--name',`sqe-k6-${id}`,'--label','sqe.project=timeoff-assessment',
      '--env','K6_NO_USAGE_REPORT=true',
      '--add-host','host.docker.internal:host-gateway','--env',`VUS=${vus}`,
      '--env',`BASE_URL=http://host.docker.internal:${h.server.address().port}`,
      '--volume',`${path.resolve('performance/k6')}:/scripts:ro`,'--volume',`${dir}:/out`,
      image,'run','/scripts/leave-workload.js'];
    // Asynchronous spawn is required: a blocking call would freeze the local
    // application's event loop and manufacture load-test failures.
    const {spawn}=await import('node:child_process');
    const run=await new Promise((resolve,reject)=>{
      const process=spawn('docker',args,{windowsHide:true});const stdout=[],stderr=[];
      process.stdout.on('data',v=>stdout.push(v));process.stderr.on('data',v=>stderr.push(v));
      process.on('error',reject);process.on('close',code=>resolve({code,stdout:Buffer.concat(stdout).toString(),stderr:Buffer.concat(stderr).toString()}));
    });
    fs.writeFileSync(path.join(dir,'raw.log'),run.stdout+'\n'+run.stderr);
    const summary=JSON.parse(fs.readFileSync(path.join(dir,'summary.json'),'utf8'));
    const p95=summary.metrics.steady_request_duration?.values['p(95)'];
    const failRate=summary.metrics.steady_unexpected_failures?.values.rate;
    const count=summary.metrics.steady_requests?.values.count||0;
    const result={id,vus,repeat,sourceCommit:metadata.sourceCommit,rawDirectory:path.relative(process.cwd(),dir),startedAt,endedAt:new Date().toISOString(),durationSeconds:65,warmupSeconds:5,
      steadySeconds:60,p95Milliseconds:p95,requestsPerSecond:count/60,unexpectedFailurePercent:failRate*100,
      exitCode:run.code,passed:run.code===0&&p95<=500&&failRate<0.01};
    results.push(result);fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({runId,image,
      environment:{node:process.version,platform:os.platform(),cpu:os.cpus()[0].model,logicalCpus:os.cpus().length,totalMemoryBytes:os.totalmem()},
      fixture:{additionalEmployees:25,historicalLeaves:100,pendingLeaves:10,thinkTimeSeconds:0.2},results},null,2));
    console.log(JSON.stringify(result));
  }
  if(results.length!==4||results.some(r=>!r.passed))process.exitCode=1;
  executionStatus(process.exitCode?'COMPLETED_WITH_FAILURES':'PASS');
}
main().catch(error=>{console.error(error);fs.writeFileSync(path.join(seriesRoot,'error.json'),JSON.stringify({error:error.stack},null,2));executionStatus('FAILED');process.exitCode=1;})
.finally(async()=>{await h?.close();process.exit(process.exitCode||0);});
