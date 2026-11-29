'use strict';
// Supporting evidence for contextual equivalence. This does not mark unrelated
// mutants equivalent, modify production files, or change the raw Stryker score.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const moment=require('moment');
const {createHarness}=require('../../tests/team/helpers/harness.cjs');
const output=process.argv[2]||'evidence/qualification/2026-11-29-mutation';
let h;
async function main(){
  fs.mkdirSync(output,{recursive:true});
  const years=[];
  for(let year=1;year<=9999;year++){
    for(const suffix of ['01-01','02-28','12-31']){
      const date=String(year).padStart(4,'0')+'-'+suffix;
      const value=moment.utc(date,'YYYY-MM-DD',true);
      assert(value.isValid());
      assert.equal(moment.utc(value.format('YYYY'),'YYYY').year(),moment.utc(value.format(''),'YYYY').year());
    }
    years.push(year);
  }
  const limitCases=[];
  for(const limit of [null,undefined,...Array.from({length:20001},(_,i)=>i-10000)]){
    const original=!!(limit&&limit>0),mutated=!!(limit&&limit>=0);
    assert.equal(original,mutated);
    limitCases.push({limit:limit===undefined?'undefined':limit,original,mutated});
  }
  h=await createHarness();
  const storedLimits=[];
  for(const limit of [-1,0,1,10]){
    await h.sick.update({limit});await h.sick.reload();
    assert.equal(typeof h.sick.limit,'number');assert.equal(h.sick.limit,limit);
    storedLimits.push({input:limit,stored:h.sick.limit,type:typeof h.sick.limit});
  }
  const ormCases=[];
  for(const prior of [h.users.supervisor.id,h.users.secondary.id,null]){
    for(const assigned of [undefined,h.users.supervisor.id,h.users.secondary.id,null]){
      const original=await h.leave(1,{approverId:prior}),mutant=await h.leave(1,{approverId:prior});
      const originalValues={status:2};if(assigned!==undefined)originalValues.approverId=assigned;
      const mutantValues={status:2,approverId:assigned};
      // These are the exact update argument shapes that differ in mutant 59.
      const a=await h.db.Leave.update(originalValues,{where:{id:original.id,status:1}});
      const b=await h.db.Leave.update(mutantValues,{where:{id:mutant.id,status:1}});
      assert.equal(a[0],1);assert.equal(b[0],1);
      await original.reload();await mutant.reload();
      assert.equal(original.status,mutant.status);assert.equal(original.approverId,mutant.approverId);
      ormCases.push({prior,assigned:assigned===undefined?'undefined':assigned,status:original.status,originalApprover:original.approverId,mutantApprover:mutant.approverId});
    }
  }
  assert.equal(await h.db.Leave.count(),24);
  const yearConsumerCases=[];
  for(const year of [2026,2027]){
    await h.reset();
    await h.leave(2,{leaveTypeId:h.sick.id,date_start:year+'-12-07',date_end:year+'-12-07'});
    await h.leave(2,{leaveTypeId:h.sick.id,date_start:(year-1)+'-12-08',date_end:(year-1)+'-12-08'});
    const date=moment.utc(year+'-01-01');
    const employee=await h.users.employee.reload_with_leave_details({year:date.clone()});
    await employee.reload_with_session_details();await employee.company.reload_with_bank_holidays();
    const common={leave_type:h.sick,ignore_allowance:true};
    const normalTaken=employee.calculate_number_of_days_taken_from_allowance({...common,year:date.format('YYYY')});
    const mutantTaken=employee.calculate_number_of_days_taken_from_allowance({...common,year:date.format('')});
    assert.equal(normalTaken,1);assert.equal(normalTaken,mutantTaken);
    const leave=h.db.Leave.build({userId:employee.id,leaveTypeId:h.sick.id,status:1,
      date_start:year+'-12-08',date_end:year+'-12-08',day_part_start:1,day_part_end:1});
    const normalRequested=leave.get_deducted_days_number({...common,user:employee,year:date.format('YYYY')});
    const mutantRequested=leave.get_deducted_days_number({...common,user:employee,year:date.format('')});
    assert.equal(normalRequested,1);assert.equal(normalRequested,mutantRequested);
    yearConsumerCases.push({year,normalTaken,mutantTaken,normalRequested,mutantRequested});
  }
  const result={status:'PASS',recordedAt:new Date().toISOString(),
    dependencyVersions:{moment:moment.version,sequelize:require('sequelize/package.json').version,sqlite3:require('sqlite3/package.json').version},
    approver:{scope:'Production Sequelize/SQLite Leave.update, with undefined, null and two distinct real supervisor IDs',cases:ormCases},
    yearFormat:{scope:'Valid positive Gregorian years 0001..9999; both forms consumed by Moment YYYY parsing',yearsChecked:years.length,dateChecks:years.length*3,productionConsumerCases:yearConsumerCases,
      reasoning:'Both formats start with the same four-digit year for this domain; get_deducted_days parses the year with Moment YYYY and compares year(). No string equality against the formatted argument is used there.'},
    zeroLimit:{checkedIntegers:20001,additionalDisabledValues:['null','undefined'],storedLimits,
      reasoning:'For numeric zero the left truthiness guard prevents either comparison. For positive numbers both comparisons are true; for negative numbers both are false. Persisted tested limit values are numbers. A string zero is outside this numeric model contract and is not claimed equivalent.'},
    limitations:'These checks corroborate source-based reasoning within the stated dependency/data contract. They do not prove universal equivalence across arbitrary objects, malformed years, another ORM or every possible future implementation.'};
  fs.writeFileSync(path.join(output,'survivor-equivalence-proofs.json'),JSON.stringify(result,null,2));
  console.log('PASS: 12 production-ORM update comparisons; 29997 year-format checks; numeric-limit equivalence and persisted numeric types.');
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;}).finally(async()=>{await h?.close();process.exit(process.exitCode||0);});
