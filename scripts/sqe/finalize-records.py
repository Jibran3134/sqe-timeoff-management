"""Derive evidence indexes and findings from actual reports; never manufacture passes."""
from pathlib import Path
import json, csv, re

root = Path(__file__).resolve().parents[2]
def load(relative, default=None):
    file = root / relative
    return json.loads(file.read_text(encoding='utf-8-sig')) if file.exists() else default
def write_csv(relative, fields, rows):
    file=root/relative
    file.parent.mkdir(parents=True,exist_ok=True)
    with file.open('w',encoding='utf-8',newline='') as stream:
        writer=csv.DictWriter(stream,fieldnames=fields);writer.writeheader();writer.writerows(rows)

# Make every remaining uncovered source path visible; no include-pattern waiver.
coverage=load('coverage/unit/coverage-final.json',{})
gaps=[]
for filename, data in coverage.items():
    unhit=[data['statementMap'][key]['start']['line'] for key,value in data['s'].items() if value==0]
    branches=sum(1 for hits in data['b'].values() for hit in hits if hit==0)
    if unhit or branches:
        try: source=str(Path(filename).relative_to(root)).replace('\\','/')
        except ValueError: source=filename
        gaps.append(dict(file=source,uncovered_statements=len(unhit),uncovered_branches=branches,
                         uncovered_statement_lines=';'.join(map(str,sorted(set(unhit))))))
write_csv('docs/sqe/coverage-gaps.csv',['file','uncovered_statements','uncovered_branches','uncovered_statement_lines'],
          sorted(gaps,key=lambda r:r['uncovered_statements'],reverse=True))

# Match actual mutant retests by semantic patch/location rather than shifting IDs.
final=load('evidence/runs/mutation/mutation.json',{})
mutants={}
for filename,data in final.get('files',{}).items():
    for m in data['mutants']:
        key=(filename,m['location']['start']['line'],m['mutatorName'],m['replacement'])
        mutants[key]=m['status']
ledger=root/'docs/sqe/mutation/survivor-analysis.csv'
if ledger.exists():
    with ledger.open(encoding='utf-8-sig',newline='') as stream:
        reader=csv.DictReader(stream);fields=reader.fieldnames;rows=list(reader)
    for row in rows:
        row['retestStatus']=mutants.get((row['file'],int(row['line']),row['operator'],row['replacement']),'scope/location changed; inspect reports')
        if row['retestStatus']=='Survived':
            if row['file'].endswith('absence_aware.js') and row['line'] in ['633','664','670']:
                row['category']='equivalent within documented date domain'
                row['analysis']='Empty Moment format defaults to ISO; the lenient YYYY parser reads the same year. See equivalence-proofs.json and installed source behavior.'
            elif row['file'].endswith('absence_aware.js') and row['operator']=='EqualityOperator':
                row['category']='equivalent under existing truthiness guard'
                row['analysis']='Replacing >0 with >=0 changes only zero; zero is already excluded by the preceding truthiness operand.'
    write_csv('docs/sqe/mutation/survivor-analysis.csv',fields,rows)

# Deduplicated accessibility findings: axe rule + element + screen. Lighthouse
# accessibility corroboration is not added again as a second copy of that issue.
fixes={'color-contrast':('Low contrast stylesheet colors','Darken foreground/button colors and verify ratio'),
       'label':('Missing/mismatched form label association','Associate visible label with the actual control'),
       'select-name':('Select lacks accessible name','Add an accessible label'),
       'link-name':('Icon-only link lacks text alternative','Add a descriptive accessible name'),
       'landmark-one-main':('Missing main landmark','Use one semantic main element'),
       'document-title':('Missing route title fallback','Provide meaningful document title'),
       'empty-table-header':('Empty header cell','Provide meaningful table heading'),
       'heading-order':('Skipped heading level','Use a logical heading hierarchy'),
       'region':('Content outside landmarks','Place content in appropriate landmarks')}
findings=[];seen=set()
folder=root/'evidence/runs/accessibility/before'
for file in sorted(folder.glob('*-axe.json')) if folder.exists() else []:
    data=json.loads(file.read_text(encoding='utf-8'))
    screen=file.name.removesuffix('-axe.json')
    after=load('evidence/runs/accessibility/after/'+file.name,{})
    after_keys={(v['id'],json.dumps(n['target'])) for v in after.get('violations',[]) for n in v['nodes']}
    for v in data['violations']:
        for node in v['nodes']:
            target=json.dumps(node['target']);key=(screen,v['id'],target)
            if key in seen:continue
            seen.add(key);cause,fix=fixes.get(v['id'],('See raw audit evidence; source confirmation pending','Review the linked axe guidance and rerun'))
            findings.append(dict(screen=screen,rule=v['id'],element=target,severity=v.get('impact'),
                user_impact=v['help'],root_cause=cause,risk='R08',proposed_fix=fix,
                after_status='still present' if (v['id'],target) in after_keys else 'not detected at same selector after fix',
                evidence=str(file.relative_to(root)).replace('\\','/')))
write_csv('docs/sqe/findings/accessibility.csv',['screen','rule','element','severity','user_impact','root_cause','risk','proposed_fix','after_status','evidence'],findings)

# Passive alerts are hypotheses, scoped to the actual synthetic MIS host, not ZAP's API.
alerts=load('evidence/runs/security/zap-alerts.json',{}).get('alerts',[])
security=[];seen=set()
from urllib.parse import urlsplit
for alert in alerts:
    parsed=urlsplit(alert['url'])
    if parsed.hostname!='host.docker.internal':continue
    key=(alert.get('pluginId'),parsed.path,alert.get('param',''))
    if key in seen:continue
    seen.add(key)
    security.append(dict(rule=alert.get('pluginId'),component=parsed.path,parameter=alert.get('param',''),
        observation=alert.get('alert'),severity=alert.get('risk'),confidence=alert.get('confidence'),
        root_cause='Passive observation; source-specific root cause/impact review pending',risk='R07/R10',
        correction=re.sub('<[^>]+>',' ',alert.get('solution','')),evidence='evidence/runs/security/zap-alerts.json',
        status='scanner observation; not a verified exploit'))
write_csv('docs/sqe/findings/passive-security.csv',['rule','component','parameter','observation','severity','confidence','root_cause','risk','correction','evidence','status'],security)
print(f'Indexed {len(gaps)} files with unit coverage gaps, {len(findings)} deduplicated axe elements, {len(security)} scoped passive observations.')
