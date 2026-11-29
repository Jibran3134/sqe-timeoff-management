"""Index actual Section 4 evidence and source-backed defensive findings. No scanner is simulated."""
from pathlib import Path
from datetime import datetime, timezone
from collections import deque, Counter
import argparse, csv, hashlib, json, posixpath, re, subprocess
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--evidence-dir',default='evidence/security-review/2026-11-26')
args=parser.parse_args()
OUT = ROOT / args.evidence_dir
DOC = ROOT / 'docs/sqe/security'
DOC.mkdir(parents=True, exist_ok=True)
def read(p):
    return json.loads(p.read_text(encoding='utf-8-sig'))
def write_csv(p, rows, fields=None):
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields or list(rows[0])); writer.writeheader(); writer.writerows(rows)
def rel(p): return p.relative_to(ROOT).as_posix()
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()

lock = read(ROOT/'package-lock.json'); packages = lock['packages']; lock_hash = digest(ROOT/'package-lock.json')
execution_file = OUT/'dependency-check/execution.json'
execution = read(execution_file) if execution_file.exists() else {}
if execution.get('status') != 'COMPLETED':
    raise SystemExit('Current Dependency-Check has not completed: preserve the actual blocker; no old report promoted')
assert execution['lockfileSha256'] == lock_hash, 'Dependency report must match exact current lockfile'
scan = read(OUT/'dependency-check/dependency-check-report.json')

# Trace exact locked instances back to direct runtime/development roots, including
# packages used by both. Installation metadata alone can mislabel shared modules.
def resolve(parent, name):
    directory = parent
    while True:
        candidate = posixpath.join(directory, 'node_modules', name)
        if candidate in packages: return candidate
        if not directory: return None
        directory = posixpath.dirname(directory)
roots = {key: [] for key in packages}
for kind in ['dependencies','devDependencies']:
    for name in packages[''].get(kind, {}):
        start = resolve('',name)
        if not start: continue
        queue=deque([start]); seen=set()
        while queue:
            key=queue.popleft()
            if key in seen: continue
            seen.add(key); roots[key].append(kind+':'+name)
            for child in {**packages[key].get('dependencies',{}), **packages[key].get('optionalDependencies',{}), **packages[key].get('peerDependencies',{})}:
                target=resolve(key,child)
                if target: queue.append(target)

# Reviewed feature boundaries. Conditional findings stay open; none is silently
# suppressed or declared a false positive merely because a control exists.
POLICY = {}
def policy(names, component, surface, basis, correction, priority='P2'):
    for name in names.split(): POLICY[name]=(component,surface,basis,correction,priority)
policy('express body-parser qs path-to-regexp proxy-addr send serve-static cookie on-headers morgan',
       'HTTP stack','Potentially reachable: public login and authenticated workflow HTTP processing',
       'app.js installs parsers/logging/static middleware; lib/route/calendar.js passes submitted redirect_back_to to redirect; route patterns are source-defined',
       'Upgrade Express 4 and matching parser/session/static dependency families to vendor-patched compatible versions; constrain redirect destinations; rerun form/role/browser regressions','P1')
policy('passport','Authentication','Reachable authentication subsystem; session lifecycle requires correction',
       'lib/route/login.js calls req.logIn/req.logout; Passport 0.3.2 lib/http/request.js stores user in existing req.session without regenerate',
       'Upgrade to maintained Passport; adapt async logout and regenerate/destroy session at authentication transitions; test old-session invalidation','P1')
policy('handlebars express-handlebars','Template rendering','Runtime renderer; untrusted template/AST input not found in selected workflows',
       'app.js selects repository views; lib/email.js constructs source-defined views/email paths; triple braces wrap rendered repository body; users supply data rather than template source',
       'Upgrade compatible renderer and Handlebars versions together; keep template/AST/partial definitions trusted; test escaping and authenticated rendered screens','P1')
policy('sequelize dottie validator','Persistence and validation','Runtime query/validation dependency; advisory-specific sink required',
       'lib/route/validator/leave_request.js normalizes fields; requests.js selects records from supervised queue; models build ORM where objects; no blanket proof for every legacy route',
       'Plan supported Sequelize migration with operator aliases disabled and explicit scalar validation; upgrade validator; regression-test tenant/user scoping and all state transitions','P1')
policy('csv csv-parse lodash lodash.template','CSV import/export and supporting code','Authenticated administrative import/export; possible parser resource/input risk',
       'lib/model/user_importer.js consumes uploaded CSV; lib/route/users/index.js bounds multipart input; a file-size limit does not prove freedom from parser complexity problems',
       'Migrate the CSV API and parser family together; keep resource bounds and schema validation; verify quoted/duplicate headers and malformed input with bounded ordinary fixtures','P1')
policy('nodemailer','Mail transport','Disabled in checked-in synthetic configuration; production SMTP is a conditional surface',
       'config/app.json send_emails=false; lib/email.js uses direct SMTP with secure/requireTLS/certificate verification; sendmail transport not selected',
       'Upgrade supported Nodemailer with address validation before enabling mail; retain verified TLS and test transport configuration; do not claim TLS fixes parser advisories','P1')
policy('nconf async minimist','Startup configuration','Runtime dependency; configuration is sourced from local files/CLI, not a public configuration-set endpoint in reviewed workflows',
       'lib/config.js installs argv and local JSON stores; no request body is forwarded to nconf.set in selected workflow routes',
       'Upgrade configuration/parser dependency family; keep configuration keys administrator-controlled and reject prototype-sensitive keys','P2')
policy('moment moment-timezone','Date processing','Workflow date handling and ORM dependency',
       'leave_request.js validates normalized date fields; calendar.js parses query year; selected fixed date formats reduce but do not remove regex/parser exposure',
       'Upgrade compatible date packages and timezone data; bound strings and preserve date/day-part/allowance regressions','P1')
policy('joi hoek','Input schema validation','Runtime validation; attacker-influenced values are processed with source-defined schemas',
       'lib/route/validator/leave_request.js and lib/model/leave_request_parameters.js construct schemas internally; untrusted schema definition not identified',
       'Migrate Joi/Hoek as a family; validate compatibility with error formatting and boundary/data-generator tests','P1')
policy('form-data tough-cookie json-schema','Outbound request support','Mostly test/legacy clients; request-promise is dev; installed tree may have runtime consumers',
       'package.json request-promise is development-only; dependency root paths in this ledger identify any production-classified consumers',
       'Replace deprecated request clients; upgrade supported transitive parents; do not expose arbitrary outbound URLs or prototype-sensitive cookie/schema input')
policy('adm-zip ws tmp','Legacy browser automation','Selenium/old test tooling; not selected application HTTP handlers',
       'package.json selenium-webdriver and upstream t/ browser suite; team browser tests use Playwright; dependency roots distinguish additional consumers',
       'Remove or upgrade obsolete Selenium dependency after preserving upstream evidence; isolate tooling and forbid untrusted archives/workspaces')
policy('diff flat js-yaml yargs-parser','Test and command tooling','Usually upstream Mocha/CLI parsing; root ledger controls actual runtime/development classification',
       'package.json test:upstream invokes Mocha; controlled repository test/config files are the expected inputs',
       'Upgrade supported tool parents and lockfile; execute only trusted test/config files; rerun upstream and team suites')
policy('tar','Native dependency installation','Install-time archive extraction, not a leave workflow endpoint',
       'sqlite3 install/prebuild dependency chain uses tar; lockfile roots are recorded; archive input normally comes from package distribution',
       'Upgrade sqlite3/install-tool parent with compatible native bindings; use trusted pinned artifacts; rebuild/install in an isolated environment')
policy('sequelize-cli','Database migration tooling','Declared runtime dependency but used by explicit migration/maintenance commands',
       'package.json db-update invokes sequelize CLI with repository-owned migration/config paths; it is not mounted as an HTTP route',
       'Upgrade CLI in step with the ORM migration; keep migration/config paths trusted and verify fresh-database migrations and seeding')
policy('uuid','Identifiers','Runtime identifiers; advisory trigger must be matched to usage',
       'package.json and locked dependency roots; uses must be checked for UUID buffer/entropy API preconditions',
       'Migrate compatible UUID API and verify identifier/token consumers; keep security tokens on crypto.randomBytes')
policy('ansi-regex brace-expansion braces decode-uri-component es5-ext micromatch minimatch path-parse xml2js',
       'Transitive parsers and tooling','Conditional on untrusted regex/glob/URI/XML input; package roots recorded separately',
       'Locked dependency-root inventory identifies runtime and development consumers; no selected leave endpoint accepts glob/regex/XML configuration directly',
       'Upgrade affected top-level parents; constrain data before parser calls; retain install/build/test regression evidence')

inventory=[]; component_rows=[]; advisory_rows=[]
for dep in scan['dependencies']:
    purl=next((p.get('id','') for p in dep.get('packages',[]) if p.get('id','').startswith('pkg:npm/')),'')
    name_version=unquote(purl.removeprefix('pkg:npm/'))
    if '@' in name_version: name,version=name_version.rsplit('@',1)
    else:
        name,_,version=dep.get('fileName','').rpartition(':')
    matches=[key for key,value in packages.items() if key and key.rsplit('node_modules/',1)[-1]==name and value.get('version')==version]
    dep_roots=sorted({item for key in matches for item in roots[key]})
    runtime=[v.split(':',1)[1] for v in dep_roots if v.startswith('dependencies:')]
    dev=[v.split(':',1)[1] for v in dep_roots if v.startswith('devDependencies:')]
    common=dict(package=name or dep.get('fileName'),version=version,scanner_component=dep.get('fileName',''),
        scanner_path=dep.get('filePath',''),lock_paths=';'.join(matches),runtime_roots=';'.join(runtime),development_roots=';'.join(dev))
    inventory.append(common)
    vulnerabilities=dep.get('vulnerabilities',[])
    if not vulnerabilities: continue
    assert matches and dep_roots, 'Unresolved flagged dependency context: '+name+'@'+version
    if name not in POLICY: raise AssertionError('Missing reviewed dependency policy: '+name)
    component,surface,basis,correction,priority=POLICY[name]
    if not runtime:
        surface='Development/tooling-only dependency roots; '+surface
        priority='P2'
    scores={'CRITICAL':4,'HIGH':3,'MEDIUM':2,'MODERATE':2,'LOW':1}
    maxseverity=max((str(v.get('severity','UNKNOWN')).upper() for v in vulnerabilities),key=lambda x:scores.get(x,0))
    component_rows.append({**common,'advisory_associations':len(vulnerabilities),'maximum_scanner_severity':maxseverity,
        'component':component,'reachability_review':surface,'source_evidence':basis,'recommended_correction':correction,
        'priority':priority,'risk_ids':'R07 R10' if name=='passport' else 'R07','status':'REVIEWED_OPEN; no owner risk acceptance or exploit claim'})
    for v in vulnerabilities:
        applicability='Conditional; feature and input requirements in vendor advisory must be preserved in upgrade regression'
        description=v.get('description','').lower()
        if name=='passport': applicability='Authentication path present; source review confirms legacy session manager does not regenerate session on login'
        elif name=='sequelize' and 'oracle' in description: applicability='Not applicable to assessed SQLite dialect; keep match for other supported deployment dialects; no suppression added'
        elif name=='nodemailer' and 'sendmail' in description: applicability='Sendmail transport not configured; mail is disabled locally; conditional on a future transport change'
        elif name in ['handlebars','express-handlebars'] and any(s in description for s in ['template','ast','partial']): applicability='Template/AST/partial attack precondition not identified in selected source-defined views; do not equate untrusted data with untrusted template source'
        elif name=='qs' and any(s in description for s in ["comma: true","comma: 'true'","arrayformat",'encodevaluesonly']): applicability='Specific non-default comma/stringify options required; no such configuration found in selected application source; parent/library invocation still needs migration tests'
        elif name=='nconf': applicability='Untrusted configuration key required; selected workflows do not call nconf.set with request input'
        elif not runtime: applicability='Development/tooling context; no application runtime root in current lock graph; maintain isolation and upgrade'
        refs=[r.get('url','') for r in v.get('references',[]) if r.get('url')]
        advisory_rows.append({**common,'advisory':v['name'],'source':v.get('source'),
            'scanner_severity':v.get('severity'),'applicability':applicability,
            'root_cause':re.sub(r'\s+',' ',v.get('description',''))[:900],
            'likely_impact':';'.join(v.get('cwes',[]))+'; '+json.dumps({key:value for key,value in v.get('cvssv3',{}).items() if key.endswith('Impact')})+'; conditional on advisory input/feature preconditions',
            'source_evidence':basis,'recommended_correction':correction,'risk_ids':'R07',
            'priority':priority,'status':'REVIEWED; unremediated unless feature-specific not applicable as stated',
            'vendor_references':';'.join(refs),'raw_report':rel(OUT/'dependency-check/dependency-check-report.json')})
assert len(inventory)==execution['dependencies']
assert len(component_rows)==execution['vulnerableDependencies']
warnings=[dict(observation=line.strip(),impact='Scanner coverage/metadata warning; inspect raw log; not counted as a vulnerability or silently waived',
               evidence=rel(OUT/'dependency-check/execution.log'))
          for line in (OUT/'dependency-check/execution.log').read_text(encoding='utf-8-sig').splitlines() if '[WARN]' in line]
write_csv(DOC/'dependency-warnings.csv',warnings,['observation','impact','evidence'])
write_csv(DOC/'checked-packages.csv',inventory)
write_csv(DOC/'dependency-components.csv',component_rows)
write_csv(DOC/'dependency-advisories.csv',advisory_rows)

passive=OUT/'passive'; summary=read(passive/'summary.json')
assert summary['zapMode']=='safe' and summary['proxiedBrowserExitCode']==0 and summary['queueRemaining']==0
activity=read(passive/'scope-and-activity.json')
assert not activity['active']['scans'] and not activity['spider']['scans']
assert activity['scope']['context']['inScope']=='true'
assert summary['scanOnlyInScope'] is True
assert not any('/ascan/action/' in p or '/spider/action/' in p for p in activity['apiCalls'])
alerts=read(passive/'zap-alerts.json')['alerts']
assert all(urlsplit(a.get('url','')).hostname=='host.docker.internal' for a in alerts),'Unexpected out-of-scope passive alerts'
GROUPS={
 '10020':('Framing policy absent','app.js sets no framing/CSP header; views/layouts/main.hbs has no frame-ancestors policy','Medium','A third-party frame could facilitate clickjacking; no framing attack executed','Set CSP frame-ancestors and X-Frame-Options compatible with the deployment'),
 '10021':('MIME sniffing policy absent','app.js installs express.static without a nosniff header','Low','Browser MIME sniffing protection is not explicitly enforced','Set X-Content-Type-Options: nosniff before static middleware and verify asset MIME types'),
 '10038':('Content Security Policy absent','app.js does not set CSP; templates include legacy inline script/style','Medium','Reduced defense against script injection; no XSS exploitation claimed','Inventory required script/style/font origins; introduce report-only CSP then enforce reviewed nonces/hashes'),
 '10202':('No anti-CSRF token observed','Forms and app.js have no CSRF token middleware; SameSite cookie policy is implicit','Medium','Unwanted state-changing requests may be possible under browser/site preconditions; not exploited','Add maintained synchronizer-token protection to unsafe methods and validate expected origin; retain UI/HTTP contract tests'),
 '10010':('HttpOnly cookie observation','withSession.js delegates to express-session defaults; new Set-Cookie headers independently measured','Low','Script-readable cookies if an affected cookie lacks HttpOnly; distinguish non-session cookies','Set HttpOnly explicitly for session cookie; triage cookie name and actual server header'),
 '10011':('Secure cookie policy absent on local HTTP','withSession.js has no cookie.secure configuration; tested service uses HTTP','Low','Expected on local HTTP; production HTTP exposure could disclose a session','Require HTTPS and Secure cookies in production; configure a narrowly trusted proxy'),
 '10054':('SameSite attribute not explicitly supplied','withSession.js does not configure SameSite; browser Lax default is not server configuration','Low','Browser/version-dependent cross-site cookie behavior; defense-in-depth gap','Configure SameSite=Lax or Strict as appropriate and verify raw Set-Cookie'),
 '10037':('Framework disclosure observation','app.js disables x-powered-by in current source; compare current observed header','Low','Framework fingerprinting if a different response/component still supplies it','Keep app.disable(x-powered-by); verify specific response before reopening an old finding'),
 '10096':('Timestamp information disclosed','Source-defined JavaScript/static content includes date-like numeric values','Informational','Potentially benign metadata; no confidentiality impact established','Review cited field; remove only if it discloses sensitive operational data'),
 '10098':('Cross-domain policy/header observation','Review response headers and configured external resources in the cited static page','Low','Conditional browser policy weakness; no cross-origin data disclosure demonstrated','Restrict resource origins and apply appropriate cross-origin response policy'),
 '10049':('Cache policy observation','Authenticated HTML is not explicitly marked no-store by app.js','Low','Shared/browser caches may retain sensitive rendered content depending on cache policy','Set private/no-store for authenticated responses while keeping static caching separate'),
 '10003':('Bundled JavaScript library advisory match','public/js/jquery.min.js identifies jQuery 1.11.2; public/js/bootstrap.min.js identifies Bootstrap 3.3.4; vendored files are outside npm lockfile inventory','Medium','Potential client-side injection/prototype pollution if the vulnerable API receives attacker-controlled content; no payload executed','Migrate bundled jQuery and Bootstrap to maintained compatible versions; verify datepicker/modals/popovers and safe DOM rendering'),
 '10027':('Benign comments matched generic keywords','public/js/global.js and bootstrap-datepicker.js contain ordinary developer comments matching QUERY/USER/FROM/LATER; sampled evidence is not a credential','Informational','No sensitive disclosure established for recorded snippets','Keep developer comments unless sensitive content is identified; do not count keyword matches as vulnerabilities'),
 '10111':('Authentication request recognized','Normal POST /login uses the expected username/password form fields','Informational','Successful recognition of the designated synthetic login; not a vulnerability','Retain authentication telemetry and exclude passwords/cookie values from human-readable access records'),
 '10112':('Session response recognized','Normal login sets connect.sid; attributes are reviewed separately','Informational','Session mechanism recognized; not itself a vulnerability','Review actual Set-Cookie attributes in ui-access records'),
 '10109':('Interactive application recognized','Source-defined modal/notification links use JavaScript UI interactions','Informational','Technology observation; no security impact established','No correction required for this observation'),
}
passive_rows=[]; seen=set()
for a in alerts:
    u=urlsplit(a.get('url',''))
    if u.hostname!='host.docker.internal': continue
    rule=str(a.get('pluginId',''));key=(rule,u.path,a.get('param',''))
    if key in seen: continue
    seen.add(key)
    title,cause,severity,impact,fix=GROUPS.get(rule,(a.get('name','Passive observation'),
        'Response/content observation corroborated by recorded passive evidence; exact application trigger remains conditional',
        a.get('risk','Informational'),'Potential impact as described by passive rule; no exploit verification',a.get('solution','Review vendor guidance')))
    passive_rows.append(dict(rule=rule,component=u.path,parameter=a.get('param',''),finding=title,
        evidence=a.get('evidence','')[:1000],root_cause=cause,severity=severity,scanner_risk=a.get('risk'),
        confidence=a.get('confidence'),likely_impact=impact,risk_ids='R07 R10',recommended_correction=fix,
        status='INFORMATIONAL_REVIEWED' if rule in ['10027','10111','10112','10109'] else 'REVIEWED_OPEN_OBSERVATION; not a verified exploit',raw_report=rel(passive/'zap-alerts.json')))
write_csv(DOC/'passive-findings.csv',passive_rows, ['rule','component','parameter','finding','evidence','root_cause','severity','scanner_risk','confidence','likely_impact','risk_ids','recommended_correction','status','raw_report'])

ui=[read(p) for p in sorted((passive/'ui-access').glob('SEC-UI-*.json'))]
assert len(ui)==6 and all(x['passed'] for x in ui),'All six normal UI access checks required'
write_csv(DOC/'access-verification.csv',[dict(id=x['id'],role=x['role'],workflow=x['workflow'],action=x['action'],expected=x['expected'],actual=x['actual'],status='PASS' if x['passed'] else 'FAIL',evidence=rel(passive/'ui-access'/f"{x['id']}.json"),screenshot=x['screenshot']) for x in ui])
cookie=ui[0]['cookieAttributes']
assert cookie['serverHttpOnly'] and not cookie['serverSecure'] and cookie['serverSameSite']=='absent'
source_findings=[
 ('SF01','Session signing secret','High','lib/middleware/withSession.js embeds the shared signing secret rather than loading an installation-specific value',
  'All installations share signing material; signature integrity is weakened. Knowing it alone does not reveal an authenticated server-stored session ID',
  'Load a random secret with at least 32 bytes of entropy from a secret provider; fail closed in production; support controlled key rotation and invalidate old sessions','R10','lib/middleware/withSession.js','SOURCE_CONFIRMED_OPEN'),
 ('SF02','Session cookie deployment policy','Medium','Cookie options are omitted; raw Set-Cookie has HttpOnly but no Secure or SameSite; Chrome reports its Lax default',
  'Secure=false is expected on tested HTTP. An HTTPS production deployment needs explicit Secure/SameSite policy; reverse-proxy behavior is untested',
  'Set HttpOnly and SameSite explicitly; require Secure in production over HTTPS; trust only the known TLS proxy; assert raw response headers after deployment','R10','lib/middleware/withSession.js;'+rel(passive/'ui-access/SEC-UI-01.json'),'PARTIAL_CONTROL; LOCAL_HTTP_EXPECTED; PRODUCTION_OPEN'),
 ('SF03','CSRF protection on workflow forms','Medium','Passive rule10202 and source-defined forms expose no synchronizer token middleware or origin policy; SameSite is not explicit',
  'Potential unwanted leave booking/decision if a browser sends its session in an attacker-induced request. Browser/site preconditions have not been exercised',
  'Add maintained CSRF tokens for unsafe methods and validate trusted origins; retain normal form compatibility and explicit SameSite defense in depth','R01 R10','app.js;views/requests.hbs;lib/route/calendar.js;'+rel(passive/'zap-alerts.json'),'SOURCE_AND_PASSIVE_OBSERVATION; NOT_EXPLOITED'),
 ('SF04','Anti-framing header','Medium','No CSP frame-ancestors or X-Frame-Options header on normal login response',
  'Potential clickjacking of sensitive UI under framing prerequisites; no framing attack was performed',
  'Set a deployment-appropriate frame-ancestors directive and compatible X-Frame-Options; verify normal screens','R10','app.js;'+rel(passive/'ui-access/SEC-UI-01.json'),'SOURCE_AND_HEADER_CONFIRMED_OPEN'),
 ('SF05','Content Security Policy','Medium','No CSP header is configured; legacy templates include inline assets',
  'Reduced defense if script/content injection occurs; no XSS demonstrated',
  'Inventory required origins; trial report-only policy then use reviewed hashes/nonces and restrict script/frame sources','R07 R10','app.js;views/layouts/main.hbs;'+rel(passive/'zap-alerts.json'),'SOURCE_AND_HEADER_CONFIRMED_OPEN'),
 ('SF06','MIME sniffing header','Low','No X-Content-Type-Options header installed before static middleware',
  'Browser MIME sniffing protection is absent for the observed responses',
  'Set nosniff before static handling and verify asset Content-Type values','R10','app.js;'+rel(passive/'zap-alerts.json'),'SOURCE_AND_HEADER_CONFIRMED_OPEN'),
 ('SF07','Vendored jQuery1.11.2 and Bootstrap3.3.4','Medium','Static file version banners agree with passive rule10003; these files are outside package-lock scanning',
  'Client-side vulnerable APIs may enable injection/prototype pollution with attacker-controlled input; version match is not exploitation proof',
  'Migrate compatible maintained libraries and datepicker integration; verify modal/keyboard/popover/escaping behavior','R07','public/js/jquery.min.js;public/js/bootstrap.min.js;'+rel(passive/'zap-alerts.json'),'VERSION_MATCH_CONFIRMED; CONDITIONAL_REACHABILITY'),
 ('SF08','Passport authentication session lifecycle','Medium','Passport0.3.2 writes the serialized user into the existing session; login.js calls req.logIn without regeneration',
  'Potential session fixation if a pre-authentication ID can be planted or acquired; no planting or replay is part of this Section4 assessment',
  'Migrate maintained Passport and async logout; regenerate at login and destroy at logout; verify ordinary transitions and isolated invalidation regressions','R10','lib/route/login.js;node_modules/passport/lib/http/request.js;package-lock.json','SOURCE_AND_ADVISORY_CONFIRMED; NOT_EXPLOITED'),
 ('SF09','Password reset token lifecycle','Medium','HMAC token is bound to current credential but has no issued-at/expiry or independent one-use record; crypto_secret is in checked-in config',
  'A leaked reset URL can remain usable until a credential/key change. Shared HMAC key alone is insufficient without the stored credential input',
  'Use random short-lived server-hashed one-use tokens; externalize reset secret; invalidate tokens and review existing sessions after reset','R10','lib/model/db/user.js;config/app.json','SOURCE_CONFIRMED_OPEN; EXPIRY_NOT_DYNAMICALLY_TESTED'),
 ('SF10','Flagged locked dependency families','High','Exact-version scanner findings mapped to root packages and feature preconditions in dependency-advisories.csv',
  'Potential server/parser/query/template/tooling integrity or availability effects depend on each advisory; counts do not prove independent exploitable defects',
  'Apply P1 runtime-family upgrades first with compatibility regressions, then tooling/install-time changes; rerun full required gates and fresh dependency analysis','R07',rel(DOC/'dependency-advisories.csv'),'REVIEWED_OPEN; NO_RISK_ACCEPTANCE'),
 ('SF11','Booking return-location handling','Medium','calendar.js passes submitted redirect_back_to to redirect_with_session, which forwards to res.redirect without an internal-path allowlist',
  'Potential redirect to an untrusted site/phishing destination after booking; dataflow is source-confirmed, no external redirect was executed',
  'Allow only known local relative return paths; reject protocol-relative and external URLs; upgrade Express redirect handling','R06 R10','lib/route/calendar.js;lib/middleware/session_aware_redirect.js','SOURCE_DATAFLOW_CONFIRMED; NOT_EXPLOITED'),
]
write_csv(DOC/'findings.csv',[dict(id=i,component=c,severity=s,root_cause=cause,likely_impact=impact,
    risk_ids=risk,recommended_correction=fix,evidence=evidence,status=status)
    for i,c,s,cause,impact,fix,risk,evidence,status in source_findings])
controls=[
 dict(control='Role-based access control',expected='Employees submit own leave and cannot decide requests; supervisors decide only supervised pending requests',
      actual='Six normal UI checks pass; prior four endpoint checks preserved separately; request list and action use supervised-user filtering',
      outcome='PASS for reviewed workflow permissions; broader authorization audit not claimed',source='lib/route/requests.js;lib/model/mixin/user/absence_aware.js;lib/route/calendar.js',evidence=rel(DOC/'access-verification.csv')),
 dict(control='Session cookie attributes',expected='HttpOnly; explicit SameSite; Secure on HTTPS; no reliance on browser defaults',
      actual='Raw HttpOnly present; raw Secure and SameSite absent; Chrome shows default Lax; local transport HTTP',
      outcome='PARTIAL; local HttpOnly passes; deployment policy remains open',source='lib/middleware/withSession.js;app.js',evidence=rel(passive/'ui-access/SEC-UI-01.json')),
 dict(control='Password storage and verification',expected='Random per-password salt; slow KDF; constant-time comparison; old MD5 rejected',
      actual='Source uses salted scrypt N32768/r8/p3 and timingSafeEqual; existing test rerun verifies same-password salts differ and wrong/legacy credentials fail',
      outcome='PASS tested password control; rate limiting and reset expiry are separate open reviews',source='lib/model/db/user.js',evidence=rel(OUT/'control-unit-results.json')),
 dict(control='SMTP transport policy',expected='Email disabled in synthetic tests; production configuration forces verified TLS',
      actual='send_emails=false; source forces secure/requireTLS/rejectUnauthorized; existing test checks transport options',
      outcome='PASS configuration and isolated test; external SMTP handshake not tested',source='config/app.json;lib/email.js',evidence=rel(OUT/'control-unit-results.json')),
 dict(control='Framework response header',expected='No X-Powered-By on observed responses',actual='app.disable(x-powered-by) agrees with absent header on current login response',
      outcome='PASS current response; historical older alerts remain historical',source='app.js',evidence=rel(passive/'ui-access/SEC-UI-01.json')),
]
unit=read(OUT/'control-unit-results.json');assert unit['success'] and unit['numFailedTests']==0 and unit['numPassedTests']>=31
write_csv(DOC/'controls-review.csv',controls)
browser=read(passive/'playwright-results.json');stats=browser['stats']
assert stats['unexpected']==0 and stats['skipped']==0 and stats['expected']==26
source_delta=subprocess.check_output(['git','diff','--name-only',execution['sourceCommit'],'--','app.js','lib','bin','config','package.json','package-lock.json'],cwd=ROOT,text=True).splitlines()
result=dict(clientDate='2026-11-26',generatedAt=datetime.now(timezone.utc).isoformat(),
    assessedSourceCommit=execution['sourceCommit'],lockfileSha256=lock_hash,productionSourceChanged=bool(source_delta),sourceChangesSinceCommit=source_delta,
    normalUiAccessChecksPassed=6,proxiedUiTestsPassed=stats['expected'],controlUnitTestsPassed=unit['numPassedTests'],zapSafeMode=True,
    activeScans=0,spiders=0,passiveQueueRemaining=0,rawPassiveAlerts=len(alerts),
    deduplicatedLocalObservations=len(passive_rows),dependencyScanStatus=execution['status'],
    checkedDependencyEntries=len(inventory),flaggedDependencyEntries=len(component_rows),advisoryAssociations=len(advisory_rows),
    dependencyAnalyzerWarnings=len(warnings),
    dependencyPriorityCounts=dict(Counter(x['priority'] for x in component_rows)),
    section4Assessment='COMPLETE_WITH_FINDINGS',securityReleaseDecision='HOLD',
    limitations=['No active scanning or exploitation performed','No production or external systems tested',
      'Review is not a penetration test or proof of absence of vulnerabilities',
      'Dependency advisories remain unremediated; no owner acceptance is fabricated',
      'HTTPS/proxy/cookie deployment behavior requires a separate configured deployment retest',
      'Both students must independently validate AI-assisted work'])
(OUT/'assessment-summary.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
inputs=[ROOT/'package.json',ROOT/'package-lock.json',ROOT/'app.js',ROOT/'lib/middleware/withSession.js',ROOT/'lib/route/requests.js',
        ROOT/'lib/model/mixin/user/absence_aware.js',ROOT/'lib/route/calendar.js',ROOT/'lib/model/db/user.js',ROOT/'lib/email.js',
        ROOT/'config/app.json',ROOT/'tests/team/e2e/defensive-security.spec.cjs',ROOT/'scripts/sqe/security.mjs',ROOT/'scripts/sqe/dependency-check.mjs',Path(__file__),
        ROOT/'node_modules/passport/lib/http/request.js']
records=[ROOT/'docs/sqe/access-matrix.csv',ROOT/'docs/sqe/risk-register.csv',ROOT/'docs/sqe/traceability.csv',
         ROOT/'docs/sqe/ai-use.csv',ROOT/'docs/sqe/findings/security.txt',ROOT/'docs/sqe/completion-report.txt',
         ROOT/'docs/sqe/RUNBOOK.txt',ROOT/'docs/sqe/prompts/2026-11-26-defensive-security.txt']
files=inputs+records+[p for p in OUT.rglob('*') if p.is_file() and p.name!='manifest.json']+[p for p in DOC.glob('*') if p.is_file()]
(OUT/'manifest.json').write_text(json.dumps(dict(sourceCommit=execution['sourceCommit'],clientDate='2026-11-26',
    files=[dict(path=rel(p),bytes=p.stat().st_size,sha256=digest(p)) for p in sorted(set(files))]),indent=2)+'\n',encoding='utf-8')
print(json.dumps(result,indent=2))
