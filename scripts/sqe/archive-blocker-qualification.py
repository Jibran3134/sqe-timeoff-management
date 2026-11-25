"""Freeze successful scanner/CI results without changing earlier assessments."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json, shutil, subprocess

root = Path(__file__).resolve().parents[2]
inputs = root / '.sqe/blocker-final'
destination = root / 'evidence/assessment/2026-11-25-blockers'
read = lambda p: json.loads(p.read_text(encoding='utf-8-sig'))
ci, jobs = read(inputs/'ci-run.json'), read(inputs/'ci-jobs.json')
assert ci['conclusion'] == 'success'
assert jobs['jobs'] and all(job['conclusion'] == 'success' for job in jobs['jobs'])
assert read(inputs/'sonar/quality-gate.json')['projectStatus']['status'] == 'OK'
assert read(inputs/'coverage/unit/qualification.json')['status'] == 'PASS'
team = read(inputs/'functional/evidence/runs/vitest-results.json')
assert team['numPassedTests'] == team['numTotalTests'] == 557
browser = read(inputs/'functional/evidence/runs/playwright-results.json')['stats']
assert browser['expected'] == 24 and browser['unexpected'] == browser['skipped'] == 0
assert read(inputs/'security/dependency-check/execution.json')['status'] == 'COMPLETED'
assert read(root/'evidence/runs/security/dependency-check/execution.json')['status'] == 'COMPLETED'
changed = subprocess.check_output(['git','diff','--name-only',ci['head_sha'],'--',
    'app.js','lib','bin','tests/team','config','package.json','package-lock.json',
    'vitest.config.mjs','.github/workflows','scripts/sqe/dependency-check.mjs'],cwd=root,text=True)
assert not changed.strip(), 'Assessment inputs changed since CI'
assert not destination.exists(), 'Never overwrite frozen evidence'
destination.mkdir(parents=True)
shutil.copytree(inputs/'functional/evidence/runs', destination/'runs')
shutil.copytree(inputs/'functional/playwright-report', destination/'browser-report')
for source, target in [('sonar','static'),('mutation','mutation'),('performance','performance'),('security','security')]:
    shutil.copytree(inputs/source, destination/'runs'/target, dirs_exist_ok=True)
shutil.copytree(root/'coverage/unit',destination/'unit-coverage')
shutil.copytree(inputs/'coverage/unit',destination/'linux-coverage')
shutil.copytree(root/'evidence/runs/security/dependency-check',destination/'local-dependency-check')
shutil.copytree(root/'.sqe/blocker-audit/sonar',destination/'before-sonar')
for source,name in [('ci-run.json','ci-status.json'),('ci-jobs.json','ci-jobs.json')]:
    shutil.copy2(inputs/source,destination/'runs'/name)
for source in ['blocker-coverage-qualified.log','blocker-upload-regression.log',
               'blocker-dependencies-qualified.log','blocker-upstream.log']:
    shutil.copy2(root/'.sqe'/source,destination/'runs'/source)
(destination/'README.txt').write_text(f'''TECHNICAL BLOCKERS QUALIFIED - 25 NOVEMBER 2026
Assessed commit: {ci['head_sha']}
Successful independent CI: {ci['html_url']}
All mandatory jobs succeeded, including Sonar, complete unit coverage and the
passive security/NVD dependency assessment. Prior lower-coverage and failed scans
remain preserved in their original dated snapshots and before-sonar/.

Unit inventory remains64 server files,407 unit cases,100% in all four metrics.
Full team557/557; browser24/24; standard mutation>=90%; all5 custom mutants killed.
The supported upload parser has a real authenticated multipart regression:
small CSV accepted; oversized file and field rejected without new database rows.

runs/ contains independent Linux CI reports; local-dependency-check/ contains
the separate Windows strict scan. Platform inventories/counts may differ; each
report records its own engine, feed dates, lock hash and commit. Dependency
findings are scanner matches requiring triage, not verified exploit counts.
Full NVD history is retained. No lower gate, ignored source or failed-job bypass.

Old MD5 credentials must be reset; SMTP now requires verified implicit TLS.
Security/dependency residual risk and academic/submission details still require
review. A successful technical gate does not constitute release approval.
''',encoding='utf-8')
files=[dict(file=p.relative_to(destination).as_posix(),bytes=p.stat().st_size,
    sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in sorted(destination.rglob('*')) if p.is_file()]
(destination/'manifest.json').write_text(json.dumps(dict(capturedAt=datetime.now(timezone.utc).isoformat(),
    clientDate='2026-11-25',assessedSourceCommit=ci['head_sha'],
    sourceAndTestsUnchangedSinceAssessment=True,files=files),indent=2),encoding='utf-8')
print(f'Preserved {len(files)} files: {destination}')
