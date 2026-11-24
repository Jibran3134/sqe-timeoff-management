import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=process.cwd(),output=path.resolve('evidence/runs/security/dependency-check');
fs.mkdirSync(output,{recursive:true});fs.mkdirSync('.sqe/dependency-check-data',{recursive:true});
const args=['run','--rm','--volume',`${root}:/src:ro`,'--volume',`${path.resolve('.sqe/dependency-check-data')}:/usr/share/dependency-check/data`,
  '--volume',`${output}:/report`,'owasp/dependency-check@sha256:0e8f69ad5b00d62000937f4e57189812343f6903d9c83ee712012d51542a020a',
  '--project','SQE-TimeOff','--scan','/src/package-lock.json','--out','/report','--format','ALL',
  '--nvdApiDelay','6000','--nvdMaxRetryCount','1','--disableAssembly','--disableOssIndex'];
if(process.env.NVD_API_KEY)args.push('--nvdApiKey',process.env.NVD_API_KEY);
const child=spawn('docker',args,{windowsHide:true}),chunks=[];
for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{
  const text=chunk.toString();chunks.push(text);process.stdout.write(process.env.NVD_API_KEY?text.replaceAll(process.env.NVD_API_KEY,'[REDACTED]'):text);
});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('close',code=>{
  let log=chunks.join('');if(process.env.NVD_API_KEY)log=log.replaceAll(process.env.NVD_API_KEY,'[REDACTED]');
  fs.writeFileSync(output+'/execution.log',log);
  fs.writeFileSync(output+'/execution.json',JSON.stringify({timestamp:new Date().toISOString(),exitCode:code,
    apiKeyConfigured:!!process.env.NVD_API_KEY,status:code===0?'COMPLETED':'BLOCKED_OR_FAILED'},null,2));
  process.exitCode=code||0;
});
