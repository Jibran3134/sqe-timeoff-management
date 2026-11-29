"""Assemble actual records as PDF appendices, retaining unknown human effort."""
from pathlib import Path
import csv, json

root = Path(__file__).resolve().parents[2]
tables, texts = [], []
requirements={}
with (root/'docs/sqe/requirements.csv').open(encoding='utf-8-sig',newline='') as stream:
    requirements={r['id']:r for r in csv.DictReader(stream)}
trace_file=root/'evidence/runs/traceability-input.json'
if trace_file.exists():
    preserved=[]
    existing=root/'docs/sqe/traceability.csv'
    if existing.exists():
        with existing.open(encoding='utf-8-sig',newline='') as stream:
            preserved=[row for row in csv.DictReader(stream) if row['requirement'] not in requirements]
    links={'FR01':'BR01 BR02 BR04','FR02':'BR03','FR03':'BR01 BR04','FR04':'BR01',
           'FR05':'BR04','FR06':'BR02','FR07':'BR03','FR08':'BR03','FR09':'BR03',
           'FR10':'BR03','FR11':'BR03','FR12':'BR03'}
    defects={'FR02':'DEF-002','FR03':'DEF-002','FR05':'DEF-003','FR11':'DEF-001','FR12':'DEF-001 DEF-004'}
    fields=['requirement','business_rules','risk_ids','executed_test_names','executed_tests','passed',
            'failed','status','defects','implementation_pr','owner_validation']
    with (root/'docs/sqe/traceability.csv').open('w',encoding='utf-8',newline='') as stream:
        writer=csv.DictWriter(stream,fieldnames=fields);writer.writeheader()
        for r in json.loads(trace_file.read_text(encoding='utf-8')):
            writer.writerow(dict(requirement=r['id'],business_rules=links[r['id']],risk_ids=requirements[r['id']]['risk_ids'],
                executed_test_names='; '.join(r['executedTestNames']),executed_tests=r['linkedTests'],passed=r['passed'],
                failed=r['failed'],status=r['status'],defects=defects.get(r['id'],''),
                implementation_pr='https://github.com/Jibran3134/sqe-timeoff-management/pull/5',
                owner_validation=('Assigned lead: ' + ('Muhammad Jibran' if int(r['id'][2:]) <= 6 else 'Alishba Nasir') + '; Codex-assisted implementation; personal validation pending')))
        writer.writerows(preserved)
for name in ['student-contributions', 'ownership', 'requirements', 'risk-register', 'risk-matrix', 'estimates', 'access-matrix',
             'state-table', 'decisions-mcc-mcdc', 'traceability', 'defects/pareto',
             'defects/github-issues', 'effort', 'ai-use', 'security/findings',
             'security/remediation', 'security/access-verification', 'security/compliance', 'security/final-passive-findings']:
    file = root / 'docs/sqe' / (name + '.csv')
    if file.exists():
        with file.open(encoding='utf-8-sig', newline='') as stream:
            rows = list(csv.reader(stream))
        if name=='traceability':
            selected=['requirement','business_rules','risk_ids','executed_tests','passed','failed','status','defects','owner_validation']
            indexes=[rows[0].index(field) for field in selected]
            rows=[[row[i] for i in indexes] for row in rows]
        tables.append(dict(title='Record: ' + name, headers=rows[0], rows=rows[1:]))
for name in ['ownership-allocation', 'scope', 'business-rules', 'test-basis', 'test-plan', 'use-cases',
             'mcdc-pairs', 'static-analysis', 'defects/RCA-DEF-001', 'defects/RCA-DEF-003',
             'defects/DEF-005', 'findings/security', 'completion-report', 'coverage-qualification-2026-11-25', 'viva-checklist']:
    file = root / 'docs/sqe' / (name + '.txt')
    if file.exists():
        texts.append(dict(title='Record: ' + name, text=file.read_text(encoding='utf-8-sig')))
output = root / 'evidence/runs/report-records.json'
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(dict(tables=tables, texts=texts), indent=2), encoding='utf-8')
print(f'Prepared {len(tables)} tables and {len(texts)} substantive records for the PDF.')
