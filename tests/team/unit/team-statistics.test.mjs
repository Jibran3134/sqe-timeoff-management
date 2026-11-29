import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),Team=require('../../../lib/model/team_view');
afterEach(()=>vi.restoreAllMocks());
function fixture({admin=false,share=false}={}){
  const rows=[{user:{lastname:'Z',name:'Name'}},{user:{lastname:'A',name:'Name'}}];
  const department=(id,name)=>({id,name,promise_team_view_for_month:vi.fn(()=>P.resolve(rows)),promise_team_view_for_months_range:vi.fn(()=>P.resolve(rows))});
  const a=department(1,'Z'),b=department(2,'A'),company={get_today:()=>moment.utc('2026-06-01'),share_all_absences:share,getDepartments:()=>P.resolve([a,b])};
  const user={company,is_admin:()=>admin,getDepartment:()=>P.resolve(a),promise_supervised_departments:()=>P.resolve([a,b])};return {a,b,user};
}
it('UNIT-TEAM rejects simultaneous base and range dates',()=>{
  const {user}=fixture();expect(()=>new Team({user,base_date:moment.utc(),start_date:'2026-01-01',end_date:'2026-02-01'})).toThrow('all defined');
});
it.each([{admin:true},{share:true},{}])('UNIT-TEAM related departments deduplicate and sort; filter restricts the queried department %j',async(options)=>{
  const {user,a,b}=fixture(options),team=new Team({user});const all=await team.promise_team_view_details();expect(all.related_departments.map(d=>d.id)).toEqual([2,1]);expect(all.users_and_leaves.map(r=>r.user.lastname)).toEqual(['A','A','Z','Z']);
  a.promise_team_view_for_month.mockClear();b.promise_team_view_for_month.mockClear();const filtered=await team.promise_team_view_details({department_id:'2'});expect(filtered.current_department).toBe(b);expect(b.promise_team_view_for_month).toHaveBeenCalledOnce();expect(a.promise_team_view_for_month).not.toHaveBeenCalled();
});
it('UNIT-TEAM explicit range selects range collaborator; absent own department and unknown filter remain safe',async()=>{
  const {user,a}=fixture();user.getDepartment=()=>P.resolve(null);user.promise_supervised_departments=()=>P.resolve([a]);const team=new Team({user,start_date:'2026-01-01',end_date:'2026-03-01'});
  const result=await team.promise_team_view_details({department_id:'999'});expect(result.current_department).toBeUndefined();expect(a.promise_team_view_for_months_range).toHaveBeenCalledWith('2026-01-01','2026-03-01');
});
it('UNIT-TEAM statistics count approved working half-days only and separate allowance from non-allowance types',async()=>{
  const team=new Team({user:fixture().user}),approved={is_approved_leave:()=>true},pending={is_approved_leave:()=>false};
  const node={days:[{}, {leave_obj:pending,is_leave_morning:true,morning_leave_type_id:1},
    {leave_obj:approved,is_weekend:true,is_leave_morning:true,morning_leave_type_id:1},
    {leave_obj:approved,is_bank_holiday:true,is_leave_morning:true,morning_leave_type_id:1},
    {leave_obj:approved,is_leave_morning:true,morning_leave_type_id:1,is_leave_afternoon:true,afternoon_leave_type_id:2},
    {leave_obj:approved,is_leave_morning:true,morning_leave_type_id:2,is_leave_afternoon:true,afternoon_leave_type_id:1},
    {leave_obj:approved,is_leave_morning:true,morning_leave_type_id:99,is_leave_afternoon:true,afternoon_leave_type_id:99}]};
  const input={users_and_leaves:[node]},types=[{id:1,name:'Vacation',use_allowance:true},{id:2,name:'Sick',use_allowance:false}];
  expect(await team.inject_statistics({team_view_details:input,leave_types:types})).toBe(input);expect(node.statistics.deducted_days).toBe(1);expect(node.statistics.leave_type_break_down.lite_version).toMatchObject({1:1,2:1});expect(node.statistics.leave_type_break_down.pretty_version.map(t=>t.name)).toEqual(['Sick','Vacation']);
  expect((await team.inject_statistics({team_view_details:{users_and_leaves:[]}})).users_and_leaves).toEqual([]);
  vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});expect(()=>team.inject_statistics({})).toThrow('validate');
});
it('UNIT-TEAM statistics are retained only for users supervised by the observer',async()=>{
  const team=new Team({user:fixture().user}),detail={users_and_leaves:[{user:{id:1},statistics:{days:2}},{user:{id:2},statistics:{days:3}},{user:{id:3}}]};
  expect(await team.restrainStatisticsForUser({team_view_details:detail,user:{supervised_users:[{id:1}]}})).toBe(detail);expect(detail.users_and_leaves[0].statistics).toEqual({days:2});expect(detail.users_and_leaves[1].statistics).toBeUndefined();
});
it('UNIT-TEAM morning-only and afternoon-only records each deduct exactly half a working day',async()=>{
  const team=new Team({user:fixture().user}),leave_obj={is_approved_leave:()=>true},node={days:[{leave_obj,is_leave_morning:true,morning_leave_type_id:1},{leave_obj,is_leave_afternoon:true,afternoon_leave_type_id:1}]};await team.inject_statistics({team_view_details:{users_and_leaves:[node]},leave_types:[{id:1,name:'Annual',use_allowance:true}]});expect(node.statistics.deducted_days).toBe(1);expect(node.statistics.leave_type_break_down.lite_version[1]).toBe(1);
});
