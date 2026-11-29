import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const item=(id,name)=>({id,name,toJSON(){return {id,name};}}),company={id:8,get_today:()=>moment.utc('2026-06-01'),name_for_machine:()=> 'Team',leave_types:[item(1,'Z'),item(2,'A')],departments:[item(1,'Z'),item(2,'A')]};
  const user={id:1,companyId:8,company,getCompany:()=>P.resolve(company),get_company_with_all_leave_types:()=>P.resolve(company)};
  const rows=[{id:1,employeeLastName:'Z',employeeFullName:'Z User',departmentName:'Z',type:'Z',startDate:'2026-06-02',endDate:'2026-06-04',status:'Z',createdAt:'2026-06-01',approver:'Z'},
    {id:2,employeeLastName:'A',employeeFullName:'A User',departmentName:'A',type:'A',startDate:'2026-06-01',endDate:'2026-06-02',status:'A',createdAt:'2026-05-01',approver:'A'}];
  const get=vi.fn(()=>P.resolve({leaves:[...rows]})),detail={users_and_leaves:[{user:{id:1,email:'a@team.test',name:'Ada',lastname:'User'},statistics:{deducted_days:1,leave_type_break_down:{pretty_version:[{name:'Annual',stat:1}]}}}],related_departments:[],current_department:null};
  const team=vi.fn(()=>P.resolve(detail));function Team(){this.promise_team_view_details=team;this.inject_statistics=({team_view_details})=>P.resolve(team_view_details);}
  const router=routes.load('lib/route/reports.js',{'lib/model/Report.js':{fetchLeavesForLeavesReport:get},'lib/model/team_view.js':Team});return {router,user,company,rows,get,detail,team,Team};
}
it.each([undefined,'invalid','employeeFullName','departmentName','type','startDate','endDate','status','createdAt','approver'])('UNIT-REPORT-ROUTE sorting %s yields the selected order with safe fallback',async(sort_by)=>{
  const f=fixture(),r=await routes.invoke(f.router,'get','/leaves/',{...f,query:{sort_by,start_date:'2026-06-01',end_date:'2026-06-30',department:'1',leave_type:'2'}});expect(r.reply.args[0]).toBe('report/leaves');expect(r.reply.args[1].leaves.map(l=>l.id)).toEqual([2,1]);expect(r.reply.args[1].leaveTypes.map(t=>t.id)).toEqual(['2','1']);expect(r.reply.args[1].departments.map(t=>t.id)).toEqual(['2','1']);expect(f.get.mock.calls[0][0]).toMatchObject({departmentId:'1',leaveTypeId:'2'});
});
it('UNIT-REPORT-ROUTE absent filters/associations use current month and empty choices; CSV retains all rows',async()=>{
  const f=fixture();delete f.company.leave_types;delete f.company.departments;let r=await routes.invoke(f.router,'get','/leaves/',f);expect(r.reply.args[1]).toMatchObject({startDateStr:'2026-06-01',endDateStr:'2026-06-30',leaveTypes:[],departments:[]});
  r=await routes.invoke(f.router,'get','/leaves/',{...f,query:{'as-csv':'1'}});expect(r.attachments[0]).toContain('Team_leaves_report_between_2026_06_01');expect(r.reply.args[0]).toContain('Employee,Department,Leave Type');expect(r.reply.args[0]).toContain('A User');
});
it.each([false,true])('UNIT-REPORT-ROUTE known error=%s returns an appropriate bounded error and redirect',async(known)=>{
  const f=fixture(),error=Object.assign(new Error('offline'),known?{tom_error:true,user_error_message:'Choose a valid range'}:{});f.get.mockImplementation(()=>P.reject(error));
  let r=await routes.invoke(f.router,'get','/leaves/',f);expect(r.reply.args).toEqual([known?'./':'../']);expect(r.errors[0]).toContain(known?'Choose a valid range':'Failed to produce');
  f.team.mockImplementation(()=>P.reject(error));r=await routes.invoke(f.router,'get','/allowancebytime/',f);expect(r.reply.args).toEqual([known?'./':'../']);
});
it('UNIT-REPORT-ROUTE allowance HTML and nonempty/empty CSV use dynamic type columns and exact period',async()=>{
  const f=fixture();expect((await routes.invoke(f.router,'get','/',f)).reply.args[0]).toBe('report/index');
  let r=await routes.invoke(f.router,'get','/allowancebytime/',f);expect(r.reply.args[1].same_month).toBe(true);
  r=await routes.invoke(f.router,'get','/allowancebytime/',{...f,query:{start_date:'2026-01-01',end_date:'2026-02-01',department:'2','as-csv':'1'}});expect(r.reply.args[0]).toContain('Annual');expect(r.reply.args[0]).toContain('a@team.test');expect(r.attachments[0]).toContain('2026_01_and_2026_02');
  f.detail.users_and_leaves=[];r=await routes.invoke(f.router,'get','/allowancebytime/',{...f,query:{'as-csv':'1'}});expect(r.reply.args[0]).toContain('days deducted from allowance');
});
it('UNIT-FEED calendar events preserve all-day/half-day times and comments while ignoring ordinary working days',async()=>{
  const f=fixture(),events=[],cal={name:vi.fn(),createEvent:v=>events.push(v),toString:()=> 'ICAL'},person={full_name:()=> 'Ada User',company:f.company};
  const days=[{}, {moment:moment.utc('2026-06-01'),is_leave_morning:true,is_leave_afternoon:true,leave_obj:{id:1}},
    {moment:moment.utc('2026-06-02'),is_leave_afternoon:true,leave_obj:{id:2}}, {moment:moment.utc('2026-06-03'),is_leave_morning:true,leave_obj:{id:3}}];
  person.promise_calendar=()=>P.resolve([{as_for_team_view:()=>days}]);const model={UserFeed:{find:()=>P.resolve({user:person,is_calendar:()=>true})},User:{},Company:{get_mode_readonly_holidays:()=>2}};
  const router=routes.load('lib/route/feed.js',{'ical-generator':()=>cal,'lib/model/comment.js':{getCommentsForLeave:({leave})=>P.resolve(leave.id===1?[{comment:'Reason'}]:[])}});
  const r=await routes.invoke(router,'get','/:token/ical.ics',{model,params:{token:'fixture'}});expect(r.reply.args).toEqual(['ICAL']);expect(events).toHaveLength(3);expect(events.map(e=>[e.start.getUTCHours(),e.end.getUTCHours(),e.allDay])).toEqual([[9,17,true],[13,17,false],[9,13,false]]);expect(events[0].description).toBe('With comments: Reason');expect(events[1].description).toBe('');
});
it('UNIT-FEED team feed aggregates months and unknown tokens disclose no account details',async()=>{
  const f=fixture(),cal={name:vi.fn(),createEvent:vi.fn(),toString:()=> 'ICAL'},user={full_name:()=> 'Ada',company:f.company};
  const model={UserFeed:{find:()=>P.resolve({user,is_calendar:()=>false})},Company:{get_mode_readonly_holidays:()=>2},User:{}};
  function Team(){this.promise_team_view_details=()=>P.resolve({users_and_leaves:[{user,days:[{}]}]});}
  const router=routes.load('lib/route/feed.js',{'ical-generator':()=>cal,'lib/model/team_view.js':Team,'lib/config.js':{get:()=>1},'lib/model/comment.js':{getCommentsForLeave:()=>P.resolve([])}});
  expect((await routes.invoke(router,'get','/:token/ical.ics',{model,params:{token:'fixture'}})).reply.args).toEqual(['ICAL']);expect(cal.name).toHaveBeenCalledWith("Ada's team whereabout");model.UserFeed.find=()=>P.resolve(null);expect((await routes.invoke(router,'get','/:token/ical.ics',{model,params:{token:'wrong'}})).reply.args).toEqual(['N/A']);
});
