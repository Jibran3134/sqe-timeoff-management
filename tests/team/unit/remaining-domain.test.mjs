import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),unitModel=require('../helpers/unit-model.cjs'),load=require('../helpers/load-unit.cjs');
it('UNIT-DEPARTMENT active users, supervisor lookup, month/default/range calendar assembly and invalid ranges',async()=>{
  const {model,build,sequelize}=unitModel('department');sequelize.models.User={get_active_user_filter:()=>({active:true})};model.loadScope(sequelize.models);model.associate({...sequelize.models,Company:{},DepartmentSupervisor:{}});expect(model.default_order_field()).toBe('name');
  const department=build({id:2,include_public_holidays:true}),company={get_today:()=>moment.utc('2026-06-01'),bank_holidays:[],leave_types:[{id:1,name:'Annual',get_color_class:()=> 'annual'}]};
  const leave={is_new_leave:()=>true,is_approved_leave:()=>false,get_days:()=>[{date:'2026-06-01',day_part:1,is_all_day_leave:()=>true,get_morning_leave_type_id:()=>1,get_afternoon_leave_type_id:()=>1}]};
  const user={promise_my_leaves_for_calendar:()=>P.resolve([leave]),promise_schedule_I_obey:()=>P.resolve({is_it_working_day:()=>true})};department.getCompany=()=>P.resolve(company);department.getUsers=vi.fn(()=>P.resolve([user]));
  expect(await department.promise_active_users()).toEqual([user]);expect(department.getUsers).toHaveBeenCalledWith({scope:['withDepartments'],where:{active:true}});
  const single=await department.promise_team_view_for_month(moment.utc('2026-06-01'));expect(single[0].days).toHaveLength(30);expect(single[0].days[0].is_new_leave).toBe(true);
  department.include_public_holidays=false;expect((await department.promise_team_view_for_months_range('2026-06-01','2026-07-01'))[0].days).toHaveLength(61);expect((await department.promise_team_view_for_month())[0].days).toHaveLength(30);
  await expect(department.promise_team_view_for_months_range('2026-06-01','2027-01-01')).rejects.toThrow('different years');await expect(department.promise_team_view_for_months_range('2026-07-01','2026-06-01')).rejects.toThrow('prior');
  const findById=vi.fn(()=>P.resolve(department));model.scope=()=>({findById});expect(await department.promise_me_with_supervisors()).toBe(department);expect(findById).toHaveBeenCalledWith(2);
});
it('UNIT-HOLIDAY-MODEL country defaults and configured calendars produce only owned holiday rows',async()=>{
  const countries={missing:{},empty:{bank_holidays:[]},configured:{bank_holidays:[{name:'New Year',date:'2026-01-01'}]}};
  const {model,build}=unitModel('bank_holiday',{'lib/config.js':{get:()=>countries}});model.bulkCreate=vi.fn(v=>P.resolve(v));
  for(const country_code of ['unknown','missing','empty','configured']){const rows=await model.generate_bank_holidays({company:{id:8},country_code});expect(rows).toHaveLength(1);expect(rows[0].companyId).toBe(8);expect(rows[0].name).toBe(country_code==='configured'?'New Year':'Early May bank holiday');}
  expect(build({date:'2026-06-01'}).get_pretty_date()).toBe('2026-06-01');
});
it('UNIT-LEAVE-TYPE color fallback and auto-approval flags preserve strict policy',()=>{
  const {build}=unitModel('leave_type');expect(build({color:'#ffffff'}).get_color_class()).toBe('leave_type_color_1');expect(build({color:'leave_type_color_3'}).get_color_class()).toBe('leave_type_color_3');expect(build({color:null}).get_color_class()).toBe('');expect(build({auto_approve:true}).is_auto_approve()).toBe(true);expect(build({auto_approve:false}).is_auto_approve()).toBe(false);
});
it('UNIT-ALLOWANCE future employee cannot spend this year; absent start dates and prior years retain nominal allowance',()=>{
  const Allowance=require('../../../lib/model/user_allowance'),base={number_of_days_taken_from_allowance:2,manual_adjustment:0,carry_over:3,nominal_allowance:20,now:moment.utc('2026-06-30')};
  expect(new Allowance({...base,user:{start_date:'2027-01-01',department:{}}}).number_of_days_available_in_allowance).toBe(0);
  expect(new Allowance({...base,user:{start_date:null,department:{}}}).number_of_days_available_in_allowance).toBe(21);
  expect(new Allowance({...base,user:{start_date:'2025-01-01',end_date:'2027-01-01',department:{}}}).employement_range_adjustment).toBe(0);
});
it.each([
  ['2026-07-01',null,'2026-09-30',-10,-5],
  ['2025-01-01','2026-06-30','2026-03-31',-10,-5],
  ['2026-01-01','2027-01-01','2026-06-30',0,-10],
  ['2025-01-01',null,'2026-06-30',0,-10],
])('UNIT-ALLOWANCE proration/accrual employment %s to %s at %s', (start_date,end_date,now,proration,accrual)=>{
  const Allowance=require('../../../lib/model/user_allowance'),a=new Allowance({user:{start_date,end_date,department:{is_accrued_allowance:true}},now:moment.utc(now),number_of_days_taken_from_allowance:2,manual_adjustment:0,carry_over:3,nominal_allowance:20});
  expect(a.employement_range_adjustment+0).toBe(proration);expect(a.accrued_adjustment).toBe(accrual);expect(a.number_of_days_available_in_allowance).toBe(20+3+proration-2+accrual);
});
it('UNIT-ALLOWANCE factory fetches missing leaves, expands default dates and respects forced calculation time',async()=>{
  const Allowance=require('../../../lib/model/user_allowance'),user={department:{allowance:20},start_date:'2025-01-01',reload_with_leave_details:vi.fn(()=>P.resolve()),promise_adjustment_and_carry_over_for_year:()=>P.resolve({adjustment:0,carried_over_allowance:0}),calculate_number_of_days_taken_from_allowance:()=>0};
  const a=await Allowance.promise_allowance({user});expect(user.reload_with_leave_details).toHaveBeenCalledOnce();expect(a.number_of_days_available_in_allowance).toBe(20);
  expect((await Allowance.promise_allowance({user,year:moment.utc('2026-01-01'),now:moment.utc('2026-06-01'),forceNow:true})).number_of_days_available_in_allowance).toBe(20);
});
it('UNIT-CALENDAR unknown leave-type metadata uses safe labels/colors rather than throwing',()=>{
  const Calendar=require('../../../lib/model/calendar_month'),Day=require('../../../lib/model/leave_day');
  const sequelize={models:{Leave:{leave_day_part_all:()=>1,leave_day_part_morning:()=>2,leave_day_part_afternoon:()=>3}}};
  for(const id of ['',99]){const c=new Calendar('2026-06-01',{today:moment.utc('2026-06-01'),schedule:{is_it_working_day:()=>true},leave_days:[new Day({date:'2026-06-01',day_part:1,leave_type_id:id,sequelize})]});const d=c.as_for_template().weeks.flat().find(d=>d.val===1);expect(d.leave_color_class_morning).toBe('leave_type_color_1');expect(d.leave_color_class_afternoon).toBe('leave_type_color_1');expect(d.leaveLabel).toBe('morning (morning) afternoon (afternoon)');}
});
it('UNIT-LEAVE creation validates dates and policy before save, records optional comments and restricts cross-company views',async()=>{
  const saved={id:3,save:vi.fn(()=>P.resolve(saved))},comment=vi.fn(()=>P.resolve()),Leave={status_new:()=>1,status_approved:()=>2,does_skip_approval:()=>false,build:vi.fn(()=>saved)};
  const service=load('lib/model/leave/index.js',{'lib/model/db/index.js':{Leave},'lib/model/comment.js':{commentLeave:comment}});
  const employee={id:1,companyId:8,validate_overlapping:()=>P.resolve(),promise_boss:()=>P.resolve({id:2}),validate_leave_fits_into_remaining_allowance:()=>P.resolve()};
  const params={from_date:'2026-06-01',to_date:'2026-06-02',from_date_part:1,to_date_part:1,reason:'Reason'};
  expect(()=>service.createNewLeave({})).toThrow('validate');expect(()=>service.createNewLeave({for_employee:employee,of_type:{id:1},with_parameters:{...params,to_date:'2026-05-01'}})).toThrow();
  expect(await service.createNewLeave({for_employee:employee,of_type:{id:1},with_parameters:params})).toBe(saved);expect(Leave.build.mock.calls[0][0]).toMatchObject({userId:1,approverId:2,status:1,leaveTypeId:1});expect(comment).toHaveBeenCalledWith({leave:saved,comment:'Reason',companyId:8});
  Leave.does_skip_approval=()=>true;await service.createNewLeave({for_employee:employee,of_type:{id:1},with_parameters:{...params,reason:''}});expect(Leave.build.mock.calls[1][0].status).toBe(2);expect(comment).toHaveBeenCalledOnce();
  const dbModel={Leave:{findAll:vi.fn(()=>P.resolve([]))},User:{}};await expect(service.getLeaveForUserView({actingUser:{id:1,companyId:8},leaveId:'3',dbModel})).rejects.toThrow('same company');dbModel.Leave.findAll=()=>P.resolve([saved]);expect(await service.getLeaveForUserView({actingUser:{companyId:8},leaveId:'3',dbModel})).toBe(saved);
  const leave={id:3,userId:2,getUser:()=>P.resolve({companyId:8})};await expect(service.doesUserHasExtendedViewOfLeave({user:{id:1,companyId:9},leave})).rejects.toThrow('share company');
  for(const [admin,reports,expected] of [[true,[],true],[false,[{id:2}],true],[false,[{id:9}],false]])expect(await service.doesUserHasExtendedViewOfLeave({user:{id:1,companyId:8,is_admin:()=>admin,promise_supervised_users:()=>P.resolve(reports)},leave})).toBe(expected);
});
