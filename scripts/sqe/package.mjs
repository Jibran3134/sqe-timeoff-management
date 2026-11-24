import {spawnSync} from 'node:child_process';
const run=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['scripts/sqe/package.py'],{stdio:'inherit',windowsHide:true});
if(run.error)throw run.error;process.exitCode=run.status||0;
