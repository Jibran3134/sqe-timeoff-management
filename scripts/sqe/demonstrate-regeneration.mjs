import fs from 'node:fs';
import {parse,stringify} from 'yaml';
import {createRequire} from 'node:module';
import {generate} from './generate-api-data.mjs';
const require=createRequire(import.meta.url),{createHarness}=require('../../tests/team/helpers/harness.cjs');
const output='evidence/runs/generator';fs.mkdirSync(output,{recursive:true});let h;
async function main(){
  const before=parse(fs.readFileSync('openapi/leave-management.yaml','utf8')),after=structuredClone(before);
  after.info.version='1.1.0-exercise';after['x-sqe-policy'].remainingAllowance=2;after['x-sqe-policy'].leaveTypeLimit=11;
  const results=[];h=await createHarness();
  for(const [label,spec]of [['before',before],['after',after]]){
    const generated=generate(spec);fs.writeFileSync(`${output}/spec-${label}.yaml`,stringify(spec));
    fs.writeFileSync(`${output}/generated-${label}.json`,JSON.stringify(generated,null,2));
    for(const c of generated.cases.filter(c=>c.location==='policy')){
      await h.reset();if(c.field==='remainingAllowance')await h.department.update({allowance:c.configuredLimit});
      else await h.sick.update({limit:c.configuredLimit});
      const form=h.formForDays(c.value,c.field==='leaveTypeLimit'?{leave_type:String(h.sick.id)}:{});
      await h.request(await h.login('employee'),'/calendar/bookleave/',form);
      const count=await h.db.Leave.count();const passed=count===(c.valid?1:0);
      results.push({label,id:c.id,field:c.field,configuredLimit:c.configuredLimit,value:c.value,accepted:count===1,expectedAccepted:c.valid,passed});
      if(!passed)throw new Error('Regenerated policy case failed: '+c.id+' '+label);
    }
  }
  const first=generate(before),second=generate(after);
  const changes=first.cases.map((c,i)=>({id:c.id,field:c.field,before:c.value,after:second.cases[i].value}))
    .filter(c=>JSON.stringify(c.before)!==JSON.stringify(c.after));
  fs.writeFileSync(output+'/comparison.json',JSON.stringify({changedConstraints:['remainingAllowance: 1 -> 2','leaveTypeLimit: 10 -> 11'],
    changes,results,implementationChange:'Fixture policy values installed in database; server code and checked-in contract unchanged'},null,2));
  console.log(`Verified ${results.length} generated boundary cases under two policy specifications.`);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await h?.close();process.exit(process.exitCode||0);});
