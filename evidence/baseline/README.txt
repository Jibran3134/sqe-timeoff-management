HISTORICAL ASSESSMENT ARCHIVE — NOT NEW-BASELINE QUALIFICATION

Files were copied byte-for-byte from the enclosing workspace on 24 November 2026.
archive-manifest.csv gives original path, repository path, SHA256 and byte length.
The manifest also covers the supplied assignment PDF in docs/sqe/assignment/.
.gitattributes disables newline conversion so hashes survive Git checkout.

Repository-Assessment.txt records the 22 November feasibility assessment, its
assumptions and the exact upstream SHA. Native installation/start/unit attempts
were blocked on the old driver; adapted unit/browser checks used a require-hook.
Those are different execution conditions and must be reported separately.

assessment-audit.json is a historical dependency audit and not a fresh current-tree
audit, a penetration test or a count of independently verified vulnerabilities.
smoke-results.json contains an actual failed canceled/revoke assertion and cookie
observations. The historical supervisor was also admin; the current fixture has
a separate non-admin supervisor. Reproduce defects on the direct driver baseline.

preload.cjs and smoke.cjs are archived provenance only. Their relative paths still
describe the original assessment-runtime location; they are not the supported
team harness and must not be run from this archive. No historical SQLite database
or node_modules is included. Original workspace evidence remains unchanged.
