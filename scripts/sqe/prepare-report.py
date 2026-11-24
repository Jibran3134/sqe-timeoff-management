"""Assemble actual records as PDF appendices, retaining unknown human effort."""
from pathlib import Path
import csv, json

root = Path(__file__).resolve().parents[2]
tables, texts = [], []
for name in ['requirements', 'risk-register', 'risk-matrix', 'estimates', 'access-matrix',
             'state-table', 'decisions-mcc-mcdc', 'traceability', 'defects/pareto',
             'defects/github-issues', 'effort', 'ai-use']:
    file = root / 'docs/sqe' / (name + '.csv')
    if file.exists():
        with file.open(encoding='utf-8-sig', newline='') as stream:
            rows = list(csv.reader(stream))
        tables.append(dict(title='Record: ' + name, headers=rows[0], rows=rows[1:]))
for name in ['scope', 'business-rules', 'test-basis', 'test-plan', 'use-cases',
             'mcdc-pairs', 'static-analysis', 'defects/RCA-DEF-001', 'defects/RCA-DEF-003',
             'defects/DEF-005', 'findings/security', 'completion-report', 'viva-checklist']:
    file = root / 'docs/sqe' / (name + '.txt')
    if file.exists():
        texts.append(dict(title='Record: ' + name, text=file.read_text(encoding='utf-8-sig')))
output = root / 'evidence/runs/report-records.json'
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(dict(tables=tables, texts=texts), indent=2), encoding='utf-8')
print(f'Prepared {len(tables)} tables and {len(texts)} substantive records for the PDF.')
