import fs from 'node:fs';
import crypto from 'node:crypto';
import {auditScope} from './coverage-scope.mjs';
const audit=auditScope();
const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
fs.mkdirSync('docs/sqe',{recursive:true});
const included=audit.filter(row=>row.coverageIncluded);
fs.writeFileSync('docs/sqe/source-inventory.csv','path,classification,physical_lines,coverage_included,sha256\n'+included.map(row=>{
  const source=fs.readFileSync(row.path,'utf8');
  return [row.path,row.classification,source.split(/\r?\n/).length,true,crypto.createHash('sha256').update(source).digest('hex')].map(quote).join(',');
}).join('\n')+'\n');
fs.writeFileSync('docs/sqe/coverage-scope-audit.csv','path,classification,coverage_included,rationale\n'+audit.map(row=>[row.path,row.classification,row.coverageIncluded,row.rationale].map(quote).join(',')).join('\n')+'\n');
console.log(`${included.length} server files included (including extensionless entrypoints); ${audit.length} repository files classified. Database migrations explicitly excluded by user.`);
