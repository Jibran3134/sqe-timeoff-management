"""Export real findings and package versions, clearly separating historical stages."""
from pathlib import Path
import csv,json
ROOT=Path(__file__).resolve().parents[2];Q=ROOT/'evidence/qualification/2026-11-29-finalization';OUT=ROOT/'evidence/qualification/2026-11-29-checklist'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def rows(p):return list(csv.DictReader(p.open(encoding='utf-8-sig',newline='')))
def write(p,data):
 with p.open('w',encoding='utf-8',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
deps=read(Q/'security/dependency-check/dependency-check-report.json')['dependencies'];assert len(deps)==1083
packages=[dict(component=d['fileName'],identifiers='; '.join(p['id'] for p in d.get('packages',[])),versions='; '.join(e['value'] for e in d.get('evidenceCollected',{}).get('versionEvidence',[])),flagged=bool(d.get('vulnerabilities')),evidence='evidence/qualification/2026-11-29-finalization/security/dependency-check/dependency-check-report.json') for d in deps]
write(OUT/'checked-packages.csv',packages)
findings=[]
def add(domain,id,component,cause,severity,impact,risk,fix,status,evidence):findings.append(dict(domain=domain,id=id,component=component,root_cause=cause,severity=severity,impact=impact,risk=risk,fix=fix,status=status,evidence=evidence))
add('API','API-01','Summary/not-found HTTP status','Browser-oriented error response does not consistently set an error HTTP status','Minor','API clients cannot infer business success from status alone','R06','Proposed: consistent documented status/error contract; retain flash and database assertions','OPEN observed weakness','tests/team/api/contract.test.mjs;docs/sqe/test-basis.txt')
add('API','API-02','Calendar query validation','Legacy year/Boolean coercion renders fallbacks instead of rejecting every schema-invalid value','Minor','Invalid query may return HTTP200 calendar HTML','R06','Proposed: validate intended bounds or document actual coercion','OPEN observed weakness','tests/team/api/contract.test.mjs;openapi/leave-management.yaml')
add('API test gap','API-03','CSRF contract','Token middleware was added after the contract; _csrf/acquisition absent from spec','Documentation/test gap','Every-current-input generated EP claim is unsupported','R06 R10','Proposed: model token acquisition/required token and add generated missing/foreign/valid token cases','OPEN audit gap','openapi/leave-management.yaml;lib/middleware/csrf.js;tests/team/api/security-completion.test.mjs')
add('API test gap','API-04','Malformed cookie execution','contract.test.mjs sends null cookie for every cookie partition, ignoring c.value','Test gap','Malformed-cookie partition executes absent-cookie action','R01 R10','Proposed: send actual malformed cookie per generated case; assert redirect and unchanged state','OPEN audit gap','tests/team/api/contract.test.mjs')
add('Decision-table gap','DT-01','BR01 combination table','Decision CSV contains BR02/BR03/BR04, not BR01 condition combinations','Documentation/test gap','Boundary tests pass; complete applicable-rule decision-table claim unproved','R03 R11','Proposed: list applicable allowance/cap conditions and map expected outcomes to real cases','OPEN audit gap','docs/sqe/decisions-mcc-mcdc.csv;tests/team/unit/rules.test.mjs')
for i,r in enumerate(rows(ROOT/'docs/sqe/findings/accessibility.csv'),1):
 add('Accessibility baseline',f'A11Y-B{i:03}',r['screen']+' '+r['element'],r['root_cause'],r['severity'],r['user_impact'],r['risk'],r['proposed_fix'],'Historical before observation; not counted as a current defect',r['evidence'])
i=0
for screen in read(Q/'functional/accessibility/after/summary.json')['screens']:
 for v in screen['violations']:
  for target in v['nodes']:
   i+=1;header=v['id']=='empty-table-header'
   add('Accessibility current',f'A11Y-C{i:02}',screen['id']+' '+json.dumps(target),'Header lacks meaningful text' if header else 'Accessible notification name omits visible badge text; source and axe show name mismatch',v['impact'],'Table context or speech/name matching can be unclear','R08','Proposed: meaningful header text' if header else 'Proposed: include visible count/text in accessible notification name','OPEN in preserved current after scan','evidence/qualification/2026-11-29-finalization/functional/accessibility/after/'+screen['id']+'-axe.json')
remediation={r['finding']:r for r in rows(ROOT/'docs/sqe/security/remediation.csv')}
for r in rows(ROOT/'docs/sqe/security/findings.csv'):
 now=remediation.get(r['id'],{})
 add('Security',r['id'],r['component'],'Original finding: '+r['root_cause'],r['severity'],r['likely_impact'],r['risk_ids'],now.get('remaining_action',r['recommended_correction']),now.get('current_status',r['status']),now.get('evidence',r['evidence']))
add('Performance','PERF-01','Concurrent SQLite sessions / late error response','Confirmed late errors attempted another response and session-save errors were ignored. Exact original low-level race remains hypothesis.','Major','Earlier5-VU series terminated server process','R09 R10','Implemented headers-sent guards, save-error propagation and SQLite session-write serialization; retested four workloads','FIXED scoped regressions; original failed series retained','docs/sqe/defects/DEF-005.txt;tests/team/unit/http-errors.test.mjs;evidence/qualification/2026-11-29-finalization/performance/results.json')
add('Performance harness','PERF-H01','Initial k6 cookies','Cookie jar reset each iteration but login occurred only once','Assessment reliability issue','Measured redirects instead of authenticated queue; invalid for capacity qualification','R09 R13','Implemented noCookiesReset=true and login/cookie assertions; reran all four workloads','Historical invalid series excluded with rationale','docs/sqe/findings/performance-harness.txt;performance/k6/leave-workload.js')
write(ROOT/'docs/sqe/checklist-findings.csv',findings)
print('Exported',len(packages),'checked package entries and',len(findings),'stage-labeled finding rows; current accessibility instances',i)
