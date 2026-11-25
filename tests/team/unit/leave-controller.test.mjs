import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const company={leave_types:[{id:1}],get_today:()=>moment.utc('2026-06-01'),is_mode_readonly_holidays:()=>false};
  const user={id:1,companyId:8,company,get_company_with_all_leave_types:()=>P.resolve(company),promise_users_I_can_manage:()=>P.resolve([user]),promise_calendar:()=>P.resolve([{as_for_template:()=>({month:'June'})}]),reload_with_leave_details:()=>P.resolve(user),promise_supervisors:()=>P.resolve([]),promise_allowance:()=>P.resolve({available:20}),get_leave_statistics_by_types:()=>[{days_taken:0},{days_taken:1}]};
  const leave={id:3,userId:1,status:2,user:{full_name:()=> 'Ada User'},reload:()=>P.resolve(leave),reloadWithAssociates:()=>P.resolve(leave),is_new_leave:()=>leave.status===1,is_pended_revoke_leave:()=>leave.status===4,is_auto_approve:()=>false,
    promise_to_approve:vi.fn(()=>P.resolve(leave)),promise_to_reject:vi.fn(()=>P.resolve(leave)),promise_to_cancel:vi.fn(()=>P.resolve(leave)),promise_to_revoke:vi.fn(()=>P.resolve(leave)),get_start_leave_day:()=>({date:'2026-06-01'}),get_deducted_days_number:()=>1};
  user.promise_my_leaves=()=>P.resolve([leave]);user.promise_leaves_to_be_processed=()=>P.resolve([leave]);user.promise_cancelable_leaves=()=>P.resolve([leave]);
  const model={Leave:{findOne:()=>P.resolve(leave),status_approved:()=>2},User:{},LeaveType:{},Comment:{findAll:()=>P.resolve([]),getEntityTypeLeave:()=> 'LEAVE'},UserFeed:{promise_new_feed:vi.fn(({type})=>P.resolve({type,feed_token:type}))}};
  user.sequelize={models:model};user.getFeeds=()=>P.resolve([]);
  const email=vi.fn(()=>P.resolve());function Email(){for(const action of ['request','request_decision','request_cancel','request_revoke'])this['promise_leave_'+action+'_emails']=email;}
  const create=vi.fn(()=>P.resolve(leave)),access={getLeaveForUserView:vi.fn(()=>P.resolve(leave)),doesUserHasExtendedViewOfLeave:vi.fn(()=>P.resolve(false))};
  const detail={users_and_leaves:[{user:{department:{id:1,name:'Z'}}},{user:{department:{id:2,name:'A'}}}],related_departments:[],current_department:null};
  const getTeam=vi.fn(()=>P.resolve(detail));function Team(){this.promise_team_view_details=getTeam;this.inject_statistics=({team_view_details})=>P.resolve(team_view_details);this.restrainStatisticsForUser=({team_view_details})=>P.resolve(team_view_details);}
  const stubs={'lib/email.js':Email,'lib/model/leave/index.js':{...access,createNewLeave:create},'lib/route/validator/leave_request.js':({req})=>req.body,'lib/model/team_view.js':Team,'lib/model/Report.js':{leaveIntoObject:l=>({id:l.id})},'lib/model/comment.js':{getCommentsForLeave:()=>P.resolve([{comment:'Reason'}])}};
  return {user,company,leave,model,email,create,access,getTeam,detail,calendar:routes.load('lib/route/calendar.js',stubs),requests:routes.load('lib/route/requests.js',stubs)};
}
it.each(['self','selected','invalid-user','invalid-type','readonly','storage-error'])('UNIT-BOOK controller %s selects authorized identities and reports failure without success',async(scenario)=>{
  const f=fixture(),body={leave_type:'1'};if(scenario==='selected')body.user=0;if(scenario==='invalid-user')body.user=9;if(scenario==='invalid-type')body.leave_type='9';if(scenario==='readonly')f.company.is_mode_readonly_holidays=()=>true;if(scenario==='storage-error')f.create.mockImplementation(()=>P.reject(Object.assign(new Error('offline'),{user_message:'Try later'})));
  if(scenario==='selected'||scenario==='storage-error')body.redirect_back_to='/requests/';
  const r=await routes.invoke(f.calendar,'post','/bookleave/',{...f,body});if(['self','selected'].includes(scenario)){expect(f.create.mock.calls[0][0].for_employee).toBe(f.user);expect(f.email).toHaveBeenCalledOnce();expect(r.messages).toContain('New leave request was added');}else{expect(r.errors).toContain('Failed to create a leave request');expect(r.messages).toEqual([]);}expect(r.reply.args).toEqual([body.redirect_back_to||'../']);
});
it('UNIT-CALENDAR controller year selection and statistics expose only used leave types',async()=>{
  const f=fixture();for(const query of [{},{year:'2025',show_full_year:'true'}]){const r=await routes.invoke(f.calendar,'get','/',{...f,query});expect(r.reply.args[1].current_year).toBe(query.year||'2026');expect(r.reply.args[1].leave_type_statistics).toEqual([{days_taken:1}]);}
});
it('UNIT-TEAM controller hidden/grouped/saved/default filters and error responses preserve session choices',async()=>{
  const f=fixture();f.company.is_team_view_hidden=true;expect((await routes.invoke(f.calendar,'get','/teamview/',f)).reply.args).toEqual(['/']);f.user.admin=true;
  let r=await routes.invoke(f.calendar,'get','/teamview/',{...f,query:{date:'2026-06-01',department:'2',save_current_department:'1',grouped_mode:'1',save_grouped_mode:'1'}});expect(r.req.session.teamViewDepartmentId).toBe('2');expect(r.req.session.teamViewGroupedMode).toBe(true);expect(r.reply.args[1].users_and_leaves_by_departments.map(d=>d.departmentName)).toEqual(['A','Z']);
  r=await routes.invoke(f.calendar,'get','/teamview/',{...f,sessionData:{teamViewDepartmentId:'1',teamViewGroupedMode:false}});expect(r.reply.args[1].grouped_mode).toBeUndefined();expect(f.getTeam).toHaveBeenLastCalledWith({department_id:'1'});
  for(const error of [new Error('offline'),Object.assign(new Error('bad range'),{user_message:'Correct range'})]){f.getTeam.mockImplementation(()=>P.reject(error));r=await routes.invoke(f.calendar,'get','/teamview/',{...f,query:{department:'bad',grouped_mode:''}});expect(r.errors[0]).toContain('Failed to access');if(error.user_message)expect(r.errors).toContain('Correct range');}
});
it('UNIT-CALENDAR feed listing creates missing feed types and regeneration accepts only the owner’s matching token',async()=>{
  const f=fixture();let r=await routes.invoke(f.calendar,'get','/feeds/',{...f,get:()=> 'host'});expect(r.reply.args[0]).toBe('feeds_list');expect(f.model.UserFeed.promise_new_feed).toHaveBeenCalledTimes(2);
  f.user.getFeeds=()=>P.resolve([{type:'calendar',feed_token:'own'},{type:'teamview',feed_token:'team'}]);f.model.UserFeed.promise_new_feed.mockClear();await routes.invoke(f.calendar,'get','/feeds/',{...f,get:()=> 'host'});expect(f.model.UserFeed.promise_new_feed).not.toHaveBeenCalled();
  await routes.invoke(f.calendar,'post','/feeds/regenerate/',{...f,body:{token:'unknown'}});expect(f.model.UserFeed.promise_new_feed).not.toHaveBeenCalled();await routes.invoke(f.calendar,'post','/feeds/regenerate/',{...f,body:{token:'own'}});expect(f.model.UserFeed.promise_new_feed).toHaveBeenCalledWith({user:f.user,type:'calendar'});
});
it('UNIT-CALENDAR leave summaries separate limited and supervised details and contain lookup errors',async()=>{
  const f=fixture();let r=await routes.invoke(f.calendar,'get','/leave-summary/:leaveId/',{...f,params:{leaveId:'3'}});expect(r.reply.args[1].limitedView).toBe(true);
  f.access.doesUserHasExtendedViewOfLeave.mockImplementation(()=>P.resolve(true));f.leave.getUser=()=>P.resolve({promise_schedule_I_obey:()=>P.resolve(),promise_my_leaves:()=>P.resolve([f.leave])});r=await routes.invoke(f.calendar,'get','/leave-summary/:leaveId/',{...f,params:{leaveId:'3'}});expect(r.reply.args[1].leave.commentsString).toBe('Reason');
  f.access.getLeaveForUserView.mockImplementation(()=>P.reject(new Error('foreign')));expect((await routes.invoke(f.calendar,'get','/leave-summary/:leaveId/',{...f,params:{leaveId:'bad'}})).reply.args).toEqual(['Failed to get leave details...']);
});
it('UNIT-REQUESTS overview preserves grouping and workflow queues',async()=>{
  const f=fixture(),r=await routes.invoke(f.requests,'get','/',f);expect(r.reply.args[0]).toBe('requests');expect(r.reply.args[1].my_leaves_grouped[0].leaves[0]).toBe(f.leave);
});
it.each(['approve','reject'])('UNIT-REQUESTS %s accepts pending/revocation states and rejects malformed/foreign/terminal requests',async(action)=>{
  for(const state of [1,4,2,'missing','bad']){const f=fixture();if(state==='missing')f.user.promise_leaves_to_be_processed=()=>P.resolve([]);else f.leave.status=state;const r=await routes.invoke(f.requests,'post','/'+action+'/',{...f,body:{request:state==='bad'?'bad':'3'}});expect(f.leave['promise_to_'+action]).toHaveBeenCalledTimes([1,4].includes(state)?1:0);expect([1,4].includes(state)?r.messages.length:r.errors.length).toBe(1);}
});
it.each([true,false])('UNIT-REQUESTS cancellation matching=%s updates only the cancelable list entry',async(matches)=>{
  const f=fixture(),r=await routes.invoke(f.requests,'post','/cancel/',{...f,body:{request:matches?'3':'99'}});expect(f.leave.promise_to_cancel).toHaveBeenCalledTimes(matches?1:0);expect(matches?r.messages.length:r.errors.length).toBe(1);
});
it.each(['bad','missing','terminal','self','managed','denied','auto'])('UNIT-REQUESTS revocation %s enforces source state and owner/manager permissions',async(scenario)=>{
  const f=fixture();if(scenario==='missing')f.model.Leave.findOne=()=>P.resolve(null);if(scenario==='terminal')f.leave.status=3;if(['managed','denied'].includes(scenario)){f.leave.userId=2;f.user.promise_users_I_can_manage=()=>P.resolve(scenario==='managed'?[{id:2}]:[]);}if(scenario==='auto')f.leave.is_auto_approve=()=>true;
  const r=await routes.invoke(f.requests,'post','/revoke/',{...f,body:{request:scenario==='bad'?'bad':'3'}});const allowed=['self','managed','auto'].includes(scenario);expect(f.leave.promise_to_revoke).toHaveBeenCalledTimes(allowed?1:0);expect(allowed?r.messages.length:r.errors.length).toBe(1);
});
