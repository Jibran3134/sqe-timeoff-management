"""Verify and fill the supplied checklist; never default a missing item to PASS."""
from pathlib import Path
import collections,csv,datetime,functools,hashlib,html,json,re,subprocess,urllib.parse
ROOT=Path(__file__).resolve().parents[2]
Q=ROOT/'evidence/qualification/2026-11-29-finalization'
OUT=ROOT/'evidence/qualification/2026-11-29-checklist';OUT.mkdir(parents=True,exist_ok=True)
(ROOT/'dist').mkdir(exist_ok=True)
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def dump(p,v):Path(p).write_text(json.dumps(v,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
def csvread(p):return list(csv.DictReader(Path(p).open(encoding='utf-8-sig',newline='')))
def writecsv(p,rows):
 with Path(p).open('w',encoding='utf-8',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def git(*a):return subprocess.check_output(['git',*a],cwd=ROOT,text=True).strip()
source=(ROOT/'docs/sqe/checklist-source.txt').read_text(encoding='utf-8-sig');rows=[];section='';sub=''
for line in source.splitlines():
 if re.match(r'^\d+\. ',line):section=line;sub=line
 elif re.match(r'^\d+\.\d+ ',line):sub=line
 elif line.startswith('Final verification:'):section='Final package';sub=section
 elif line.startswith('- [ ] '):rows.append({'id':f'C{len(rows)+1:03}','section':section,'subsection':sub,'requirement':line[6:]})
assert len(rows)==234
unit=read(OUT/'unit-qualification.json');total=read(OUT/'unit-coverage-summary.json')['total'];tests=read(OUT/'unit-results.json')
assert unit['status']=='PASS' and unit['sourceFiles']==68 and tests['numPassedTests']==tests['numTotalTests']==446
assert all(total[k]['pct']==100 for k in ['statements','branches','functions','lines'])
frozen_hashes={f['file']:f['sha256'] for f in read(Q/'unit-coverage/qualification.json')['files']}
for f in unit['files']:
 raw=(ROOT/f['file']).read_bytes();assert hashlib.sha256(raw).hexdigest()==f['sha256'] or hashlib.sha256(raw.replace(b'\r\n',b'\n')).hexdigest()==frozen_hashes[f['file']],f['file']
for f in read(Q/'unit-coverage/qualification.json')['files']:assert hashlib.sha256((ROOT/f['file']).read_bytes().replace(b'\r\n',b'\n')).hexdigest()==f['sha256'],f['file']
hosted=read(OUT/'hosted-main.json');assert hosted['conclusion']=='success' and all(j['conclusion']=='success' for j in hosted['jobs'])
regeneration=read(OUT/'generator/comparison.json');assert len(regeneration['results'])==12 and all(r['passed'] for r in regeneration['results'])
execution=read(OUT/'generated-case-execution-map.json');assert len(execution)==111 and all(r['executed']==1 and r['allPassed'] for r in execution)
risks=csvread(ROOT/'docs/sqe/risk-register.csv');assert all(int(r['likelihood'])*int(r['impact'])==int(r['score']) for r in risks)
metrics={m['metric']:m['value'] for m in read(Q/'static/metrics.json')['component']['measures']}
mutants=[m for f in read(Q/'mutation/mutation.json')['files'].values() for m in f['mutants']];assert dict(collections.Counter(m['status'] for m in mutants))=={'Killed':214,'Survived':5}
assert read(Q/'mutation/custom/summary.json')['score']==100
assert len(csvread(ROOT/'docs/sqe/requirements.csv'))==12
assert read(Q/'security/dependency-check/execution.json')['status']=='COMPLETED'
assert len(read(Q/'performance/results.json')['results'])==4 and all(r['passed'] for r in read(Q/'performance/results.json')['results'])
source_records=read(ROOT/'docs/sqe/checklist-basis.json');assigned={}
for item in source_records:
 for n in range(item['first'],item['last']+1):
  assert n not in assigned,n
  assigned[n]={k:item[k] for k in ['status','finding','evidence']}
assert sorted(assigned)==list(range(1,235))
for n,r in enumerate(rows,1):r.update(assigned[n])
counts=dict(collections.Counter(r['status'] for r in rows))
obligations=[{'id':'M01','status':'UNVERIFIED','requirement':'Registration within five days','finding':'Registration URL/evidence, announcement date and deadline were left unprovided at user request.'},{'id':'M02','status':'UNVERIFIED','requirement':'Every member commits their own work','finding':'User-reported participation is recorded. Authentic individual Alishba project commits are not independently evidenced. No random or name-swapped participation commits were created.'},{'id':'M03','status':'NOT YET VERIFIED','requirement':'Individual rerun, explanation and live viva change','finding':'Review is user-confirmed; individual reruns, genuine commits and future viva performance cannot be certified by this audit.'}]
facts={'recordedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sourceHead':git('rev-parse','HEAD'),'unitPassed':446,'serverFiles':68,'coverage':total,'metrics':metrics,'hostedMainRun':hosted['url'],'generatedCases':111,'regeneratedAssertions':12,'checklistCounts':counts,'checklistItems':234,'sourceMatch':'All 68 current server files match preserved hosted source after line-ending normalization. Fresh local run checks exact local bytes.','provenance':'Local unit/regeneration outputs are fresh. Other detailed measurements are preserved reports with matching server source. Main CI status was captured separately; a later artifact download was not executed because automatic approval review reached its usage limit.','limitations':'Machine byte hashing/JSON parsing is not human visual inspection of every image, an exhaustive behavioral proof, or independent authorship evidence.'}
files=[]
for p in sorted((ROOT/'evidence').rglob('*')):
 if not p.is_file() or p in [OUT/'evidence-inventory.json',OUT/'audit.json',OUT/'checklist-body.html',OUT/'report-verification.json',OUT/'SHA256SUMS.txt']:continue
 raw=p.read_bytes();item={'path':p.relative_to(ROOT).as_posix(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'jsonParsed':None,'kind':'working/historical; not automatically qualifying' if p.relative_to(ROOT).parts[:2]==('evidence','runs') else 'preserved snapshot'}
 if p.suffix.lower()=='.json':
  try:json.loads(raw.decode('utf-16' if raw.startswith(b'\xff\xfe') else 'utf-8-sig'));item['jsonParsed']=True
  except (ValueError,UnicodeError):item['jsonParsed']=False
 files.append(item)
dump(OUT/'evidence-inventory.json',files);facts['evidenceFilesByteRead']=len(files);facts['evidenceBytesRead']=sum(f['bytes'] for f in files);facts['unparseableJson']=[f['path'] for f in files if f['jsonParsed'] is False]
dump(OUT/'audit.json',{'facts':facts,'items':rows,'manualObligations':obligations});writecsv(ROOT/'docs/sqe/checklist-audit.csv',rows)
lines=['FILLED ASSIGNMENT CHECKLIST - 29 NOVEMBER 2026','',str(counts)+'; 234 original items.','[x] = evidenced for stated scope, not product defect-free. [ ] PARTIAL = not fully evidenced.','Fresh local outputs: 446 units/68 files at 100% coverage; 12 changed-policy assertions passed.',facts['provenance'],''];last=''
for r in rows:
 if r['subsection']!=last:lines+=['',r['subsection']];last=r['subsection']
 lines += [('[x] ' if r['status']=='VERIFIED' else '[ ] ')+r['id']+' '+r['status']+' - '+r['requirement'],r['finding'],'Evidence: '+r['evidence'],'']
lines+=['ORIGINAL-MANUAL OBLIGATIONS, SEPARATE FROM THE 234 CHECKBOXES']
for r in obligations:lines += [r['id']+' '+r['status']+' - '+r['requirement'],r['finding'],'']
lines+=['FINAL RELEASE DECISION: HOLD. No claim that every checklist item is complete.']
(ROOT/'docs/sqe/checklist-filled.txt').write_text('\n'.join(lines)+'\n',encoding='utf-8')
tracked=set(git('ls-files').splitlines());commit=facts['sourceHead']
@functools.lru_cache(maxsize=None)
def links(refs):
 result=[]
 for name in refs.split(';'):
  p=ROOT/name
  if name in tracked and p.is_file():
   blob=subprocess.check_output(['git','show',commit+':'+name],cwd=ROOT)
   if blob.replace(b'\r\n',b'\n')==p.read_bytes().replace(b'\r\n',b'\n'):
    url='https://github.com/Jibran3134/sqe-timeoff-management/blob/'+commit+'/'+urllib.parse.quote(name,safe='/');result.append('<a href="'+html.escape(url,quote=True)+'">'+html.escape(name)+'</a>');continue
  result.append(html.escape(name)+' [local/package-relative; not claimed published]')
 return '<br>'.join(result)
parts=['<h2>Filled assignment checklist: evidence audit</h2>',f'<p>{counts.get("VERIFIED",0)} verified; {counts.get("PARTIAL",0)} partial; 234 original items. A tick means evidence exists for the stated scope, not a flawless system or an earned mark.</p>','<p>'+html.escape(facts['provenance'])+'</p>'];last=''
for r in rows:
 if r['subsection']!=last:parts.append('<h3>'+html.escape(r['subsection'])+'</h3>');last=r['subsection']
 parts.append('<article class="audit-item"><p><strong>'+('[x] ' if r['status']=='VERIFIED' else '[ ] ')+r['id']+' '+r['status']+'</strong> '+html.escape(r['requirement'])+'</p><p>'+html.escape(r['finding'])+'</p><p class="evidence">'+links(r['evidence'])+'</p></article>')
parts.append('<h2>Original-manual obligations remaining unverified</h2>')
for r in obligations:parts.append('<p><strong>'+r['id']+' '+r['status']+': '+html.escape(r['requirement'])+'</strong><br>'+html.escape(r['finding'])+'</p>')
parts.append('<p><strong>Release decision: HOLD.</strong> Partial items and missing human/registration evidence remain explicit.</p>');body='\n'.join(parts);(OUT/'checklist-body.html').write_text(body,encoding='utf-8')
style='@page{size:A4;margin:16mm}body{font:11px/1.5 Arial;color:#182331}h1{font-size:24px}h2{font-size:18px}h3{font-size:14px;margin-top:18px}article{break-inside:avoid;border-bottom:1px solid #ddd;padding:5px 0}article p{margin:5px 0}.evidence{font-size:9px;overflow-wrap:anywhere}a{color:#174f7c}'
(ROOT/'dist/checklist-audit.html').write_text('<!doctype html><html lang="en"><meta charset="utf-8"><title>Filled SQE checklist</title><style>'+style+'</style><h1>SE3002 - Filled assignment checklist</h1><p>Muhammad Jibran (24i-3134) | Alishba Nasir (24i-3176) | Section C</p>'+body+'</html>',encoding='utf-8')
print(json.dumps({'items':234,'statuses':counts,'evidenceFilesRead':len(files),'partialIds':[r['id'] for r in rows if r['status']=='PARTIAL']},indent=2))
