import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),unitModel=require('../helpers/unit-model.cjs'),moment=require('moment');
function fixture(){const f=unitModel('leave');const user={company:{bank_holidays:[]},department:{bossId:2},cached_schedule:{is_it_working_day:()=>true},is_auto_approve:()=>false},type={use_allowance:true,is_auto_approve:()=>false};return {...f,user,type,leave:values=>f.build({id:3,status:1,date_start:'2026-06-01',date_end:'2026-06-02',leaveTypeId:1,user,leave_type:type,...values})};}
it('UNIT-LEAVE days cache and every public half-day/status predicate retain exact day-part semantics',()=>{
  const f=fixture();for(const part of [1,2,3]){const l=f.leave({day_part_start:part,day_part_end:part});expect(l.does_start_half_morning()).toBe(part===2);expect(l.does_start_half_afternoon()).toBe(part===3);expect(l.does_end_half_morning()).toBe(part===2);expect(l.does_end_half_afternoon()).toBe(part===3);expect(l.get_days()).toBe(l.get_days());expect(l.is_auto_approve()).toBe(false);}
  const single=f.leave({date_end:'2026-06-01'});expect(single.get_days()).toHaveLength(1);
});
it.each([[true,true,false,true],[true,false,true,true],[true,false,false,false],[false,true,false,true],[false,false,true,true],[false,false,false,false]])('UNIT-LEAVE complementary boundary single=%s last/start=%s first/end=%s -> %s',(single,last,first,expected)=>{
  const f=fixture(),l=f.leave(),request={is_within_one_day:()=>single,does_fit_with_leave_day:d=>d.date==='2026-06-02'?last:first,does_fit_with_leave_day_at_start:()=>last,does_fit_with_leave_day_at_end:()=>first};expect(l.fit_with_leave_request(request)).toBe(expected);
});
it.each([[1,1,2],[2,1,1.5],[1,3,1.5],[2,3,1]])('UNIT-LEAVE multi-day deduction parts %s/%s = %s',(start,end,expected)=>{
  const f=fixture();expect(f.leave({day_part_start:start,day_part_end:end}).get_deducted_days_number()).toBe(expected);
});
it('UNIT-LEAVE deduction can use loaded owner, loaded approver or supplied owner and respects allowance/year flags',()=>{
  const f=fixture();expect(f.leave().get_deducted_days({year:'2025'})).toEqual([]);
  const l=f.leave({user:undefined,approver:f.user});expect(l.get_deducted_days_number()).toBe(2);
  l.approver=undefined;expect(l.get_deducted_days_number({user:f.user})).toBe(2);l.leave_type=undefined;expect(l.get_deducted_days_number({user:f.user,leave_type:f.type})).toBe(2);
  f.type.use_allowance=false;expect(l.get_deducted_days_number({user:f.user,leave_type:f.type})).toBe(0);expect(l.get_deducted_days_number({user:f.user,leave_type:f.type,ignore_allowance:true})).toBe(2);
});
it('UNIT-LEAVE auto-approved revocation transitions directly to rejected with the primary supervisor persisted',async()=>{
  const f=fixture(),l=f.leave({status:2});f.type.is_auto_approve=()=>true;f.model.update=vi.fn(()=>P.resolve([1]));l.reload=()=>P.resolve(l);await l.promise_to_revoke();expect(f.model.update).toHaveBeenCalledWith({status:3,approverId:2},{where:{id:3,status:2}});
});
it('UNIT-ABSENCE overlap decision covers empty, complementary and conflicting results and exposes its specific user message',async()=>{
  const {build,sequelize}=unitModel('user');sequelize.models.Leave={status_rejected:()=>3,status_canceled:()=>5};const u=build({id:1}),attributes={from_date:'2026-06-01',to_date:'2026-06-02'};
  for(const leaves of [[],[{fit_with_leave_request:()=>true}],[{fit_with_leave_request:()=>true},{fit_with_leave_request:()=>false}]]){
    u.getMy_leaves=vi.fn(()=>P.resolve(leaves));if(leaves.length===2)await expect(u.validate_overlapping(attributes)).rejects.toMatchObject({user_message:'Overlapping booking!'});else expect(await u.validate_overlapping(attributes)).toBe(1);
    expect(u.getMy_leaves.mock.calls[0][0].where).toMatchObject({date_start:{$lt:'2026-06-03'},date_end:{$gte:'2026-06-01'}});
  }
});
it('UNIT-ABSENCE calendar-only leave query defaults to company year and excludes terminal states',async()=>{
  const {build,sequelize}=unitModel('user');sequelize.models.Leave={status_rejected:()=>3,status_canceled:()=>5};const u=build({company:{get_today:()=>moment.utc('2026-06-01')}});u.getMy_leaves=vi.fn(()=>P.resolve([]));
  for(const args of [{},{year:moment.utc('2025-01-01')}]){expect(await u.promise_my_leaves_for_calendar(args)).toEqual([]);expect(u.getMy_leaves.mock.calls.at(-1)[0].where.$and).toEqual([{status:{$ne:3}},{status:{$ne:5}}]);}
});
it('UNIT-LEAVE intermediate days are full days and terminal leave never consumes allowance',()=>{
  const f=fixture(),l=f.leave({date_end:'2026-06-03',day_part_start:2,day_part_end:3});expect(l.get_days().map(d=>d.day_part)).toEqual([2,1,3]);expect(l.is_approved_leave()).toBe(false);l.status=4;expect(l.is_approved_leave()).toBe(true);expect(l.is_canceled_leave()).toBe(false);l.status=5;expect(l.is_canceled_leave()).toBe(true);expect(l.get_deducted_days()).toEqual([]);l.status=3;expect(l.get_deducted_days()).toEqual([]);
});
it('UNIT-ABSENCE allowance validation derives the leave year when omitted and respects an explicit year',async()=>{
  const {build}=unitModel('user'),u=build({id:1});u.company={reload_with_bank_holidays:()=>P.resolve()};u.reload_with_leave_details=vi.fn(()=>P.resolve(u));u.reload_with_session_details=()=>P.resolve(u);u.promise_allowance=()=>P.resolve({number_of_days_available_in_allowance:20});
  for(const year of [undefined,moment.utc('2025-01-01')]){await u.validate_leave_fits_into_remaining_allowance({year,leave:{date_start:'2026-06-01',get_deducted_days_number:()=>1},leave_type:{limit:0}});expect(u.reload_with_leave_details.mock.calls.at(-1)[0].year.year()).toBe(year?2025:2026);}
});
