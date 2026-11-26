"""Read measured Section4 evidence; verify it and render documentation. Never run the app or a scanner."""
from pathlib import Path
from urllib.parse import urlsplit, unquote
from datetime import datetime, timezone
import csv, hashlib, html, json
import pymupdf

ROOT=Path(__file__).resolve().parents[4]
E=ROOT/'evidence/security-review/2026-11-26'
OUT=Path(__file__).resolve().parent
D=ROOT/'docs/sqe/security'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def relative(p):return p.relative_to(ROOT).as_posix()
def rows(p):
    with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def save_csv(p,data):
    with p.open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
def save_json(p,data):p.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')

checks=[]
def check(label,condition):
    checks.append(dict(check=label,passed=bool(condition)))
    assert condition,label

brief=ROOT/'docs/sqe/assignment/SE3002-SQE-Final-Project-Fall-2026.pdf'
check('Original supplied assignment PDF hash',sha(brief)=='540710da9da238d661b7e2d777233dd2e4cbf02855b94c0702bdfdcf8467142a')
pdf=pymupdf.open(brief)
check('Original Section4 page4, six-mark rubric page6 and AI rules page7 inspected',
      'at least four access decisions' in pdf[3].get_text() and 'Defensive security' in pdf[5].get_text() and 'AI-use record' in pdf[6].get_text())
before=read(OUT/'source-before-verification.json')
check('Application, tests, configuration, dependency and existing script bytes unchanged during final verification',
      all((ROOT/x['path']).is_file() and sha(ROOT/x['path'])==x['sha256'] for x in before['files']))
original=read(E/'manifest.json');doc_changes=[]
for item in original['files']:
    p=ROOT/item['path']
    if sha(p)!=item['sha256']:
        archived=OUT/'documentation-before'/item['path']
        check('Only declared documentation changed: '+item['path'],item['path'].startswith('docs/') and archived.is_file() and sha(archived)==item['sha256'])
        doc_changes.append(dict(path=item['path'],originalSha256=item['sha256'],currentSha256=sha(p),preservedOriginal=relative(archived)))
check('All80 original-manifest items checked; source/raw reports unchanged',len(original['files'])==80)

P=E/'passive';summary=read(P/'summary.json');activity=read(P/'scope-and-activity.json')
check('Safe/passive-only local context and drained queue',summary['zapMode']=='safe' and summary['scanOnlyInScope'] and summary['queueRemaining']==0 and activity['scope']['context']['inScope']=='true')
check('No active scan/spider invocation or recorded runs',not activity['active']['scans'] and not activity['spider']['scans'] and not any('/ascan/action/' in x or '/spider/action/' in x for x in activity['apiCalls']))
browser=read(P/'playwright-results.json')
check('26 passed proxied cases, zero failures/skips/global errors',browser['stats']['expected']==26 and browser['stats']['unexpected']==browser['stats']['skipped']==0 and not browser['errors'] and summary['proxiedBrowserExitCode']==0)
def specs(suites):
    for suite in suites:
        yield from suite.get('specs',[])
        yield from specs(suite.get('suites',[]))
case_specs=list(specs(browser['suites']))
check('20 workflow cases and six access cases actually present in raw results',sum(x['title'].startswith('UC') for x in case_specs)==20 and sum(x['title'].startswith('SEC-UI-') for x in case_specs)==6)
check('Every raw case result is passed',all(t['results'] and all(x['status']=='passed' for x in t['results']) for s in case_specs for t in s['tests']))
urls=read(P/'zap-urls.json')['urls'];workflow_urls={}
for name,endpoint in [('A-booking','/calendar/bookleave/'),('B-queue','/requests/'),('B-approve','/requests/approve/'),('B-reject','/requests/reject/')]:
    found=[u for u in urls if urlsplit(u).hostname=='host.docker.internal' and urlsplit(u).path==endpoint]
    check('Captured local workflow URL '+name,bool(found));workflow_urls[name]=found
access=rows(D/'access-verification.csv')
for row in access:
    raw=read(ROOT/row['evidence']);shot=ROOT/row['screenshot']
    check(row['id']+' expected/observed, passed raw record and real PNG',bool(row['expected'] and row['actual']) and raw['expected']==row['expected'] and raw['actual']==row['actual'] and raw['passed'] and shot.read_bytes().startswith(b'\x89PNG\r\n\x1a\n'))
check('Six decisions span both main roles, allowed and denied',len(access)==6 and {x['role'] for x in access}=={'employee','supervisor'} and any(x['expected'].startswith('Allow') for x in access) and any(x['expected'].startswith('Deny') for x in access))

alerts=read(P/'zap-alerts.json')['alerts']
check('All112 ZAP alerts belong to local target, external font requests not assessed',len(alerts)==112 and all(urlsplit(x['url']).hostname=='host.docker.internal' for x in alerts))
raw_by_key={}
for a in alerts:raw_by_key.setdefault((str(a['pluginId']),urlsplit(a['url']).path,a.get('param','')),a)
passive=rows(D/'passive-findings.csv')
for row in passive:
    a=raw_by_key[(row['rule'],row['component'],row['parameter'])]
    # A missing-header alert legitimately has an empty evidence snippet. Add the
    # real alert identifier and negative observation, without inventing a snippet.
    if not row['evidence']:
        row['evidence']=f"ZAP alert id={a['id']}; {a['name']}; URL={a['url']}; raw evidence snippet is empty (negative header/form observation); see raw_report"
save_csv(D/'passive-findings.csv',passive)
check('39 observations match actual deduplicated alert keys',len(passive)==len(raw_by_key)==39)
risks={x['id'] for x in rows(ROOT/'docs/sqe/risk-register.csv')}
for name,fields in [('findings',['component','evidence','root_cause','severity','likely_impact','risk_ids','recommended_correction']),('passive-findings',['component','evidence','root_cause','severity','likely_impact','risk_ids','recommended_correction']),('dependency-advisories',['package','version','raw_report','root_cause','scanner_severity','likely_impact','risk_ids','recommended_correction'])]:
    data=rows(D/(name+'.csv'))
    check(name+' all required finding fields and valid risk IDs',all(all(row.get(k) for k in fields) and set(row['risk_ids'].split())<=risks for row in data))

execution=read(E/'dependency-check/execution.json');scan=read(E/'dependency-check/dependency-check-report.json')
check('Fresh Dependency-Check13 completed without update error and matches lockfile',execution['status']=='COMPLETED' and execution['exitCode']==0 and not execution['updateFailed'] and execution['scannerVersion']=='13.0.0' and execution['lockfileSha256']==sha(ROOT/'package-lock.json'))
flagged=[x for x in scan['dependencies'] if x.get('vulnerabilities')]
raw_purls={unquote(p['id']) for x in flagged for p in x.get('packages',[]) if p.get('id','').startswith('pkg:npm/')}
components=rows(D/'dependency-components.csv');advisories=rows(D/'dependency-advisories.csv')
counts=dict(checkedScannerEntries=len(scan['dependencies']),uniqueFlaggedPackageNames=len({x['package'] for x in components}),uniqueFlaggedPackageVersionPairs=len({(x['package'],x['version']) for x in components}),packageAdvisoryAssociations=len(advisories),uniqueAdvisoryIdentifiers=len({x['advisory'] for x in advisories}))
check('Exact count distinction1078 /50 /58 /212 /201',list(counts.values())==[1078,50,58,212,201])
check('Flagged pairs and advisory associations match raw scanner, not manufactured rows',len(raw_purls)==len(components)==len(flagged)==58 and sum(len(x['vulnerabilities']) for x in flagged)==len(advisories)==212)
check('Every flagged component has actual locked context and proposed correction',all(x['lock_paths'] and (x['runtime_roots'] or x['development_roots']) and x['recommended_correction'] for x in components))
unit=read(E/'control-unit-results.json');check('31 existing control unit tests passed',unit['success'] and unit['numPassedTests']==31 and unit['numFailedTests']==0)
check('At least two source-correlated control reviews exist',len(rows(D/'controls-review.csv'))==5)

M=[
 ('S4-01','p4 Section4 paragraph1; p1 scope','Local synthetic target and attack surface','COMPLETE','docs/sqe/scope.txt;docs/sqe/access-matrix.csv;tests/team/helpers/harness.cjs'),
 ('S4-02','p4 Section4 bullet1','Routes/actions/data and two-role matrix','COMPLETE','docs/sqe/access-matrix.csv;docs/sqe/security/section4-assessment.txt'),
 ('S4-03','p4 Section4 bullet1','At least4 repeatable allowed/denied access decisions, with role/action/expected/observed/evidence','COMPLETE:6/6','docs/sqe/security/access-verification.csv;tests/team/e2e/defensive-security.spec.cjs;evidence/security-review/2026-11-26/passive/playwright-results.json'),
 ('S4-04','p4 Section4 bullet2 and Tools','ZAP passive mode during both workflows','COMPLETE:26/26; active0/spider0','scripts/sqe/security.mjs;evidence/security-review/2026-11-26/passive/summary.json;evidence/security-review/2026-11-26/passive/scope-and-activity.json;evidence/security-review/2026-11-26/passive/zap-urls.json'),
 ('S4-05','p4 Section4 bullet2; p6 defensive security6 marks','Passive reports and relevant observations','COMPLETE:112 instances/39 observations','evidence/security-review/2026-11-26/passive/zap-report.html;evidence/security-review/2026-11-26/passive/zap-alerts.json;docs/sqe/security/passive-findings.csv'),
 ('S4-06','p4 Section4 bullet2','At least2 controls corroborated by source/configuration','COMPLETE:5 reviewed; partial controls disclosed','docs/sqe/security/controls-review.csv;lib/middleware/withSession.js;lib/route/requests.js;evidence/security-review/2026-11-26/control-unit-results.json'),
 ('S4-07','p4 Section4 bullet3 and Tools','Open-source dependency audit and checked packages/versions','COMPLETE:1078 entries','scripts/sqe/dependency-check.mjs;evidence/security-review/2026-11-26/dependency-check/execution.json;evidence/security-review/2026-11-26/dependency-check/dependency-check-report.html;docs/sqe/security/checked-packages.csv'),
 ('S4-08','p4 Section4 bullet3; requested count clarification','Relevant dependency findings and recommended corrections; distinct counting units','COMPLETE:50 names/58 versions/212 associations','docs/sqe/security/dependency-components.csv;docs/sqe/security/dependency-advisories.csv;docs/sqe/security/dependency-warnings.csv;evidence/security-review/2026-11-26/final-verification/verification-results.json'),
 ('S4-09','p4 observations; p5 Section6 finding details','Component/evidence/root cause/severity/impact/risk/correction for each relevant finding','COMPLETE; corrections remain open','docs/sqe/security/findings.csv;docs/sqe/security/passive-findings.csv;docs/sqe/security/dependency-advisories.csv;docs/sqe/risk-register.csv'),
 ('S4-10','p1 own tests; p5 Section6 reproducible repository','Separate team tests, actual reports, reproducible commands','COMPLETE; clean-checkout Section4 rerun not performed in this audit','tests/team/e2e/defensive-security.spec.cjs;docs/sqe/security/rerun.txt;docs/SQE-SETUP.txt'),
 ('S4-11','p2 completion/exit criteria; p5 Section6; p6 monitoring rubric','Traceability, actual/target and justified HOLD','COMPLETE; RC4 NOT MET','docs/sqe/traceability.csv;docs/sqe/test-plan.txt;docs/sqe/security/release-criteria-verification.txt;docs/sqe/completion-report.txt'),
 ('S4-12','p5 Section6; p7 AI-use; p6 viva/AI20 marks','Tool/purpose/output/checks and prompts disclosed; individual checking','DISCLOSURE COMPLETE; STUDENT VALIDATION PENDING','docs/sqe/ai-use.csv;docs/sqe/prompts/2026-11-26-section4-final-verification.txt;docs/sqe/viva-checklist.txt'),
 ('S4-13','p5 Section6 PDF contents and final package','Section4 findings/evidence in PDF and consolidated submission','SECTION4 PDF COMPLETE; FINAL PACKAGE PENDING','docs/sqe/security/Section4_Final_Verification.pdf;docs/sqe/security/compliance.csv'),
 ('S4-14','p7 no fabricated/edited evidence','Preserved raw reports; checksummed provenance and limits','CONSISTENCY VERIFIED; NOT INDEPENDENT AUTHENTICATION','evidence/security-review/2026-11-26/manifest.json;evidence/security-review/2026-11-26/final-verification/original-manifest-check.json;evidence/security-review/2026-11-26/final-verification/verification-results.json'),
]
compliance=[dict(id=i,pdf_basis=p,requirement=q,status=s,evidence=e) for i,p,q,s,e in M]
save_csv(D/'compliance.csv',compliance)
ai=rows(ROOT/'docs/sqe/ai-use.csv')
check('Section4 AI implementation and final verification disclosed with complete prompt file',{'AI-009','AI-010'}<={x['id'] for x in ai} and (ROOT/'docs/sqe/prompts/2026-11-26-section4-final-verification.txt').is_file())

def esc(v):return html.escape(str(v))
def para(v):return '<p>'+esc(v)+'</p>'
def table(data,keys):
    return '<table><tr>'+''.join('<th>'+esc(k)+'</th>' for k in keys)+'</tr>'+''.join('<tr>'+''.join('<td>'+esc(row.get(k,''))+'</td>' for k in keys)+'</tr>' for row in data)+'</table>'
body='<h1>Section 4: Final Rubric Verification</h1>'+para('SE3002 SQE | Client date26 November2026 | Assessment complete with findings; release HOLD. This documentation supplement does not replace the final consolidated project submission or student validation.')
body+=para('Original assignment SHA256: '+sha(brief))+para('Rubric: page4 Section4 and page6 Defensive security6 marks; page5 adds finding/report requirements; page7 governs AI disclosure. No score or examiner acceptance is promised.')
body+='<h2>Requirement-by-requirement compliance</h2>'+table(compliance,['id','pdf_basis','requirement','status','evidence'])
body+='<h2>Six actual access decisions</h2>'+table(access,['id','role','workflow','action','expected','actual','evidence','screenshot'])
body+='<h2>Both workflows in passive traffic</h2>'+''.join(para(k+': '+'; '.join(v)) for k,v in workflow_urls.items())
body+='<h2>Dependency counting</h2>'+para(json.dumps(counts))+para('50 unique package names occur at58 distinct flagged name/version pairs.212 counts package/advisory associations.201 counts advisory identifiers before CVE/GHSA alias resolution; neither212 nor201 is a count of independently verified vulnerabilities.1078 is scanner entries, not unique package names.63 analyzer warnings remain visible.')
body+='<h2>Verified controls</h2>'+table(rows(D/'controls-review.csv'),['control','expected','actual','outcome','source','evidence'])
body+='<h2>Release criteria / HOLD</h2>'+''.join(para(line) for line in (D/'release-criteria-verification.txt').read_text().split('\n\n'))
body+='<h2>Consolidated security findings</h2>'
for row in rows(D/'findings.csv'):
    body+='<h3>'+esc(row['id']+' - '+row['component'])+'</h3>'+''.join(para(k+': '+row[k]) for k in ['severity','root_cause','evidence','likely_impact','risk_ids','recommended_correction','status'])
body+='<h2>Per-observation passive appendix</h2>'
for row in passive:
    body+='<h3>'+esc(row['rule']+' '+row['component']+' '+row['finding'])+'</h3>'+''.join(para(k+': '+row[k]) for k in ['severity','root_cause','evidence','likely_impact','risk_ids','recommended_correction','status'])
body+='<h2>Flagged dependency component appendix</h2>'
for row in components:
    body+='<h3>'+esc(row['package']+' '+row['version'])+'</h3>'+''.join(para(k+': '+row[k]) for k in ['maximum_scanner_severity','reachability_review','source_evidence','recommended_correction','risk_ids','status'])+para('Impact and root cause per associated advisory: docs/sqe/security/dependency-advisories.csv; evidence: '+relative(E/'dependency-check/dependency-check-report.json'))
body+='<h2>Reproduction and integrity limits</h2>'+para('Rerun all assessments using docs/sqe/security/rerun.txt. Recheck this evidence/documentation without running the app/scanners: python evidence/security-review/2026-11-26/final-verification/verify-section4.py. Requires installed PyMuPDF. This final audit checks original measured evidence, not a new clean-checkout scan. Reports, provenance, screenshots and observed counts agree; hashes do not independently prove authenticity. Source observations are not exploit claims. No raw evidence is edited by this verifier.')
body+=para('AI record: docs/sqe/ai-use.csv entriesAI-009/AI-010; complete prompts: docs/sqe/prompts/2026-11-26-section4-final-verification.txt. Independent student review/rerun remains pending. Final consolidated PDF/ZIP and public-submission details remain outside this Section4 verification.')
markup='<html><head><meta charset="utf-8"></head><body>'+body+'</body></html>'
(D/'Section4_Final_Verification.html').write_text(markup,encoding='utf-8')
story=pymupdf.Story(html=markup,user_css='body {font-family:sans-serif;font-size:9pt;} h1{font-size:19pt;} h2{font-size:14pt;} h3{font-size:11pt;} table{border-collapse:collapse;width:100%;font-size:7pt;} th,td{border:0.4pt solid #aaa;padding:4px;} p{margin:5pt 0;}')
writer=pymupdf.DocumentWriter(str(D/'Section4_Final_Verification.pdf'));pagebox=pymupdf.paper_rect('a4');content=pagebox+(32,32,-32,-32)
more=True
while more:
    device=writer.begin_page(pagebox);more,_=story.place(content);story.draw(device);writer.end_page()
writer.close()
rendered=pymupdf.open(D/'Section4_Final_Verification.pdf')
text='\n'.join(p.get_text() for p in rendered)
check('Actual PDF supplement includes every finding and all six access IDs',all(x['id'] in text for x in access) and all(x['id'] in text for x in rows(D/'findings.csv')))
for row in compliance:
    check('Evidence paths exist for '+row['id'],all((ROOT/p).is_file() or p.endswith('verification-results.json') for p in row['evidence'].split(';')))
report=dict(clientDate='2026-11-26',verifiedAt=datetime.now(timezone.utc).isoformat(),originalBriefSha256=sha(brief),
    assessedSourceCommit=execution['sourceCommit'],checkedOriginalManifestEntries=80,rawArtifactChanges=0,
    existingSourceFilesUnchanged=len(before['files']),documentationChangesSinceOriginalManifest=doc_changes,
    counts=counts,checks=checks,checkCount=len(checks),passedChecks=sum(x['passed'] for x in checks),
    workflows=workflow_urls,section4Assessment='COMPLETE_WITH_FINDINGS',releaseDecision='HOLD',
    pending=['Student review/rerun and individual explanation','Finding corrections and authorized residual-risk decisions','Consolidate current Section4 supplement into final group PDF/ZIP'],
    authenticityLimit='Content and hashes are internally consistent; this is not independent authentication or a guarantee of no fabrication',supplementPdfPages=len(rendered))
save_json(OUT/'verification-results.json',report)
files=[p for p in OUT.rglob('*') if p.is_file() and p.name!='verification-manifest.json']+[p for p in D.glob('*') if p.is_file()]+[ROOT/'docs/sqe/ai-use.csv',ROOT/'docs/sqe/prompts/2026-11-26-section4-final-verification.txt']
save_json(OUT/'verification-manifest.json',dict(files=[dict(path=relative(p),sha256=sha(p),bytes=p.stat().st_size) for p in sorted(set(files))]))
print(json.dumps({k:report[k] for k in ['checkCount','passedChecks','counts','rawArtifactChanges','existingSourceFilesUnchanged','supplementPdfPages','pending']},indent=2))
