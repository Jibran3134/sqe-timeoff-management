import {beforeAll,afterAll,it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createHarness}=require('../helpers/harness.cjs');
const moment=require('moment');
let h;
beforeAll(async()=>{h=await createHarness();});
afterAll(async()=>{await h?.close();});

it('UNIT-MUTATION leave-type rejection explains the type and exact excess to correct',async()=>{
  await h.sick.update({limit:1});
  const form=h.formForDays(1.5);
  const leave=h.db.Leave.build({userId:h.users.employee.id,leaveTypeId:h.sick.id,
    status:1,date_start:form.from_date,date_end:form.to_date,
    day_part_start:Number(form.from_date_part),day_part_end:Number(form.to_date_part)});
  const validation=h.users.employee.validate_leave_fits_into_remaining_allowance({
    leave,leave_type:h.sick,year:moment.utc('2026-01-01')});
  const message='Adding requested '+h.sick.name+' absence would exceed maximum allowed for such type by 0.5';
  await expect(validation).rejects.toMatchObject({message,user_message:'Error: '+message});
  expect(await h.db.Leave.count()).toBe(0);
});

it('UNIT-MUTATION cancellation preserves a non-default approver when none is supplied',async()=>{
  const leave=await h.leave(1,{approverId:h.users.secondary.id});
  await leave.promise_to_cancel();await leave.reload();
  expect(leave.status).toBe(5);expect(leave.approverId).toBe(h.users.secondary.id);
});
