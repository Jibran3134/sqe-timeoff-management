import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {serverFiles, coverageInclude, coverageExclude} from './coverage-scope.mjs';
const root=process.cwd(),files=serverFiles(root);
const summary=JSON.parse(fs.readFileSync('coverage/unit/coverage-summary.json','utf8'));
const covered=Object.keys(summary).filter(file=>file!=='total');
assert.deepEqual(covered.map(file=>path.relative(root,file).replaceAll('\\','/')).sort(),files,'Coverage must contain EVERY server source file');
for(const file of covered)for(const metric of ['statements','branches','functions','lines']){
  assert.equal(summary[file][metric].covered,summary[file][metric].total,`${file}: uncovered ${metric}`);
}
const tests=JSON.parse(fs.readFileSync('evidence/runs/unit-results.json','utf8'));
assert(tests.numTotalTests>0);assert.equal(tests.numPassedTests,tests.numTotalTests);assert.equal(tests.numFailedTests,0);
assert.equal(tests.numPendingTests || 0,0,'Unit qualification must not skip tests');
const proof={status:'PASS',sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  workingTreeStatus:execFileSync('git',['status','--short'],{encoding:'utf8'}).trim(),
  recordedAt:new Date().toISOString(),sourceFiles:files.length,passedUnitTests:tests.numPassedTests,
  include:coverageInclude,exclude:coverageExclude,scopeBoundary:'Database migrations explicitly excluded by user instruction on 2026-11-28',thresholds:{statements:100,branches:100},totals:summary.total,
  files:files.map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}))};
fs.writeFileSync('coverage/unit/qualification.json',JSON.stringify(proof,null,2));
console.log(`${proof.passedUnitTests} unit tests pass; all ${files.length} server files have 100% statements, branches, functions and lines.`);
