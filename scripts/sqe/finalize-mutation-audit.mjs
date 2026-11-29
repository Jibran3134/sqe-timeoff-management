import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const root=process.cwd(),output=process.argv[2]||'evidence/qualification/2026-11-29-mutation';
const read=name=>JSON.parse(fs.readFileSync(path.join(output,name),'utf8'));
const old=read('previous-mutation.json'),fresh=read('standard/mutation.json');
const proofs=read('survivor-equivalence-proofs.json');
assert.equal(proofs.status,'PASS');
assert.deepEqual(fresh.config.thresholds,{high:90,low:80,break:90},'Mutation thresholds changed');
assert.deepEqual(fresh.config.mutate,old.config.mutate,'Mutation target configuration changed');
const flatten=report=>Object.entries(report.files).flatMap(([file,data])=>data.mutants.map(m=>({file,...m})));
const normalize=value=>String(value).replaceAll('\r\n','\n');
const signature=m=>JSON.stringify([m.file,m.location.start.line,m.location.start.column,m.location.end.line,m.location.end.column,m.mutatorName,normalize(m.replacement)]);
const before=flatten(old),after=flatten(fresh),current=new Map(after.map(m=>[signature(m),m]));
const tests=new Map(Object.entries(fresh.testFiles||{}).flatMap(([file,data])=>data.tests.map(test=>[test.id,file+': '+test.name])));
assert.equal(after.length,before.length,'Mutation scope/operator population changed');
for(const m of before)assert(current.has(signature(m)),'A previous mutation disappeared: '+signature(m));
for(const [file,data]of Object.entries(fresh.files)){
  assert.equal(normalize(data.source),normalize(old.files[file].source),'Mutated production source changed');
  assert.equal(normalize(fs.readFileSync(file,'utf8')),normalize(data.source),'Fresh report source differs from working source');
}
function equivalence(m){
  if(m.file==='lib/model/db/leave.js'&&m.location.start.line===398&&m.mutatorName==='ConditionalExpression'&&m.replacement==='true')return {
    reason:'For omitted approverId the mutant sends undefined; installed Sequelize omits undefined updates. Real SQLite comparison preserves existing approver for two supervisor IDs and null. Explicit IDs/null are unchanged.',
    scope:'Production Sequelize/SQLite persistence contract; not arbitrary custom update implementations.',proof:'approver'};
  if(m.file==='lib/model/mixin/user/absence_aware.js'&&[633,664,670].includes(m.location.start.line)&&m.mutatorName==='StringLiteral'&&m.replacement==='""')return {
    reason:'Empty Moment format yields ISO text with the same four-digit year. Both direct get_deducted_days calls and calculate_number_of_days_taken_from_allowance delegate to the same lenient YYYY parser/year() comparison. All 9999 supported positive years checked at three dates; actual consumers also compared with existing and requested leave in 2026/2027.',
    scope:'Valid positive calendar years 0001..9999 and the installed Moment parser; not malformed years or arbitrary consumers.',proof:'yearFormat'};
  if(m.file==='lib/model/mixin/user/absence_aware.js'&&m.location.start.line===659&&m.mutatorName==='EqualityOperator'&&m.replacement==='leave_type.limit >= 0')return {
    reason:'The preceding truthiness guard rejects numeric zero before the comparison. Positive/negative numeric limits have identical >0 and >=0 results. ORM round trips confirm numeric stored limit values.',
    scope:'Numeric persisted leave-type limits, null/undefined disabled; not string zero or arbitrary objects.',proof:'zeroLimit'};
  return null;
}
const killed=after.filter(m=>m.status==='Killed'),survivors=after.filter(m=>m.status==='Survived');
assert.equal(killed.length+survivors.length,after.length,'Errors, timeouts or uncovered mutants need separate investigation');
for(const m of survivors)assert(equivalence(m),'Unresolved/killable survivor: '+signature(m));
// A passing score alone is insufficient: no unexplained survivor is permitted.
assert.equal(survivors.length,5,'Expected contextual equivalence cases must be reconciled explicitly');
const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
const csv=(file,headers,rows)=>fs.writeFileSync(file,headers.join(',')+'\n'+rows.map(r=>headers.map(h=>quote(r[h])).join(',')).join('\n')+'\n');
const reviewed=before.filter(m=>m.status==='Survived').map(previous=>{
  const m=current.get(signature(previous)),eq=equivalence(m);
  return {previous_id:previous.id,final_id:m.id,file:m.file,line:m.location.start.line,operator:m.mutatorName,replacement:m.replacement,
    previous_status:previous.status,final_status:m.status,classification:m.status==='Killed'?'Killable - killed by strengthened assertions':'Contextually equivalent',
    explanation:eq?.reason||'Strengthened mandatory-field, source-state diagnostic or leave-type correction-message assertions distinguish the mutant from the passing original.',
    evidence:eq?'survivor-equivalence-proofs.json#'+eq.proof:'standard/mutation.json (killedBy test IDs)',
    killing_tests:(m.killedBy||[]).map(id=>tests.get(id)||id).join('; '),scope:eq?.scope||'Original production behavior under the regression tests'};
});
csv(path.join(output,'final-survivor-review.csv'),Object.keys(reviewed[0]),reviewed);
fs.copyFileSync(path.join(output,'final-survivor-review.csv'),'docs/sqe/mutation/final-survivor-review.csv');
const initialSurvivors=flatten(read('previous-before-improvement.json')).filter(m=>m.status==='Survived');
assert(initialSurvivors.length>=15,'Initial survivor analysis must include at least 15');
const initialReport=read('previous-before-improvement.json');
function sourceSpan(report,m){
  const lines=normalize(report.files[m.file].source).split('\n');
  const selected=lines.slice(m.location.start.line-1,m.location.end.line);
  if(selected.length===1)return selected[0].slice(m.location.start.column-1,m.location.end.column-1);
  selected[0]=selected[0].slice(m.location.start.column-1);
  selected[selected.length-1]=selected.at(-1).slice(0,m.location.end.column-1);
  return selected.join('\n');
}
const initialRetest=initialSurvivors.map(previous=>{
  // Older initial reports predate harmless spacing changes. Match moved columns
  // only when file/lines/operator/replacement AND the exact source token match.
  let m=current.get(signature(previous));
  if(!m){
    const candidates=after.filter(n=>n.file===previous.file&&n.location.start.line===previous.location.start.line&&n.location.end.line===previous.location.end.line&&n.mutatorName===previous.mutatorName&&normalize(n.replacement)===normalize(previous.replacement)&&sourceSpan(fresh,n)===sourceSpan(initialReport,previous));
    assert.equal(candidates.length,1,'Initial mutation needs an unambiguous source-token match');m=candidates[0];
  }
  const eq=equivalence(m);
  return {initial_id:previous.id,current_id:m.id,file:m.file,line:m.location.start.line,operator:m.mutatorName,replacement:m.replacement,status:m.status,
    classification:m.status==='Killed'?'Killable - killed':'Contextually equivalent',
    explanation:eq?.reason||'Regression assertion improvement; see actual killing tests in the fresh report.',
    killing_tests:(m.killedBy||[]).map(id=>tests.get(id)||id).join('; ')};
});
csv(path.join(output,'original-survivors-retest.csv'),Object.keys(initialRetest[0]),initialRetest);
fs.copyFileSync(path.join(output,'original-survivors-retest.csv'),'docs/sqe/mutation/original-survivors-retest.csv');
csv(path.join(output,'all-mutant-dispositions.csv'),['id','file','line','operator','replacement','status','classification'],after.map(m=>({id:m.id,file:m.file,line:m.location.start.line,operator:m.mutatorName,replacement:m.replacement,status:m.status,classification:m.status==='Killed'?'Killed':'Contextually equivalent; see final review and proof'})));
const rawScore=100*killed.length/after.length;
const summary={status:'PASS',recordedAt:new Date().toISOString(),standardMutants:after.length,killed:killed.length,survived:survivors.length,
  rawMutationScore:rawScore,threshold:90,previousFinalSurvivors:reviewed.length,
  previouslySurvivingNowKilled:reviewed.filter(r=>r.final_status==='Killed').length,
  contextuallyEquivalentSurvivors:survivors.length,unexplainedSurvivors:0,uncoveredMutants:0,
  initialSurvivorsAnalyzed:initialRetest.length,initialSurvivorsNowKilled:initialRetest.filter(m=>m.status==='Killed').length,
  testsInMutationBaseline:tests.size,
  productionSourceChanged:false,mutationTargetsOrThresholdsReduced:false,
  conclusion:'All non-equivalent mutants in the unchanged configured mutation population were killed; remaining survivors have explicit contextual equivalence reasoning and supporting checks.',
  limitation:'Scoped to this mutation population, installed dependencies and declared valid input model. Not a proof of every possible defect, universal equivalence or 100% raw mutation score.'};
assert(rawScore>=90);
fs.writeFileSync(path.join(output,'summary.json'),JSON.stringify(summary,null,2));
const narrative=`MUTATION SURVIVOR VERIFICATION - 29 NOVEMBER 2026

RESULT: PASS within the unchanged configured mutation population and declared
model/dependency contract. This is not a proof that the application has no bugs.

Fresh standard run: ${after.length} mutants; ${killed.length} killed;
${survivors.length} survived; raw score ${rawScore.toFixed(2)}%. Threshold remains 90%.
Of the previous 11 final survivors, ${summary.previouslySurvivingNowKilled} are now
killed. Every remaining survivor has an explicit contextual equivalence argument.
No mutant was removed, ignored, marked killed manually or excluded to raise score.
No production source was changed. No timeout or uncovered result is treated as
a proven kill. All raw Stryker statuses remain in standard/mutation.json.

ASSERTIONS STRENGTHENED
- Missing mandatory field: assert the diagnosed field and constructor message.
- Invalid cancellation: assert the specific non-pending diagnostic and unchanged row.
- Forbidden direct transition: assert the source-state error and unchanged approver.
- Leave-type overrun: assert the user-visible type name, correction text and exact
  excess amount, as well as zero persisted leave records.
- Preserve a non-default approver on cancellation when no new approver is supplied.
Tests: rules.test.mjs, lifecycle.test.mjs and mutation-regressions.test.mjs.

REMAINING CONTEXTUAL EQUIVALENTS
1. Omitted approver: Sequelize omits undefined update properties; original and
   mutant preserve the same recorded approver. Twelve real SQLite comparisons
   cover undefined, null and distinct supervisor identities.
2. Three empty-year-format mutants (at lines 633, 664 and 670): for valid years
   0001..9999, both formatted values yield the
   same year through the actual Moment YYYY parser used by get_deducted_days.
   29997 date checks and direct production-consumer checks for 2026/2027
   corroborate the source argument, including existing and requested leave.
3. >0 changed to >=0: numeric zero is already rejected by the preceding truthiness
   guard; positive and negative numbers produce the same result. Numeric storage
   is verified against the production model. String zero is outside this claim.
These arguments depend on the installed ORM/parser and declared data types; they
are not universal equivalence proofs for arbitrary objects or future code.

EVIDENCE
final-survivor-review.csv: all 11 former final survivors, current statuses,
actual killing-test names or the contextual proof reference.
all-mutant-dispositions.csv: every mutant's actual final disposition.
survivor-equivalence-proofs.json: executed checks and limitations.
source-integrity.json and provenance.json: source/test/config hashes and versions.
standard/mutation.json and index.html: raw current Stryker reports.
previous-*.json and previous-survivor-analysis.csv: preserved earlier evidence.
The original >=15-survivor requirement uses the 33 initial survivor analyses;
the number remaining after improvements need not still be at least 15.

REPRODUCTION
Run npm run test:mutation with the current tests and unchanged stryker.config.mjs.
Run node scripts/sqe/prove-survivors.cjs <a-new-output-directory> for the supporting
equivalence checks. Preserve original raw reports rather than overwrite frozen
evidence. scripts/sqe/finalize-mutation-audit.mjs checks the archived before/after
population and refuses any unexplained survivor.
Custom mutation results are separate and are not newly rerun by this standard audit.
This does not make the hosted CI gate or release decision green.
`;
fs.writeFileSync(path.join(output,'verification.txt'),narrative);
fs.writeFileSync('docs/sqe/mutation/survivor-verification.txt',narrative);
fs.mkdirSync('evidence/runs/mutation',{recursive:true});
fs.copyFileSync(path.join(output,'standard/mutation.json'),'evidence/runs/mutation/mutation.json');
fs.copyFileSync(path.join(output,'standard/index.html'),'evidence/runs/mutation/index.html');
const manifest={};
for(const name of ['standard/mutation.json','standard/index.html','standard-run.log','source-integrity.json','survivor-equivalence-proofs.json','final-survivor-review.csv','original-survivors-retest.csv','all-mutant-dispositions.csv','summary.json','verification.txt','provenance.json','coverage-qualification.json','coverage-summary.json','unit-results.json','coverage-run.log']){
  if(fs.existsSync(path.join(output,name)))manifest[name]=crypto.createHash('sha256').update(fs.readFileSync(path.join(output,name))).digest('hex');
}
fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify(summary,null,2));
