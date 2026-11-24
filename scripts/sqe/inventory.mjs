import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root=process.cwd();
const files=[];
function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const p=path.join(dir,entry.name); if(entry.isDirectory())walk(p); else if(p.endsWith('.js'))files.push(p);
}}
walk(path.join(root,'lib')); walk(path.join(root,'bin')); files.push(path.join(root,'app.js'));
const rows=files.sort().map(file=>{
  const text=fs.readFileSync(file,'utf8'),relative=path.relative(root,file).replaceAll('\\','/');
  return {path:relative,classification:relative.startsWith('lib/model/')?'business logic and persistence':
    relative.startsWith('lib/route/')?'HTTP transport including business decisions':'support code conservatively included',
    physicalLines:text.split(/\r?\n/).length,coverageIncluded:true,
    sha256:crypto.createHash('sha256').update(text).digest('hex')};
});
fs.mkdirSync('docs/sqe',{recursive:true});
fs.writeFileSync('docs/sqe/source-inventory.csv','path,classification,physical_lines,coverage_included,sha256\n'+
  rows.map(r=>[r.path,r.classification,r.physicalLines,r.coverageIncluded,r.sha256].join(',')).join('\n')+'\n');
console.log(`${rows.length} server JS files conservatively included; no business-logic exclusion granted.`);
