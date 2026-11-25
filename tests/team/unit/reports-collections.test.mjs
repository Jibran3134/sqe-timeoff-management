import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment');
const collection=require('../../../lib/model/leave_collection')(),report=require('../../../lib/model/Report');
const states={status_new:()=>1,status_approved:()=>2,status_rejected:()=>3,status_pended_revoke:()=>4,status_canceled:()=>5};
const leave=(id,start,end,extras={})=>({id,date_start:start,date_end:end,get_start_leave_day:()=>({date:start}),get_end_leave_day:()=>({date:end}),
  sequelize:{models:{Leave:states}},createdAt:'2026-01-01',status:2,day_part_start:1,day_part_end:1,leaveTypeId:1,userId:7,
  get_deducted_days_number:()=>2,...extras});
it('UNIT-COLLECTION groups descending years and totals deductions; stable date ties remain together',async()=>{
  expect(()=>collection.promise_to_group_leaves()).toThrow('leaves');expect(await collection.promise_to_group_leaves([])).toEqual([]);
  const rows=[leave(1,'2024-01-01','2024-01-02'),leave(2,'2026-01-01','2026-01-02'),leave(3,'2025-01-01','2025-01-02'),leave(4,'2026-01-01','2026-01-02')];
  expect((await collection.promise_to_group_leaves(rows)).map(g=>[g.year,g.total_deduction])).toEqual([['2026',4],['2025',2],['2024',2]]);
  expect((await collection.promise_to_sort_leaves(rows)).map(l=>l.id)).toEqual([2,4,3,1]);
});
it('UNIT-COLLECTION associates matching leave comments without attaching unrelated records',async()=>{
  const rows=[{id:1},{id:2}],findAll=vi.fn(()=>P.resolve([{entityId:1,comment:'note'}]));
  expect(await collection.enrichLeavesWithComments({leaves:rows,dbModel:{Comment:{findAll,getEntityTypeLeave:()=> 'LEAVE'}}})).toEqual([{id:1,comment:{entityId:1,comment:'note'}},{id:2}]);
  expect(findAll).toHaveBeenCalledWith({where:{entityId:{$in:[1,2]},entityType:'LEAVE'}});
});
it.each([1,2,3,4,5,99])('UNIT-REPORT leave status %s retains identity and missing-association fallbacks',status=>{
  const output=report.leaveIntoObject(leave(1,'2026-01-01','2026-01-02',{status}));
  expect(output).toMatchObject({id:1,employeeId:7,startDate:'2026-01-01',endDate:'2026-01-02',type:'N/A',deductedDays:'N/A',approver:'N/A',employeeFullName:'N/A',employeeLastName:'N/A',departmentId:null,departmentName:'N/A',createdAt:'2026-01-01'});
  expect(output.status).toBe(({1:'New',2:'Approved',3:'Rejected',4:'Pended Revoke',5:'Canceled'})[status]||'Unknown');
});
it('UNIT-REPORT loaded associations are projected and department remains optional',()=>{
  const user={full_name:()=> 'Ada User',lastname:'User',departmentId:8,department:{name:'Sales'}};
  const input=leave(5,'2026-01-01','2026-01-02',{leave_type:{name:'Annual'},approver:{full_name:()=> 'Supervisor'},user});
  expect(report.leaveIntoObject(input)).toMatchObject({type:'Annual',deductedDays:2,approver:'Supervisor',employeeFullName:'Ada User',departmentId:8,departmentName:'Sales'});
  delete user.department;expect(report.leaveIntoObject(input).departmentName).toBe('N/A');
});
it('UNIT-REPORT users are scoped by company and optional department; only date-window endpoints are included by existing policy',async()=>{
  const leaves=[leave(1,'2026-06-01','2026-06-03'),leave(2,'2026-05-28','2026-06-01'),leave(3,'2026-05-01','2026-05-02'),leave(4,'2026-07-01','2026-07-03')];
  const make=(id,dep)=>({id,DepartmentId:dep,department:{name:'Sales'},email:'u@test.com',full_name:()=> 'Name',reload_with_leave_details:()=>P.resolve(),promise_my_active_leaves_ever:()=>P.resolve(leaves)});
  const users=[make(1,1),make(2,2)];users.forEach(u=>u.reload_with_leave_details=()=>P.resolve(u));
  const findOne=vi.fn(()=>P.resolve({users})),scope=vi.fn(()=>({findOne}));
  const company={id:9,get_today:()=>moment.utc('2026-06-01'),sequelize:{models:{Company:{scope}}}};
  expect((await report.getUsersWithLeaves({company})).map(r=>r.leaves.map(l=>l.id))).toEqual([[1,2],[1,2]]);
  expect((await report.getUsersWithLeaves({company,departmentId:'2',startDate:moment.utc('2026-06-01'),endDate:moment.utc('2026-06-30')})).map(r=>r.user.id)).toEqual([2]);
  expect(findOne).toHaveBeenCalledWith({where:{id:9}});
});
it('UNIT-REPORT leaves export filters department/type and joins multiple comments while preserving uncommented rows',async()=>{
  const rows=[leave(1,'2026-06-01','2026-06-01'),leave(2,'2026-06-02','2026-06-02',{leaveTypeId:2})];
  const users=[1,2].map(DepartmentId=>({DepartmentId,promise_schedule_I_obey:()=>P.resolve(),getMyActiveLeavesForDateRange:()=>P.resolve(rows)}));
  const dbModel={User:{findAll:vi.fn(()=>P.resolve(users))},Comment:{getEntityTypeLeave:()=> 'LEAVE',findAll:()=>P.resolve([{entityId:1,comment:'First'},{entityId:1,comment:'Second'}])}};
  const all=await report.fetchLeavesForLeavesReport({actingUser:{companyId:8},dbModel});expect(all.leaves).toHaveLength(4);expect(all.leaves[0].comment).toBe('First. Second');expect(all.leaves[1].comment).toBe('');
  const filtered=await report.fetchLeavesForLeavesReport({actingUser:{companyId:8},dbModel,departmentId:'2',leaveTypeId:'2'});expect(filtered.leaves.map(l=>l.id)).toEqual([2]);
  expect(dbModel.User.findAll).toHaveBeenCalledWith({where:{companyId:8}});
});
