FOLLOW-UP TO IMMUTABLE 24-NOVEMBER SNAPSHOT

GitHub run 45509677103 assesses code a02aa00948efb99a344d8f7bfb17872984e8a32f.
The completed All team tests job is SUCCESS, including test:team, all24 browser
cases and the complete settled-state accessibility/Lighthouse script. The prior
8b42ad5 job passed its tests/browser cases but failed its audit-animation check;
the source-backed modal timing correction has now passed on Linux as well.

The full-server unit and Sonar gates still FAIL. Other captured jobs may remain
pending/in-progress; those states are not counted as passes. The local original
four-run load series and the independent four-run Linux 8b42ad5 load series pass;
do not mix environments. Standard/custom mutation also passed on Linux 8b42ad5.
NVD qualification remains unavailable, and the protected PR remains BLOCKED.

This follow-up leaves the earlier 417-file snapshot and its hash manifest intact.
The final package adds preserved evidence and corrects packaging so that an
archived browser HTML report is retained while live root caches stay excluded.
Production application logic is unchanged from the qualified reliability build.
The report identifies its measured build; the ZIP contains current .git history.
