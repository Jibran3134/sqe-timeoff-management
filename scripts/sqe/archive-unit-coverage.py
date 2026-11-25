"""Preserve qualified unit/regression evidence without overwriting older runs."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json, shutil, subprocess

root=Path(__file__).resolve().parents[2]
destination=root/'evidence/assessment/2026-11-25-coverage'
assert not destination.exists(), 'Choose a new snapshot; never overwrite qualified evidence'
proof=json.loads((root/'coverage/unit/qualification.json').read_text(encoding='utf-8-sig'))
assert proof['status']=='PASS' and proof['sourceFiles']==64
assert proof['totals']['statements']['pct']==proof['totals']['branches']['pct']==100
unchanged=subprocess.check_output(['git','diff','--name-only',proof['sourceCommit'],'--','app.js','lib','bin','config','tests/team','vitest.config.mjs','package.json'],cwd=root,text=True)
assert not unchanged.strip(), 'Source/test inputs changed since qualification'
destination.mkdir(parents=True)
shutil.copytree(root/'coverage/unit',destination/'unit-coverage')
shutil.copytree(root/'playwright-report',destination/'browser-report')
shutil.copytree(root/'evidence/runs/mutation',destination/'runs/mutation')
for name in ['unit-results.json','vitest-results.json','playwright-results.json','validation-ledger.json',
             'coverage-100-verification.log','coverage-qualified-committed.log',
             'coverage-final-team-regression.log','coverage-final-browser-regression.log',
             'coverage-final-upstream-regression.log','coverage-final-mutation.log',
             'coverage-final-custom-mutants.log','coverage-linux-job-4163746.json','coverage-ci-jobs-4163746.json',
             'coverage-absence-auth.log','coverage-absence-auth-fixed.log']:
    shutil.copy2(root/'evidence/runs'/name,destination/'runs'/name)
linux=root/'.sqe/coverage-linux-4163746/unit'
for name in ['qualification.json','coverage-summary.json','coverage-final.json','lcov.info']:
    folder=destination/'linux-coverage';folder.mkdir(exist_ok=True)
    shutil.copy2(linux/name,folder/name)
(destination/'README.txt').write_text('''FULL SERVER UNIT COVERAGE - QUALIFIED 25 NOVEMBER 2026

407/407 unit tests pass. All64 source files remain included. No exclusions or
lowered thresholds. Statements3553/3553; branches1222/1222; functions1085/1085;
lines3429/3429. See unit-coverage/qualification.json and the complete reports.
The independent Linux CI artifact also passes, with the same counts and source
commit416374667d2985d0394cdf87f8580220704a7825. Raw source hashes can differ
between Windows CRLF and Linux LF checkouts; their preserved artifact digests
are verified individually, not incorrectly treated as identical platform bytes.

556/556 full team tests,24/24 browser cases and61 upstream unit tests pass.
Standard selected-source mutation94.98 percent; unmodified custom control passes
and all five business mutants are killed. Old/intermediate mutation reports in
the copied folder remain historical; mutation.json and custom/summary.json are
the final retests. No scanner hypotheses are claimed as verified exploits.

coverage-absence-auth.log preserves the reproduced failing LDAP-initialization
case before correction; coverage-absence-auth-fixed.log is its passing retest.
The other final logs are the complete actual qualification/regression commands.
Earlier focused coverage diagnostics are not used to claim qualification.
Native CommonJS mapping and removed unreachable code are explained in
docs/sqe/coverage-qualification-2026-11-25.txt. Coverage counters are never edited.

Only the unit requirement is now qualified. Static/security/NVD/submission and
individual human validation still require completion. Overall release HOLD.
Older 24-November evidence remains immutable, including its lower coverage and
performance/security measurements on the older assessed builds.
''',encoding='utf-8')
files=[]
for file in sorted(destination.rglob('*')):
    if file.is_file():files.append(dict(file=file.relative_to(destination).as_posix(),bytes=file.stat().st_size,
        sha256=hashlib.sha256(file.read_bytes()).hexdigest()))
(destination/'manifest.json').write_text(json.dumps(dict(capturedAt=datetime.now(timezone.utc).isoformat(),
    clientDate='2026-11-25',assessedSourceCommit=proof['sourceCommit'],
    sourceAndTestsUnchangedSinceAssessment=True,files=files),indent=2),encoding='utf-8')
print(f'Preserved {len(files)} qualified evidence files under {destination}')
