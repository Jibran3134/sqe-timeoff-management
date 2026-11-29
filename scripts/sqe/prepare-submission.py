"""Package the current measured report and repository, preserving real Git history."""
from pathlib import Path
import hashlib,json,subprocess,sys,shutil,zipfile
import pymupdf
ROOT=Path(__file__).resolve().parents[2];DIST=ROOT/'dist'
project=json.loads((ROOT/'docs/sqe/project-register.json').read_text())
summary=json.loads((DIST/'assessment-summary.json').read_text())
assert project['section']=='C'
assert [m['rollNumber'] for m in project['members']]==['24i-3134','24i-3176']
source=DIST/'SQE_TimeOff_Report_DRAFT.pdf'
check=pymupdf.open(source);full='\n'.join(p.get_text() for p in check)
assert all(value in full for value in ['24i-3134','24i-3176','HOLD','RC1','RC2','RC3','RC4'])
assert 'HOLD' in check[-1].get_text()
assert any(p.get_images() for p in check),'CFG must be embedded'
destination=DIST/project['submissionPdfFilename'];shutil.copyfile(source,destination)
subprocess.run([sys.executable,str(ROOT/'scripts/sqe/package.py')],cwd=ROOT,check=True)
archive=DIST/project['submissionZipFilename'];shutil.copyfile(DIST/'SQE_TimeOff_Repository_DRAFT.zip',archive)
with zipfile.ZipFile(archive) as z:
 assert z.testzip() is None
 names=z.namelist()
 assert 'sqe-timeoff-management/.git/HEAD' in names
 assert any('/evidence/qualification/2026-11-29-finalization/' in n for n in names)
 assert not any('/.sqe/' in n or '/node_modules/' in n or n.endswith('.sqlite') for n in names)
 assert not any(n.startswith('/') or '..' in Path(n).parts for n in names)
files=[destination,archive];hashes={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
(DIST/'FINAL_SHA256SUMS.txt').write_text('\n'.join(v+'  '+k for k,v in hashes.items())+'\n')
(DIST/'submission-verification.json').write_text(json.dumps(dict(pdf=destination.name,pages=len(check),zip=archive.name,
 releaseDecision='HOLD',groupDetailsConfirmed=True,registrationDetailsLeftUnprovided=True,
 memberReviewUserConfirmed=True,independentIndividualRerunsVerified=False,
 hostedPublicationAuthorized=True,checksums=hashes),indent=2)+'\n')
print(destination);print(archive)
