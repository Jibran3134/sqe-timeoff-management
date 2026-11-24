import fs from 'node:fs';
const input=process.argv[2]||'evidence/runs/mutation/before-improvement.json';
const report=JSON.parse(fs.readFileSync(input,'utf8')),rows=[];
for(const [file,data]of Object.entries(report.files))for(const mutant of data.mutants){
  if(mutant.status!=='Survived')continue;
  const line=mutant.location.start.line;let category='missing test',analysis='Additional targeted regression needed; do not mark equivalent without proof.';
  if(file.endsWith('/leave.js')){
    if([316,338].includes(line)){category='weak assertion';analysis='Missing-actor checks accepted a generic TypeError mentioning by_user; assert the intended diagnosed Error message.';}
    if([386,387].includes(line)){category='equivalent for declared state contract';analysis='Cancellation repeats the pending-only check in _promise_transition_to; removing the outer guard still rejects every forbidden state atomically. An internal diagnostic literal is not a public outcome.';}
    if(line===395){category='equivalent for declared state contract';analysis='Changed internal diagnostic string preserves rejection and persisted state; route exposes its own generic error message.';}
    if(line===398){category='weak assertion';analysis='Tests used the same old/new supervisor ID; add a secondary-supervisor decision and assert approverId. Always assigning undefined may remain equivalent because Sequelize omits undefined updates.';}
  }else if(file.endsWith('/leave_day.js')&&line<=27){category='missing test';analysis='Constructor mandatory-input validation untested; add one omitted argument per case with diagnosed error assertion.';}
  else if(file.endsWith('/absence_aware.js')){
    if(line===625){analysis='All fixtures used current year; add an exhausted next-year allowance to expose default-year reload.';}
    else if(line===633){analysis='Check year-format propagation against a noncurrent-year fixture; exact survivor retest required.';}
    else if(line>=654){analysis='Per-type limit path lacked unit cases; add bounded and nonpositive-limit cases independent of annual allowance.';}
  }else if(file.endsWith('/leave_request_parameters.js')){analysis='Inspect argument-to-field mapping and all helper methods; add exact field identity and constructor contract cases.';}
  rows.push({id:mutant.id,file,line,operator:mutant.mutatorName,replacement:mutant.replacement,category,analysis,
    retestStatus:'pending updated Stryker run'});
}
fs.mkdirSync('docs/sqe/mutation',{recursive:true});
const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
fs.writeFileSync('docs/sqe/mutation/survivor-analysis.csv',Object.keys(rows[0]||{id:''}).join(',')+'\n'+
  rows.map(row=>Object.values(row).map(quote).join(',')).join('\n')+'\n');
console.log(`${rows.length} genuine surviving mutants documented; classification is contextual and retests remain explicit.`);
