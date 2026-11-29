import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
export function provenance(){
  const files=[];
  function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    if(e.name==='__pycache__')continue;
    const file=path.join(dir,e.name);if(e.isDirectory())walk(file);else files.push(file);
  }}
  for(const dir of ['lib','config','views','tests/team','scripts/sqe'])walk(dir);
  for(const file of ['app.js','package.json','package-lock.json','vitest.config.mjs','playwright.config.cjs','stryker.config.mjs'])files.push(file);
  const git=args=>{const r=spawnSync('git',args,{encoding:'utf8',windowsHide:true});if(r.error||r.status!==0)throw new Error('Git provenance unavailable');return r.stdout.trim();};
  return {recordedAt:new Date().toISOString(),timezone:'Asia/Karachi',sourceCommit:git(['rev-parse','HEAD']),
    gitStatus:git(['status','--porcelain']),node:process.version,platform:os.platform(),release:os.release(),
    files:files.sort().map(file=>({file:file.replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}))};
}
