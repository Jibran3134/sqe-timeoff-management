"""Freeze actual final local measurements. Never substitute historical passes for a missing gate."""
from pathlib import Path
from datetime import datetime, timezone
import argparse, csv, hashlib, json, re, shutil, subprocess
ROOT=Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--output-dir',default='evidence/qualification/2026-11-26-final');args=parser.parse_args()
OUT=ROOT/args.output_dir
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def freeze(src,dst):
    if not src.exists():raise AssertionError('Missing measured evidence: '+str(src))
    if src.is_dir():
        for child in src.rglob('*'):
            if child.is_file():freeze(child,dst/child.relative_to(src))
    else:
        dst.parent.mkdir(parents=True,exist_ok=True)
        if dst.exists():assert sha(src)==sha(dst),'Refusing to overwrite different frozen evidence: '+str(dst)
        else:shutil.copyfile(src,dst)
team=read(ROOT/'evidence/runs/vitest-results.json')
assert team['success'] and team['numTotalTests']==team['numPassedTests'] and not team['numFailedTests']
recovery=[x for t in team['testResults'] for x in t['assertionResults'] if x['fullName'].startswith('REC-001')]
assert len(recovery)==1 and recovery[0]['status']=='passed'
unit=read(ROOT/'coverage/unit/qualification.json');assert unit['status']=='PASS'
assert all(sha(ROOT/x['file'])==x['sha256'] for x in unit['files']),'Server source changed since coverage qualification'
for name in ['statements','branches','functions','lines']:assert unit['totals'][name]['pct']==100
browser=read(OUT/'passive/playwright-results.json');assert browser['stats']['expected']==30 and not browser['stats']['unexpected'] and not browser['stats']['skipped'] and not browser['errors']
passive=read(OUT/'passive/summary.json');assert passive['zapMode']=='safe' and passive['proxiedBrowserExitCode']==0 and passive['queueRemaining']==0
proxied=browser;assert not proxied['stats']['unexpected'] and not proxied['stats']['skipped'] and not proxied['errors']
activity=read(OUT/'passive/scope-and-activity.json');assert not activity['active']['scans'] and not activity['spider']['scans']
ui=[read(p) for p in (OUT/'passive/ui-access').glob('SEC-UI-*.json')];assert len(ui)==6 and all(x['passed'] for x in ui)
assert all(x['cookieAttributes']['serverSameSite'].lower()=='lax' and x['cookieAttributes']['serverHttpOnly'] for x in ui)
dependency=read(OUT/'dependency-check/execution.json');assert dependency['status']=='COMPLETED' and not dependency['updateFailed'] and dependency['lockfileSha256']==sha(ROOT/'package-lock.json')
sonar=read(OUT/'static/quality-gate.json');assert sonar['projectStatus']['status']=='OK'
custom=read(ROOT/'evidence/runs/mutation/custom/summary.json');assert custom['results'][0]['id']=='CONTROL' and custom['results'][0]['status']=='PASS'
assert len(custom['results'])==6 and all(x['status']=='KILLED' for x in custom['results'][1:])
mutation=read(ROOT/'evidence/runs/mutation/mutation.json');mutants=[];same_sources=[]
for filename,record in mutation['files'].items():
    candidates=[ROOT/x['file'] for x in unit['files'] if filename.replace('\\','/').endswith(x['file'])]
    assert len(candidates)==1,filename
    assert record['source'].replace('\r\n','\n')==candidates[0].read_text(encoding='utf-8').replace('\r\n','\n'),filename
    same_sources.append(candidates[0].relative_to(ROOT).as_posix());mutants.extend(record['mutants'])
eligible=[x for x in mutants if x['status'] not in ['CompileError','Ignored']]
score=100*sum(x['status'] in ['Killed','Timeout'] for x in eligible)/len(eligible);assert score>=90
load=read(ROOT/'evidence/runs/performance/results.json');assert len(load['results'])==4
assert all(x['passed'] and x['steadySeconds']>=60 and x['p95Milliseconds']<=500 and x['unexpectedFailurePercent']<1 for x in load['results'])
accessibility=read(ROOT/'evidence/runs/accessibility/after/summary.json')
booking=next(s for s in accessibility['screens'] if s['id']=='booking-modal')
assert not [v for v in booking['violations'] if v['impact'] in ['serious','critical']]
upstream_bytes=(ROOT/'.sqe/final-upstream.log').read_bytes()
upstream_log=upstream_bytes.decode('utf-16' if upstream_bytes.startswith((b'\xff\xfe',b'\xfe\xff')) else 'utf-8-sig')
upstream_match=re.search(r'\b(\d+) passing\b',upstream_log)
assert upstream_match and not re.search(r'\b[1-9]\d* failing\b',upstream_log)
for source,target in [('coverage/unit','unit-coverage'),('evidence/runs/vitest-results.json','runs/vitest-results.json'),
 ('evidence/runs/unit-results.json','runs/unit-results.json'),(str(OUT.relative_to(ROOT)/'passive/playwright-results.json'),'runs/playwright-results.json'),
 ('evidence/runs/accessibility/after','runs/accessibility/after'),('evidence/runs/mutation/custom','runs/mutation/custom'),
 ('evidence/runs/mutation/mutation.json','runs/mutation/mutation.json'),('evidence/runs/performance','runs/performance')]:freeze(ROOT/source,OUT/target)
for source in ['final-team.log','final-browser.log','final-accessibility.log','final-upstream.log','final-performance.log','final-custom-mutants.log','final-coverage-qualified.log','final-sonar-qualified.log','final-dependencies.log']:
    freeze(ROOT/'.sqe'/source,OUT/'runs'/source)
commit=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
status=subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip()
summary=dict(clientDate='2026-11-26',recordedAt=datetime.now(timezone.utc).isoformat(),sourceBaseCommit=commit,
 workingTreeStatus=status,serverFiles=unit['sourceFiles'],unitPassed=unit['passedUnitTests'],unitCoverage=unit['totals'],
 teamPassed=team['numPassedTests'],browserPassed=browser['stats']['expected'],proxiedTotalPassed=30,proxiedUiPassed=26,normalUiAccessPassed=6,
 upstreamUnitPassed=int(upstream_match.group(1)),passiveAlerts=passive['passiveAlerts'],activeScans=0,spiders=0,dependencyStatus=dependency['status'],
 checkedDependencies=dependency['dependencies'],flaggedDependencies=dependency['vulnerableDependencies'],
 sonarGate='OK',mutationScore=score,standardMutationProvenance='Earlier measured report reused only after verifying all mutated source text is unchanged',
 unchangedMutatedSources=same_sources,customControl='PASS',customKilled=5,recoveryPassed=True,performance=load['results'],
 bookingSeriousCritical=0,releaseDecision='HOLD',
 hostedStatus='Previous security/aggregate checks failed; UID/GID correction is local and has NOT been uploaded or hosted-qualified',
 remaining=['Explicit authorization for private source/evidence upload and repository publication',
 'Protected hosted CI/merge and real issue closure','Registration/deadline/student effort and individual ownership validation',
 'Disclosed CSRF/reset-expiry/CSP/vendored-library and dependency migrations; no acceptance invented'])
(OUT/'summary.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8')
files=[p for p in OUT.rglob('*') if p.is_file() and p.name!='manifest.json']
files += [ROOT/x['file'] for x in unit['files']]
(OUT/'manifest.json').write_text(json.dumps(dict(files=[dict(path=p.relative_to(ROOT).as_posix(),bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(set(files))]),indent=2)+'\n')
print(json.dumps({key:summary[key] for key in ['teamPassed','unitPassed','browserPassed','sonarGate','mutationScore','customKilled','recoveryPassed','releaseDecision']},indent=2))
