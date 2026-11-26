import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
const root=process.cwd(),output=path.resolve(process.env.SQE_DEPENDENCY_OUTPUT||'evidence/runs/security/dependency-check');
fs.mkdirSync(output,{recursive:true});fs.mkdirSync('.sqe/dependency-check13-mirror-data',{recursive:true});
const reportPath=path.join(output,'dependency-check-report.json');
fs.rmSync(reportPath,{force:true}); // A previous report cannot qualify a failed new run.
// Cache/archive files belong to the runner, not the image's default UID. On
// Linux, use that same UID/GID so H2 can create its exclusive update lock.
const identity=process.getuid?['--user',`${process.getuid()}:${process.getgid()}`]:[];
const args=['run','--rm',...identity,'--volume',`${root}:/src:ro`,'--volume',`${path.resolve('.sqe/dependency-check13-mirror-data')}:/usr/share/dependency-check/data`,
  '--volume',`${output}:/report`,'owasp/dependency-check@sha256:0e8f69ad5b00d62000937f4e57189812343f6903d9c83ee712012d51542a020a',
  '--project','SQE-TimeOff','--scan','/src/package-lock.json','--out','/report','--format','ALL',
  '--connectiontimeout','30000','--readtimeout','180000','--nvdMaxRetryCount','1','--disableAssembly','--disableOssIndex'];
// OWASP-maintained complete NVD JSON 2.0 feeds avoid the throttled unauthenticated REST bootstrap.
// Keep the complete history and refresh it on every scan (never --noupdate).
const datafeed=process.env.NVD_DATAFEED_URL||'https://dependency-check.github.io/DependencyCheck_Builder/nvd_cache/nvdcve-{0}.json.gz';
args.push('--nvdDatafeed',datafeed);
const logPath=output+'/execution.log';fs.writeFileSync(logPath,'');
fs.writeFileSync(output+'/execution.json',JSON.stringify({timestamp:new Date().toISOString(),status:'RUNNING',datafeed},null,2));
const child=spawn('docker',args,{windowsHide:true}),chunks=[];
for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{
  const text=chunk.toString();chunks.push(text);const safe=process.env.NVD_API_KEY?text.replaceAll(process.env.NVD_API_KEY,'[REDACTED]'):text;process.stdout.write(safe);fs.appendFileSync(logPath,safe);
});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('close',code=>{
  // A signal/failed spawn has no numeric exit code and must never pass the gate.
  let exitCode=Number.isInteger(code)?code:1;
  let log=chunks.join('');if(process.env.NVD_API_KEY)log=log.replaceAll(process.env.NVD_API_KEY,'[REDACTED]');
  fs.writeFileSync(output+'/execution.log',log);
  let report;
  try{report=JSON.parse(fs.readFileSync(reportPath,'utf8'));}catch{exitCode=exitCode||1;}
  const updateFailed=/Unable to update 1 or more Cached Web DataSource|Failed to process CVE-|\[ERROR\]/.test(log);
  if(updateFailed||!report?.dependencies?.length)exitCode=exitCode||1;
  fs.writeFileSync(output+'/execution.json',JSON.stringify({timestamp:new Date().toISOString(),exitCode,
    datafeed,updateFailed,containerIdentity:identity[1]||'Docker Desktop default',scannerVersion:report?.scanInfo?.engineVersion,
    sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    lockfileSha256:crypto.createHash('sha256').update(fs.readFileSync('package-lock.json')).digest('hex'),
    dependencies:report?.dependencies?.length,
    vulnerableDependencies:report?.dependencies?.filter(d=>d.vulnerabilities?.length).length,
    status:exitCode===0?'COMPLETED':'BLOCKED_OR_FAILED'},null,2));
  process.exitCode=exitCode;
});
