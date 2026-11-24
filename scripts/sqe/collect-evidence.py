"""Freeze actual local outputs without caches, credentials, or invented outcomes."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json, shutil

root=Path(__file__).resolve().parents[2]
destination=root/'evidence/assessment/2026-11-24'
if destination.exists():
    raise SystemExit('Snapshot already exists: choose a new destination; do not overwrite evidence.')
destination.mkdir(parents=True)
for source, target in [('evidence/runs','runs'),('coverage/unit','unit-coverage'),
                       ('playwright-report','playwright-report')]:
    folder=root/source
    if folder.exists():
        shutil.copytree(folder,destination/target,ignore=shutil.ignore_patterns('__pycache__'))
readme='''ACTUAL EVIDENCE SNAPSHOT - 24 NOVEMBER 2026

This preserves measurements and failed attempts. RELEASE IS HOLD.
Authoritative final local results: runs/vitest-results.json (245 passing),
runs/unit-results.json (96 passing, enforced coverage gate FAIL),
runs/playwright-results.json (24 passing), unit-coverage/coverage-summary.json.
The generator now merges EP/BVA aliases, producing 111 unique cases. Earlier
totals are historical runs, not additional current test cases.

Qualified performance: runs/performance/results.json, four PASS runs on
8d7d875e2d3f6b67c676eda9fc3613dbede8f8b5, source-integrity.json confirms unchanged
recorded inputs throughout the measurement. Other performance directories are
explicitly invalid-cookie-harness or actual server-crash BEFORE corrections.
They are preserved, not silently included in the qualified result.

Mutation: runs/mutation/mutation.json is final selected-source standard result;
before-improvement and intermediate reports document genuine survivors/retests.
Custom summary includes an unmodified control. Source reuse check is separate.
Static compute-task SUCCESS means analysis completed; quality-gate ERROR is a
real failed quality threshold. Stale error.json records earlier failed attempts,
not a replacement for the timestamped compute-task and quality gate.

Accessibility before/after summaries and full per-screen reports are retained.
Security ZAP safe-mode scan observed synthetic workflows, no active scan invoked.
Repeated passive alert instances are hypotheses, not unique verified exploits.
Dependency-Check did NOT complete: NVD key/data unavailable. npm audit is separate.
Logs ending in failure may include deliberate product regression evidence,
coverage gate failure, or superseded harness attempts. Read names and timestamps.

GitHub CI runs asynchronously; github/ records exact capture times and actual
statuses. A pending job is not a pass. Branch protection is never bypassed.
Student effort/identity/registration/public visibility/viva remain unverified.
No real student or production account data is included. Session fixtures expire.
'''
(destination/'README.txt').write_text(readme,encoding='utf-8')
files=[]
for file in sorted(destination.rglob('*')):
    if file.is_file():
        files.append(dict(file=file.relative_to(destination).as_posix(),bytes=file.stat().st_size,
                          sha256=hashlib.sha256(file.read_bytes()).hexdigest()))
(destination/'manifest.json').write_text(json.dumps(dict(capturedAt=datetime.now(timezone.utc).isoformat(),
    files=files),indent=2),encoding='utf-8')
print(f'Preserved {len(files)} files and SHA256 digests under {destination}')
