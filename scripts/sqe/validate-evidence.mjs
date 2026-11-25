import fs from 'node:fs';
import assert from 'node:assert/strict';
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const functional=read('evidence/runs/vitest-results.json'),unit=read('evidence/runs/unit-results.json');
const browser=read('evidence/runs/playwright-results.json'),load=read('evidence/runs/performance/results.json');
const coverage=read('coverage/unit/coverage-summary.json').total;
assert.equal(functional.numFailedTests,0);assert.equal(functional.numPassedTests,functional.numTotalTests);
assert(functional.numTotalTests>=245);
assert.equal(unit.numPassedTests,unit.numTotalTests);assert.equal(unit.numFailedTests,0);
assert(unit.numTotalTests>=96);
assert.equal(browser.stats.expected,24);assert.equal(browser.stats.unexpected,0);assert.equal(browser.stats.skipped,0);
assert.equal(load.results.length,4);assert(load.results.every(r=>r.passed&&r.steadySeconds>=60));
assert(read('evidence/runs/performance/source-integrity.json').allRecordedInputsUnchanged);
const mutantReport=read('evidence/runs/mutation/mutation.json');
const normalized=value=>value.replaceAll('\r\n','\n');
const sourceChecks=Object.entries(mutantReport.files).map(([file,data])=>({file,
  sameSourceIgnoringLineEndings:normalized(data.source)===normalized(fs.readFileSync(file,'utf8'))}));
assert(sourceChecks.every(c=>c.sameSourceIgnoringLineEndings),'Selected production sources changed: rerun mutation');
const custom=read('evidence/runs/mutation/custom/summary.json');
assert.equal(custom.results.find(r=>r.id==='CONTROL').status,'PASS');
assert(custom.results.filter(r=>r.id!=='CONTROL').every(r=>r.status==='KILLED'));
const cases=(functional.testResults||[]).flatMap(s=>s.assertionResults||[]);
assert(cases.some(c=>c.fullName.includes('REC-001')&&c.status==='passed'));
const sonar=read('evidence/runs/static/quality-gate.json');
const dependency=read('evidence/runs/security/dependency-check/execution.json');
let ci;try{ci=read('evidence/runs/ci-status.json');}catch{}
const summary={checkedAt:new Date().toISOString(),functionalPassed:functional.numPassedTests,unitPassed:unit.numPassedTests,
  browserPassed:browser.stats.expected,qualifiedLoadBuild:load.results[0].sourceCommit,
  fourQualifiedWorkloadsPass:true,recoveryPassed:true,selectedMutationSourceChecks:sourceChecks,
  customControlPassed:true,customMutantsKilled:5,fullServerUnitCoverage:coverage,
  mandatoryCoverageTargetMet:coverage.statements.pct===100&&coverage.branches.pct===100,releaseDecision:'HOLD',
  limitations:[...(coverage.statements.pct===100&&coverage.branches.pct===100?[]:['Full-server unit coverage below mandatory 100 percent']),...(sonar.projectStatus.status==='OK'?[]:['Sonar gate requires qualification']),
    ...(dependency.status==='COMPLETED'?[]:['NVD-backed Dependency-Check blocked']),
    ...(ci?.conclusion==='success'?[]:['Fully green protected PR not yet achieved']),
    'Dependency findings and deployment secret/session policy require release review',
    'Registration and group details and actual student effort and individual validation pending']};
fs.writeFileSync('evidence/runs/validation-ledger.json',JSON.stringify(summary,null,2));
console.log('Evidence consistency checks passed; release decision remains HOLD.');
