import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),unitModel=require('../helpers/unit-model.cjs'),P=require('bluebird'),moment=require('moment');
function fixture(){
  const {build,sequelize}=unitModel('user');sequelize.models.Leave={status_new:()=>1,status_approved:()=>2,status_rejected:()=>3,status_pended_revoke:()=>4,status_canceled:()=>5};
  const company={get_today:()=>moment.utc('2026-06-01'),bank_holidays:[],leave_types:[]},department={include_public_holidays:true},schedule={is_it_working_day:()=>true};
  const u=build({id:1,companyId:8,company,cached_schedule:schedule});u.getCompany=()=>P.resolve(company);u.getDepartment=()=>P.resolve(department);u.getMy_leaves=vi.fn(()=>P.resolve([]));u.promise_schedule_I_obey=()=>P.resolve(schedule);
  return {u,sequelize,company,department,schedule};
}
it('UNIT-ABSENCE calendar shows four upcoming or twelve selected-year months and expands year query only at autumn rollover',async()=>{
  const {u,company,department}=fixture();expect(u._get_calendar_months_to_show({year:moment.utc('2025-01-01'),show_full_year:true}).map(m=>m.format('YYYY-MM'))).toEqual(Array.from({length:12},(_,i)=>'2025-'+String(i+1).padStart(2,'0')));
  expect(u._get_calendar_months_to_show({year:moment.utc(),show_full_year:false}).map(m=>m.month())).toEqual([5,6,7,8]);
  const leave={get_days:()=>[{date:'2026-06-01',day_part:1}]};u.getMy_leaves.mockImplementation(()=>P.resolve([leave]));
  expect(await u.promise_calendar({})).toHaveLength(4);expect(u.getMy_leaves.mock.calls.at(-1)[0].where.$or.date_end.$between[1]).toContain('2026-12-31');
  company.get_today=()=>moment.utc('2026-11-01');department.include_public_holidays=false;expect(await u.promise_calendar({year:moment.utc('2026-01-01'),show_full_year:true})).toHaveLength(12);expect(u.getMy_leaves.mock.calls.at(-1)[0].where.$or.date_end.$between[1]).toContain('2027-12-31');
});
it('UNIT-ABSENCE year, explicit range and status filters preserve exclusions and loaded schedule/department/approver links',async()=>{
  const {u,department,schedule}=fixture(),approver={id:3},leave={date_start:'2026-06-01',user:{},promise_approver:()=>P.resolve(approver)};
  u.getMy_leaves.mockImplementation(()=>P.resolve([leave]));
  for(const args of [{},{filter:{status:2},year:moment.utc('2025-01-01')},{filter_status:[1,2],ignore_year:true},{ignore_year:true,dateStart:'2026-06-01',dateEnd:'2026-06-30'},{ignore_year:true,dateStart:'2026-06-01'}]){
    expect(await u.promise_my_leaves(args)).toEqual([leave]);expect(leave.user.cached_schedule).toBe(schedule);expect(leave.user.department).toBe(department);expect(leave.approver).toBe(approver);
    const where=u.getMy_leaves.mock.calls.at(-1)[0].where;
    if(args.dateEnd)expect(where.$or.$and.date_start.$lte).toBe('2026-06-01');
    else if(args.ignore_year)expect(where.$or).toBeUndefined();else expect(where.$or.date_start.$between[0]).toMatch(/01-01$/);
  }
});
it('UNIT-ABSENCE active, historical, cancelable and supervised queries include only the intended state/user IDs',async()=>{
  const {u,sequelize}=fixture(),leave={date_start:'2026-06-01',user:{promise_schedule_I_obey:()=>P.resolve()}};
  const query=vi.fn(()=>P.resolve([leave]));u.promise_my_leaves=query;
  expect(await u.promise_my_active_leaves({})).toEqual([leave]);expect(query.mock.calls.at(-1)[0].filter_status).toEqual([2,1,4]);
  await u.getMyActiveLeavesForDateRange({dateStart:'2026-01-01',dateEnd:'2026-02-01'});expect(query.mock.calls.at(-1)[0]).toMatchObject({ignore_year:true,dateStart:'2026-01-01',dateEnd:'2026-02-01'});
  await u.promise_my_active_leaves_ever();expect(query.mock.calls.at(-1)[0].ignore_year).toBe(true);
  expect(await u.promise_cancelable_leaves()).toEqual([leave]);expect(query.mock.calls.at(-1)[0].filter_status).toEqual([1]);
  const findAll=vi.fn(()=>P.resolve([leave]));sequelize.models.Leave.findAll=findAll;u.promise_supervised_users=()=>P.resolve([{id:5},{id:7}]);expect(await u.promise_leaves_to_be_processed()).toEqual([leave]);expect(findAll.mock.calls[0][0].where).toEqual({status:[1,4],userId:[5,7]});
});
it('UNIT-ABSENCE type statistics include capped/unlimited types and restrict top-four display without changing deductions',()=>{
  const {u}=fixture();expect(u.calculate_number_of_days_taken_from_allowance()).toBe(0);
  const types=[{id:1,name:'Z',limit:3},{id:2,name:'A',limit:0},{id:3,name:'B',limit:-1},{id:4,name:'C'},{id:5,name:'D'}];u.company.leave_types=types;
  u.my_leaves=[{leaveTypeId:1,leave_type:types[0],user:{},is_approved_leave:()=>true,get_deducted_days_number:()=>2},
    {leaveTypeId:2,leave_type:types[1],user:{},is_approved_leave:()=>false,get_deducted_days_number:()=>9}];
  expect(u.calculate_number_of_days_taken_from_allowance()).toBe(2);expect(u.calculate_number_of_days_taken_from_allowance({leave_type:types[1]})).toBe(0);
  const all=u.get_leave_statistics_by_types();expect(all).toHaveLength(5);expect(all.find(t=>t.leave_type.id===1)).toMatchObject({limit:3,days_taken:2});expect(all.find(t=>t.leave_type.id===3).limit).toBeUndefined();expect(u.get_leave_statistics_by_types({limit_by_top:true})).toHaveLength(4);
});
it('UNIT-ABSENCE adjustment getters default to zero and update existing versus newly created yearly records correctly',async()=>{
  const {u,sequelize}=fixture();u.getAdjustments=vi.fn(()=>P.resolve([]));expect(await u.promise_adjustment_and_carry_over_for_year()).toEqual({adjustment:0,carried_over_allowance:0});
  u.getAdjustments.mockImplementation(()=>P.resolve([{adjustment:2,carried_over_allowance:3}]));expect(await u.promise_adjustmet_for_year(moment.utc('2025-01-01'))).toBe(2);expect(await u.promise_carried_over_allowance_for_year()).toBe(3);
  const record={set:vi.fn(),save:vi.fn(()=>P.resolve())},findOrCreate=vi.fn();sequelize.models.UserAllowanceAdjustment={findOrCreate};
  for(const [method,key] of [['promise_to_update_adjustment','adjustment'],['promise_to_update_carried_over_allowance','carried_over_allowance']]){
    findOrCreate.mockImplementation(()=>P.resolve([record,true]));await u[method]({[key]:4});expect(record.set).not.toHaveBeenCalled();
    findOrCreate.mockImplementation(()=>P.resolve([record,false]));await u[method]({year:'2025',[key]:5});expect(record.set).toHaveBeenLastCalledWith(key,5);expect(record.save).toHaveBeenCalled();record.set.mockClear();
  }
});
it('UNIT-COMPANY-AWARE user detail lookup rejects missing/foreign users and sorts leave types by priority then name',async()=>{
  const {u,sequelize}=fixture();sequelize.models.Department={default_order_field:()=> 'name'};
  for(const result of [null,{users:[]},{users:[{},{}]}]){u.getCompany=()=>P.resolve(result);await expect(u.get_company_for_user_details({user_id:2})).rejects.toThrow('share a company');}
  const company={users:[{id:2}],leave_types:[{name:'Z',sort_order:0},{name:'B',sort_order:1},{name:'A',sort_order:1}]};u.getCompany=vi.fn(()=>P.resolve(company));expect(await u.get_company_for_user_details({user_id:2,year:moment.utc('2025-01-01')})).toBe(company);expect(await u.get_company_for_add_user()).toBe(company);expect((await u.get_company_with_all_leave_types()).leave_types.map(t=>t.name)).toEqual(['A','B','Z']);
});
