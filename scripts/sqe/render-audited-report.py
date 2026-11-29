"""Render the main report and a separate checklist using local PyMuPDF."""
from pathlib import Path
import collections,csv,hashlib,html,json,shutil,urllib.parse
import pymupdf
ROOT=Path(__file__).resolve().parents[2];D=ROOT/'dist';D.mkdir(exist_ok=True);Q=ROOT/'evidence/qualification/2026-11-29-checklist'
audit=json.loads((Q/'audit.json').read_text(encoding='utf-8'));facts=audit['facts']
def e(v):return html.escape(str(v))
style='body{font:9pt sans-serif;color:#182331}h1{font-size:19pt}h2{font-size:14pt;margin-top:12pt}h3{font-size:11pt}p{margin:5pt 0}pre{font:7pt monospace;white-space:pre-wrap}a{color:#174f7c}.evidence{font-size:7pt}.audit-item{margin-bottom:10pt}'
box=pymupdf.paper_rect('a4');content=box+(40,40,-40,-40)
def render(body):
 story=pymupdf.Story(html='<html><body>'+body+'</body></html>',user_css=style)
 def rectfn(n,filled):
  if n>400:raise RuntimeError('Pagination failed; refusing unbounded PDF generation')
  return box,content,None
 return story.write_with_links(rectfn)
def pre(path):return '<pre>'+e((ROOT/path).read_text(encoding='utf-8-sig'))+'</pre>'
# Preserve the actual preceding qualification report; do not rewrite its evidence.
prior=Q/'prior-report.pdf'
if not prior.exists():shutil.copyfile(D/'SQE_TimeOff_Report_DRAFT.pdf',prior)
base=pymupdf.open(prior);assert 'HOLD' in base[-1].get_text()
checkbody=(Q/'checklist-body.html').read_text(encoding='utf-8');checklist=render('<h1>SE3002: filled assignment checklist</h1><p>Muhammad Jibran (24i-3134) | Alishba Nasir (24i-3176) | Section C</p>'+checkbody)
checklist_path=D/'Project_24i-3134_24i-3176_C_Checklist.pdf'
checklist.save(checklist_path,garbage=4,deflate=True)
cover='<h1>Software Quality Engineering: audited report</h1><p>TimeOff.Management | Muhammad Jibran (24i-3134), Alishba Nasir (24i-3176) | Section C</p><p>29 November 2026. AI assistance disclosed. Release: HOLD.</p><h2>What was actually verified</h2>'
cover+='<p>Fresh local outputs:446 unit tests,68 server files,100% statement/branch/function/line coverage;12 actual changed-policy API outcomes. Migrations excluded by user instruction. All111 generated case IDs occur once in preserved passing API results; execution counts do not repair the coverage gaps below.</p>'
cover+='<p>Preserved hosted detail:635 team tests,30 browser cases,219 mutants (214 killed/five scoped equivalents),97.72% mutation, five custom kills, Sonar gate OK, four passing load runs, completed passive/dependency assessment. Server source hashes match. The detailed measurement snapshots retain their actual run identity.</p>'
cover+='<p>Recorded main CI: <a href="'+e(facts['hostedMainRun'])+'">'+e(facts['hostedMainRun'])+'</a>. Server source matches the preserved qualification results. The report revisions are local; no new hosted test run is claimed for these documentation changes.</p>'
cover+='<h2>Remaining limitations</h2>'
cover+='<p>Current-plan schedule detail; CSRF/OpenAPI and malformed-cookie generator coverage; complete API coverage matrix; BR01 multi-condition decision table; deployment blocking demonstration; complete current dependency reachability review remain partial. A serious supervisor notification-name accessibility finding remains open.</p>'
cover+='<p>Registration fields remain unprovided by user request. Both members reviewed work according to Jibran, but separate genuine commits, independent reruns and future viva performance are unverified. </p>'
cover+='<p>The following earlier qualification pages retain measured results. The findings and final decision state the remaining limitations; historical failures are preserved with their original results.</p>'
main=render(cover);main.insert_pdf(base,to_page=len(base)-2)
# Add the documents missing from the earlier compact report, without new generic sections.
records=['docs/sqe/baseline.txt','docs/sqe/scope.txt','docs/sqe/test-basis.txt','docs/sqe/use-cases.txt','docs/sqe/static-analysis.txt','docs/sqe/mcdc-pairs.txt','docs/sqe/defects/pareto.csv']
for path in records:part=render('<h2>Required record: '+e(path)+'</h2>'+pre(path));main.insert_pdf(part)
# Group repeated baseline root causes while preserving every affected screen/selector.
with (ROOT/'docs/sqe/checklist-findings.csv').open(encoding='utf-8-sig',newline='') as f:findings=list(csv.DictReader(f))
groups=collections.OrderedDict()
for r in findings:
 key=tuple(r[k] for k in ['domain','root_cause','severity','impact','risk','fix','status'])
 groups.setdefault(key,[]).append(r)
body='<h1>Findings: cause, severity, risk and correction</h1><p>Repeated instances with the same cause/impact/fix are grouped, with all affected contexts listed. Historical baseline observations are not summed into the current issue count. Proposed corrections are not presented as implemented fixes.</p>'
for key,group in groups.items():
 r=group[0];body+='<h2>'+e(r['domain'])+' | '+e(', '.join(v['id'] for v in group))+'</h2><p><b>Affected component(s):</b> '+e('; '.join(dict.fromkeys(v['component'] for v in group)))+'</p>'
 for label,k in [('Root cause / stated limitation','root_cause'),('Severity','severity'),('User/likely impact','impact'),('Risk-register links','risk'),('Implemented or proposed correction','fix'),('Observed status','status')]:body+='<p><b>'+label+':</b> '+e(r[k])+'</p>'
 body+='<p class="evidence"><b>Evidence:</b> '+e('; '.join(dict.fromkeys(v['evidence'] for v in group)))+'</p>'
main.insert_pdf(render(body))
refs=[('Team/API/unit/recovery result','functional/vitest-results.json'),('Playwright browser result','functional/playwright-results.json'),('Sonar metrics','static/metrics.json'),('Sonar quality gate','static/quality-gate.json'),('Mutation raw result','mutation/mutation.json'),('Custom mutation result','mutation/custom/summary.json'),('Accessibility after comparison','functional/accessibility/after/summary.json'),('Passive security summary','security/summary.json'),('Passive ZAP observations','security/zap-alerts.json'),('Dependency assessment execution','security/dependency-check/execution.json'),('Dependency inventory and advisories','security/dependency-check/dependency-check-report.json'),('Four measured load runs','performance/results.json'),('HTTPS/proxy verification','https/verification.json'),('Protected integration and issue closure','github.json')]
referencebody='<h1>Evidence references</h1><p>These immutable links identify the preserved assessment snapshot used for the measured results. Fresh local unit and generation outputs are identified separately below.</p>'
for label,path in refs:
 relative='evidence/qualification/2026-11-29-finalization/'+path
 url='https://github.com/Jibran3134/sqe-timeoff-management/blob/'+facts['sourceHead']+'/'+urllib.parse.quote(relative,safe='/')
 referencebody+='<p><a href="'+e(url)+'">'+e(label)+'</a><br><span class="evidence">'+e(relative)+'</span></p>'
referencebody+='<h2>Fresh local outputs in the repository package</h2><p>Paths below are relative to the extracted repository, not claimed published GitHub artifacts.</p>'
for path in ['evidence/qualification/2026-11-29-checklist/unit-qualification.json','evidence/qualification/2026-11-29-checklist/unit-results.json','evidence/qualification/2026-11-29-checklist/generator/comparison.json']:
 referencebody+='<p class="evidence">'+e(path)+'</p>'
main.insert_pdf(render(referencebody))
performance=json.loads((ROOT/'evidence/qualification/2026-11-29-finalization/performance/results.json').read_text(encoding='utf-8'))
footer='<h1>Final release decision: HOLD</h1><p>Targets are retained, not lowered to convert incomplete evidence into a pass.</p>'
criteria=[('RC1 functional integrity','All required critical cases pass;12 requirements linked; no open major integrity defect','635 executed team cases pass;12/12 linked; five product issues closed. Every-input API and BR01 table completeness gaps remain.','PARTIAL qualification; no full-compliance claim'),('RC2 unit and mutation','100% server statements/branches; critical MCC/MC-DC; mutation>=90%; all custom killed','446 units;68 files;3696/3696 statements;1336/1336 branches; critical BR02 four rows;97.72% standard and5/5 custom.','PASS for stated execution/selected-critical-rule targets'),('RC3 performance and recovery','1/5VUs twice;>=60 steady seconds; p95<=500ms; unexpected<1%; recovery no duplicates','; '.join(f"{r['id']} p95={r['p95Milliseconds']:.2f}ms errors={r['unexpectedFailurePercent']}%" for r in performance['results'])+'; controlled pre-write recovery passes.','PASS within measured environment/scenario'),('RC4 usability/security','No unresolved serious/critical accessibility or high workflow exposure; honest residual risk disposition','Booking has no serious/critical issue; supervisor notification-name mismatch remains serious.1083 dependencies scanned;50 flagged; complete current reachability review remains partial.','HOLD; no invented acceptance')]
for id,target,actual,status in criteria:footer+='<h2>'+id+'</h2><p><b>Target:</b> '+e(target)+'</p><p><b>Actual:</b> '+e(actual)+'</p><p><b>Decision:</b> '+e(status)+'</p>'
footer+='<p><b>Final decision: HOLD.</b> Registration, individual genuine commits/reruns and viva evidence remain unverified. The remaining testing, security and individual-validation gaps prevent a release recommendation.</p>'
main.insert_pdf(render(footer));main.set_metadata({'title':'SE3002 - Audited SQE report','author':'Project group; Codex assistance disclosed','subject':'Testing results, findings, project records and release decision HOLD'})
target=D/'SQE_TimeOff_Report_DRAFT.pdf';temporary=D/'SQE_TimeOff_Report_AUDITED.pdf';main.save(temporary,garbage=4,deflate=True);main.close();shutil.move(temporary,target)
# Package helper expects a text-valued release table in its summary.
p=D/'assessment-summary.json';summary=json.loads((p if p.exists() else ROOT/'evidence/qualification/2026-11-29-finalization/summary.json').read_text(encoding='utf-8'));summary['releaseCriteria']=[list(r) for r in criteria];summary['releaseDecision']='HOLD';summary['checklistAudit']={'verified':222,'partial':12,'items':234,'source':str((Q/'audit.json').relative_to(ROOT)),'embeddedInMainReport':False};p.write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8')
index='<h1>Project report</h1><p>Main report: <a href="Project_24i-3134_24i-3176_C.pdf">Project_24i-3134_24i-3176_C.pdf</a>.</p><p>The verification checklist is a separate document: <a href="Project_24i-3134_24i-3176_C_Checklist.pdf">Checklist PDF</a>.</p><p>The main report contains testing results, diagrams, findings, evidence references and the release decision.</p>'
(D/'SQE_TimeOff_Report_DRAFT.html').write_text('<!doctype html><html lang="en"><meta charset="utf-8"><title>Current audited report index</title><body>'+index+'</body></html>',encoding='utf-8')
result=pymupdf.open(target);text='\n'.join(page.get_text() for page in result)
assert 'HOLD' in result[-1].get_text()
checktext='\n'.join(page.get_text() for page in checklist)
assert all(f'C{i:03}' in checktext for i in range(1,235))
assert not any(f'C{i:03} VERIFIED' in text or f'C{i:03} PARTIAL' in text for i in range(1,235))
assert 'Filled assignment checklist: evidence audit' not in text
assert all(v in text for v in ['446','97.72','PARTIAL','RC1','RC2','RC3','RC4'])
assert any(page.get_images() for page in result),'Preserve CFG image'
checks={'status':'PASS','renderer':'PyMuPDF Story/local PDF composition; no fresh browser/network run','reportPages':len(result),'checklistPages':len(checklist),'standaloneChecklistHasAll234Items':True,'checklistEmbeddedInMainReport':False,'finalDecision':'HOLD','checklistPdf':checklist_path.name,'reportSha256':hashlib.sha256(target.read_bytes()).hexdigest(),'checklistSha256':hashlib.sha256(checklist_path.read_bytes()).hexdigest()}
(Q/'report-verification.json').write_text(json.dumps(checks,indent=2)+'\n',encoding='utf-8');print(json.dumps(checks,indent=2))
