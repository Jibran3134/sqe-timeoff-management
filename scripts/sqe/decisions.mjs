import fs from 'node:fs';
fs.mkdirSync('docs/sqe',{recursive:true});
const rows=[['rule','case','A','B','C','D','expected','feasibility','test']];
for(const a of [false,true])for(const b of [false,true])rows.push(['BR02',`AUTO-${+a}${+b}`,a,b,'N/A','N/A',a||b,'executable','UNIT-AUTO;API-AUTO']);
for(const a of [false,true])for(const b of [false,true])for(const c of [false,true])for(const d of [false,true]){
  // B/C mean existing/requested half-day; D means their part numbers differ.
  const feasible=(b&&c)||((b||c)&&d)||(!b&&!c&&!d);
  rows.push(['BR04',`FIT-${+a}${+b}${+c}${+d}`,a,b,c,d,a&&b&&c&&d,
    feasible?'executable with real day parts':'infeasible: part equality is constrained by enum 1/2/3','UNIT-OVERLAP;UNIT-MCC-OVERLAP']);
}
for(const authorized of [false,true])for(const pending of [false,true])rows.push(['BR03',`AUTH-${+authorized}${+pending}`,authorized,pending,'N/A','N/A',authorized&&pending,
  'executable','API-AUTH;API-STATE;SEC-ROLE']);
fs.writeFileSync('docs/sqe/decisions-mcc-mcdc.csv',rows.map(r=>r.join(',')).join('\n')+'\n');
const states={1:{approve:2,reject:3,cancel:5},2:{revoke:4},3:{},4:{approve:3,reject:2},5:{}};
const stateRows=[['state','action','actor','expected_state','allowed','test']];
for(const state of [1,2,3,4,5])for(const action of ['approve','reject','cancel','revoke']){
  stateRows.push([state,action,['approve','reject'].includes(action)?'authorized supervisor':'owner',
    states[state][action]??state,states[state][action]!==undefined,`API-STATE ${state} ${action};UNIT-STATE ${state} ${action}`]);
}
fs.writeFileSync('docs/sqe/state-table.csv',stateRows.map(r=>r.join(',')).join('\n')+'\n');
fs.writeFileSync('docs/sqe/mcdc-pairs.txt',`BR02: A=employee policy; B=type policy. A independent: FF/TF; B: FF/FT. All four rows executed.
BR04: A=same date; B=existing half; C=request half; D=different part.
A pair: 0111/1111. B pair: 1011/1111. C pair: 1101/1111. D pair: 1110/1111.
All pair values can be realized using actual date/part fixtures. Full nominal MCC
has 16 rows; ten are feasible and six violate the real enum's part-equality
constraints. The CSV documents the six rather than executing contradictory mocks.
BR03 authorized AND pending: A pair FF/TF is masked; use FT/TT for authorization,
and TF/TT for pending-state independence. Full four combinations required. Route
permissions and model state guards are tested together plus direct model cases.
BR01 scalar boundary and positive limit: below/at/above in half days at annual and
type caps; limit-disabled and negative-limit cases verify truth/positivity branches.
`);
console.log('MCC tables, MC/DC pairs and complete 20-cell lifecycle matrix written.');
