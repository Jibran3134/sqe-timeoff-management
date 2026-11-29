"""Create an honest draft repository package, preserving .git and excluding secrets/cache."""
from pathlib import Path
import zipfile
import os, subprocess, hashlib

root = Path(__file__).resolve().parents[2]
destination = root / 'dist' / 'SQE_TimeOff_Repository_DRAFT.zip'
excluded = {'node_modules', '.sqe', '.stryker-tmp', 'coverage', 'dist', 'test-results', 'playwright-report', '__pycache__'}
destination.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(destination, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    # An approval-blocked push must not silently omit the reviewed local snapshot.
    # Preserve Git history and identify the uncommitted snapshot separately.
    tracked=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=root).decode('utf-8').split('\0')
    files=[root/name for name in tracked if name]
    for folder, directories, names in os.walk(root/'.git'):
        files.extend(Path(folder)/name for name in names)
    for item in sorted(files):
        relative = item.relative_to(root)
        # Exclude live root caches, but retain reports deliberately frozen below
        # evidence/assessment (including its archived playwright-report folder).
        if relative.parts[0] in excluded or '__pycache__' in relative.parts or item.is_symlink() or not item.is_file():
            continue
        if item.name.endswith(('.sqlite', '.sqlite-wal', '.sqlite-shm', '.sqlite-journal', '.lock')):
            continue
        if relative.parts[:2] == ('evidence', 'runs') or item.name.startswith(('evidence-baseline-', 'evidence-postfix-')):
            continue
        archive.write(item, Path('sqe-timeoff-management') / relative)
    for name in ['SQE_TimeOff_Report_DRAFT.pdf','SQE_TimeOff_Report_DRAFT.html','assessment-summary.json','Project_24i-3134_24i-3176_C.pdf','Project_24i-3134_24i-3176_C_Checklist.pdf','checklist-audit.html']:
        report=root/'dist'/name
        if report.exists(): archive.write(report,name)
with zipfile.ZipFile(destination) as archive:
    names = set(archive.namelist())
    assert 'sqe-timeoff-management/.git/HEAD' in names, 'Git history must be included'
    assert not any('/node_modules/' in n or '/.sqe/' in n for n in names), 'Caches/secrets excluded'
    assert any('/evidence/assessment/' in n for n in names), 'Actual evidence must be included'
    assert archive.testzip() is None, 'Archive CRC verification'
checksums={file.name:hashlib.sha256(file.read_bytes()).hexdigest() for file in [destination,root/'dist/SQE_TimeOff_Report_DRAFT.pdf']}
(root/'dist/SHA256SUMS.txt').write_text('\n'.join(value+'  '+name for name,value in checksums.items())+'\n',encoding='utf-8')
print(destination)
