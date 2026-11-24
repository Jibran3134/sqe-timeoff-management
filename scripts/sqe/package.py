"""Create an honest draft repository package, preserving .git and excluding secrets/cache."""
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[2]
destination = root / 'dist' / 'SQE_TimeOff_Repository_DRAFT.zip'
excluded = {'node_modules', '.sqe', '.stryker-tmp', 'coverage', 'dist', 'test-results', 'playwright-report', '__pycache__'}
destination.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(destination, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for item in sorted(root.rglob('*')):
        relative = item.relative_to(root)
        if any(part in excluded for part in relative.parts) or item.is_symlink() or not item.is_file():
            continue
        if item.name.endswith(('.sqlite', '.sqlite-wal', '.sqlite-shm', '.sqlite-journal', '.lock')):
            continue
        if relative.parts[:2] == ('evidence', 'runs') or item.name.startswith(('evidence-baseline-', 'evidence-postfix-')):
            continue
        archive.write(item, Path('sqe-timeoff-management') / relative)
    report = root / 'dist' / 'SQE_TimeOff_Report_DRAFT.pdf'
    if report.exists():
        archive.write(report, 'SQE_TimeOff_Report_DRAFT.pdf')
with zipfile.ZipFile(destination) as archive:
    names = set(archive.namelist())
    assert 'sqe-timeoff-management/.git/HEAD' in names, 'Git history must be included'
    assert not any('/node_modules/' in n or '/.sqe/' in n for n in names), 'Caches/secrets excluded'
print(destination)
