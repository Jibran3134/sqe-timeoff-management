FULL SERVER UNIT COVERAGE - QUALIFIED 25 NOVEMBER 2026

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
