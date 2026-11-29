"""Freeze fresh hosted artifacts without substituting historical local reports."""
from pathlib import Path
import argparse,csv,hashlib,json,shutil,subprocess
parser=argparse.ArgumentParser();parser.add_argument('--artifacts',required=True);parser.add_argument('--github',required=True);args=parser.parse_args()
source=Path(args.artifacts);dest=Path('evidence/qualification/2026-11-29-finalization');dest.mkdir(parents=True,exist_ok=True)
def artifact(name,anchor):
 paths=list((source/name).rglob(anchor));assert len(paths)==1,(name,anchor,paths);return paths[0].parent
def copy(src,name):shutil.copytree(src,dest/name,dirs_exist_ok=True)
copy(artifact('functional-evidence','vitest-results.json'),'functional')
copy(artifact('coverage-evidence','coverage-summary.json'),'unit-coverage')
copy(artifact('sonar-evidence','metrics.json'),'static')
copy(artifact('security-evidence','summary.json'),'security')
copy(artifact('mutation-evidence','mutation.json'),'mutation')
copy(artifact('performance-evidence','results.json'),'performance')
copy(artifact('https-evidence','verification.json'),'https')
github=json.loads(Path(args.github).read_text(encoding='utf-8-sig'));assert github['run']['conclusion']=='success'
before=Path('evidence/runs/github-gate-20261129')
if before.exists():shutil.copytree(before,dest/'github-before',dirs_exist_ok=True)
(dest/'github.json').write_text(json.dumps(github,indent=2)+'\n')
def read(p):return json.loads((dest/p).read_text())
team=read('functional/vitest-results.json');coverage=read('unit-coverage/coverage-summary.json');browser=read('functional/playwright-results.json')
assert team['numFailedTests']==0 and team['numPendingTests']==0
assert browser['stats']['unexpected']==0 and browser['stats']['skipped']==0
assert all(coverage['total'][k]['pct']==100 for k in ['statements','branches','functions','lines'])
assert read('static/quality-gate.json')['projectStatus']['status']=='OK'
assert read('https/verification.json')['status']=='PASS'
mutation=read('mutation/mutation.json');mutants=[m for f in mutation['files'].values() for m in f['mutants']]
denominator=sum(m['status'] not in ['CompileError','Ignored'] for m in mutants)
score=100*sum(m['status'] in ['Killed','Timeout'] for m in mutants)/denominator
assert score>=90
status={s:sum(m['status']==s for m in mutants) for s in sorted({m['status'] for m in mutants})}
dep=read('security/dependency-check/execution.json');assert dep['status']=='COMPLETED'
proofs=list((dest/'unit-coverage').rglob('*qualification*.json'))
tests=[t for suite in team['testResults'] for t in suite.get('assertionResults',[])]
recovery=[t for t in tests if 'REC-001' in t['fullName']];assert len(recovery)==1 and recovery[0]['status']=='passed'
mappings={'FR01':['API-FLOW','UC01'],'FR02':['API-FLOW','UNIT-REQUEST'],'FR03':['API-GEN','API-DATE'],
 'FR04':['UNIT-ALLOW','remainingAllowance'],'FR05':['API-OVERLAP','API-REPEAT'],'FR06':['UNIT-AUTO','API-AUTO'],
 'FR07':['API-FLOW','UC03'],'FR08':['API-FLOW approve'],'FR09':['API-FLOW reject'],'FR10':['API-AUTH'],
 'FR11':['API-STATE','UNIT-STATE'],'FR12':['API-STATE','API-FLOW']}
with (dest/'traceability.csv').open('w',newline='',encoding='utf-8') as f:
 writer=csv.writer(f);writer.writerow(['requirement','executed_cases','passed','failed','status','hosted_source_commit'])
 for requirement,patterns in mappings.items():
  cases=[t for t in tests if any(p in t['fullName'] for p in patterns)];assert cases,requirement
  passed=sum(t['status']=='passed' for t in cases);assert passed==len(cases)
  writer.writerow([requirement,len(cases),passed,0,'PASS evidence present',github['run']['headSha']])
summary={'recordedAt':github['capturedAt'],'sourceCommit':github['run']['headSha'],'teamPassed':team['numPassedTests'],
 'unitPassed':read('unit-coverage/qualification.json')['passedUnitTests'],'serverFiles':len(coverage)-1,'coverage':coverage['total'],'browserPassed':browser['stats']['expected'],
 'mutationScore':score,'mutationStatuses':status,'dependencyStatus':dep['status'],
 'checkedDependencies':dep['dependencies'],'flaggedDependencies':dep['vulnerableDependencies'],
 'sonarGate':read('static/quality-gate.json')['projectStatus']['status'],'hostedStatus':'success',
 'registrationDetails':'left unprovided at user request','releaseDecision':'HOLD: legacy dependency risks and missing academic evidence'}
# The hosted coverage artifact contains the unit proof emitted by verification.
for proof in proofs:
 data=json.loads(proof.read_text());summary['coverageQualification']=data
(dest/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
entries=[]
for p in sorted(dest.rglob('*')):
 if p.is_file() and p.name!='SHA256SUMS.txt':entries.append(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.relative_to(dest).as_posix())
(dest/'SHA256SUMS.txt').write_text('\n'.join(entries)+'\n')
print(json.dumps(summary,indent=2))
