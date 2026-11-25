import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'log').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
it('UNIT-SUMMARY user lookup rejects missing and foreign companies and reveals allowance only to admin or manager',async()=>{
  const employee={id:2,companyId:8,full_name:()=> 'Ada User',get:()=>({name:'Sales'}),promise_allowance:()=>P.resolve({remaining:20}),promise_supervisors:()=>P.resolve([{full_name:()=> 'Boss'}])};
  const find=vi.fn(()=>P.resolve(employee)),model={User:{scope:()=>({find})}},user={id:1,companyId:8,is_admin:()=>false,promise_supervised_users:()=>P.resolve([])},router=routes.load('lib/route/users/summary.js');
  let r=await routes.invoke(router,'get','/summary/:userId/',{user,model,params:{userId:'2'}});expect(r.reply.args[1].userAllowance).toBeUndefined();expect(r.reply.args[1].supervisorNames).toEqual([]);
  user.is_admin=()=>true;r=await routes.invoke(router,'get','/summary/:userId/',{user,model,params:{userId:'2'}});expect(r.reply.args[1].userAllowance).toEqual({remaining:20});expect(r.reply.args[1].supervisorNames).toEqual(['Boss']);
  user.is_admin=()=>false;user.promise_supervised_users=()=>P.resolve([{id:2}]);expect((await routes.invoke(router,'get','/summary/:userId/',{user,model,params:{userId:'2'}})).reply.args[1].userAllowance).toBeDefined();
  for(const result of [null,{companyId:99}]){find.mockImplementation(()=>P.resolve(result));expect((await routes.invoke(router,'get','/summary/:userId/',{user,model,params:{userId:'2'}})).reply.args).toEqual(['Failed to get user details...']);}
});
it('UNIT-INTEGRATION health, report filters, projections and failures preserve explicit JSON boundaries',async()=>{
  const company={get_today:()=>moment.utc('2026-06-01'),leave_types:[]},user={id:1,companyId:8,company,get_company_with_all_leave_types:()=>P.resolve(company)};
  const detail={users_and_leaves:[{user:{id:2,email:'ada@team.test',lastname:'User',name:'Ada'},statistics:{deducted_days:1,leave_type_break_down:{pretty_version:[]}}}]},team=vi.fn(()=>P.resolve(detail)),absence=vi.fn(()=>P.resolve([{id:2}])),audit=vi.fn(()=>P.resolve([{id:3}]));
  function Team(){this.promise_team_view_details=team;this.inject_statistics=({team_view_details})=>P.resolve(team_view_details);}
  const passport={authenticate:()=>function authenticate(req,res,next){next();}},router=routes.load('lib/route/integration_api.js',{'lib/model/team_view.js':Team,'lib/model/Report.js':{getUsersWithLeaves:absence},'lib/model/audit.js':{getAudit:audit}},[passport]);
  expect((await routes.invoke(router,'get','/',{user})).reply.args).toEqual([{ok:true}]);
  for(const query of [{},{start_date:'2026-01-01',end_date:'2026-12-31',department:'2'}]){
    let r=await routes.invoke(router,'get','/report/allowance',{user,query});expect(r.reply.args[0].data[0][0]).toMatchObject({userId:2,userEmail:'ada@team.test',deductedDays:1});r=await routes.invoke(router,'get','/report/absence',{user,query});expect(r.reply.args[0]).toEqual([{id:2}]);
  }
  expect((await routes.invoke(router,'get','/audit/',{user})).reply.args[0]).toEqual([{id:3}]);expect(audit).toHaveBeenCalledWith({companyId:8});
  for(const [fn,path] of [[team,'/report/allowance'],[absence,'/report/absence'],[audit,'/audit/']]){fn.mockImplementation(()=>P.reject(new Error('offline')));expect((await routes.invoke(router,'get',path,{user})).reply.args[0].error).toBeDefined();}
  expect((await routes.invoke(router,'all',/.*/,{isAuthenticated:()=>true})).reply.kind).toBe('next');const denied=await routes.invoke(router,'all',/.*/,{isAuthenticated:()=>false});expect(denied.res.statusCode).toBe(401);expect(denied.reply.args).toEqual([{ok:false}]);
});
it('UNIT-GUARDS admin and authenticated-dashboard gates require the appropriate identity',async()=>{
  const admin=require('../../../lib/middleware/ensure_user_is_admin');
  for(const user of [undefined,{is_admin:()=>false},{is_admin:()=>true}]){const res={redirect_with_session:vi.fn()},next=vi.fn();admin({user},res,next);expect(next).toHaveBeenCalledTimes(user?.is_admin()?1:0);expect(res.redirect_with_session).toHaveBeenCalledTimes(user?.is_admin()?0:1);}
  const router=routes.load('lib/route/dashboard.js');expect((await routes.invoke(router,'all',/.*/,{user:{}})).reply.kind).toBe('next');expect((await routes.invoke(router,'all',/.*/)).reply.args).toEqual([303,'/']);
});
