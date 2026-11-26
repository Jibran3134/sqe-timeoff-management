"""Compose the group-named local HOLD submission from actual generated reports."""
from pathlib import Path
import hashlib,json,subprocess,sys
import pymupdf
ROOT=Path(__file__).resolve().parents[2];DIST=ROOT/'dist'
project=json.loads((ROOT/'docs/sqe/project-register.json').read_text())
assert project['section']=='C' and [m['rollNumber'] for m in project['members']]==['24i-3134','24i-3176']
summary=json.loads((DIST/'assessment-summary.json').read_text())
base=pymupdf.open(DIST/'SQE_TimeOff_Report_DRAFT.pdf')
supplement=pymupdf.open(ROOT/'docs/sqe/security/Section4_Final_Verification.pdf')
appendix=pymupdf.open();page=appendix.new_page()
page.insert_textbox(pymupdf.Rect(45,55,550,760),'''HISTORICAL SECTION4 VERIFICATION APPENDIX

The following supplement preserves the original defensive assessment and rubric
verification captured BEFORE the later local security corrections. Its counts,
source assumptions and open statuses are historical. It is not evidence that
those defects remain unfixed in the latest local build.

Current authoritative status is in the main report's final qualification table,
docs/sqe/security/remediation.csv and docs/sqe/final-submission-status.txt.
Fresh post-correction reports: evidence/qualification/2026-11-26/.
Original scanner/test reports are preserved rather than edited into passing data.

The final release decision and actual-versus-target table follow this appendix.
''',fontsize=12)
base.insert_pdf(appendix);base.insert_pdf(supplement)
decision=pymupdf.open();page=decision.new_page();lines=['FINAL RELEASE DECISION: HOLD','',
 'Muhammad Jibran (24i-3134) | Alishba Nasir (24i-3176) | Section C','',
 'ACTUAL VERSUS TARGET']
for criterion,target,actual,status in summary['releaseCriteria']:
    lines += ['',criterion,'Target: '+target,'Actual: '+str(actual),'Decision: '+status]
lines += ['', 'Local qualification does not authorize bypassing protected GitHub checks.',
 'Current hosted security/aggregate failure still requires an authorized upload',
 'and successful rerun. Registration/deadline/student hours and individual',
 'validation remain pending. No fabricated ownership or risk acceptance.',
 'Source/evidence export and public visibility require explicit authorization.',
 'See docs/sqe/final-submission-status.txt and security/remediation.csv.',
 'HOLD remains the final decision until the pending items are completed.']
text='\n'.join(lines)
# Story provides automatic pagination for the final decision instead of clipping.
import html
story=pymupdf.Story(html='<h1>Final release decision: HOLD</h1><pre>'+html.escape(text)+'</pre>',user_css='body{font:10pt sans-serif}h1{font-size:18pt}pre{white-space:pre-wrap;font:9pt monospace}')
writer=pymupdf.DocumentWriter(str(DIST/'release-decision.pdf'));box=pymupdf.paper_rect('a4');more=True
while more:
    device=writer.begin_page(box);more,_=story.place(box+(35,35,-35,-35));story.draw(device);writer.end_page()
writer.close();decision=pymupdf.open(DIST/'release-decision.pdf');base.insert_pdf(decision)
destination=DIST/project['submissionPdfFilename'];base.save(destination)
check=pymupdf.open(destination);full='\n'.join(p.get_text() for p in check)
assert all(value in full for value in ['24i-3134','24i-3176','HOLD','RC1','RC2','RC3','RC4'])
assert 'HOLD' in check[-1].get_text()
subprocess.run([sys.executable,str(ROOT/'scripts/sqe/package.py')],cwd=ROOT,check=True)
import shutil
zipfile=DIST/project['submissionZipFilename'];shutil.copyfile(DIST/'SQE_TimeOff_Repository_DRAFT.zip',zipfile)
files=[destination,zipfile]
(DIST/'FINAL_SHA256SUMS.txt').write_text('\n'.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name for p in files)+'\n')
(DIST/'submission-verification.json').write_text(json.dumps(dict(pdf=destination.name,pages=len(check),zip=zipfile.name,
 releaseDecision='HOLD',groupDetailsConfirmed=True,registrationAndIndividualValidationPending=True,
 hostedPublicationAuthorized=False,checksums={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files}),indent=2)+'\n')
print(destination);print(zipfile)
