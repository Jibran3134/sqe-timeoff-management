import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
const form={name:'Ada',lastname:'User',email_address:'ada@team.test',department:'2',start_date:'2026-01-01',password_one:'pass',password_confirm:'pass'};
function fixture(){
  const schedule={id:1},department={id:2,name:'Sales'},employee={id:2,companyId:8,DepartmentId:2,name:'Ada',lastname:'User',email:'ada@team.test',admin:false,end_date:null,department,my_leaves:[],full_name:()=> 'Ada User',is_active:()=>true,calculate_number_of_days_taken_from_allowance:()=>5,get_leave_statistics_by_types:()=>[{days_taken:2},{days_taken:0}],get:()=>({id:2,name:'Ada'})};
  const allowance={total_number_of_days_in_allowance:20,number_of_days_taken_from_allowance:5,number_of_days_available_in_allowance:15};
  const company={id:8,name:'Team',name_for_machine:()=> 'Team',get_today:()=>moment.utc('2026-06-01'),normalise_date:s=>s,departments:[department,{id:3,name:'Z'}],users:[employee],getBank_holidays:()=>P.resolve([])};
  company.getDepartments=()=>P.resolve(company.departments);
  Object.assign(employee,{company,promise_schedule_I_obey:()=>P.resolve(schedule),reload_with_session_details:()=>P.resolve(employee),reload_with_leave_details:()=>P.resolve(employee),promise_allowance:()=>P.resolve(allowance),promise_adjustmet_for_year:()=>P.resolve(1),promise_carried_over_allowance_for_year:()=>P.resolve(2),promise_my_active_leaves_ever:()=>P.resolve([]),promise_calendar:()=>P.resolve([{as_for_template:()=>({month:'June'})}]),get_company_with_all_leave_types:()=>P.resolve(company),promise_supervisors:()=>P.resolve([]),updateAttributes:vi.fn(()=>P.resolve(employee)),promise_to_update_adjustment:vi.fn(()=>P.resolve()),remove:vi.fn(()=>P.resolve())});
  const user={id:1,companyId:8,company,getCompany:vi.fn(()=>P.resolve(company)),get_company_for_add_user:()=>P.resolve(company),get_company_for_user_details:()=>P.resolve(company)};
  const model={Department:{default_order_field:()=> 'name'},User:{hashify_password:v=>'hash:'+v,find_by_email:vi.fn(()=>P.resolve(null)),count:vi.fn(()=>P.resolve(1))},Leave:{status_approved:()=>2,status_new:()=>1,status_pended_revoke:()=>4},LeaveType:{},Comment:{findAll:()=>P.resolve([]),getEntityTypeLeave:()=> 'LEAVE'}};
  const services={validate_email_to_be_free:vi.fn(()=>P.resolve()),add_user:vi.fn(v=>P.resolve(v)),add_users_in_bulk:vi.fn(()=>P.resolve({users:[{email:'a@team.test'},{email:'b@team.test'}],errors:[{email:'bad@team.test',error:'invalid'}]})),email:vi.fn(()=>P.resolve()),audit:vi.fn(()=>P.resolve())};
  const file={size:20,filepath:'fixture'},csv={value:'email,lastname,name,department\na@team.test,User,Ada,Sales'};
  let uploadLimits;
  function IncomingForm(options){uploadLimits=options;this.parse=(req,done)=>done(null,{}, {users_import:[file]});}
  function Email(){this.promise_add_new_user_email=services.email;}
  const router=routes.load('lib/route/users/index.js',{'lib/model/user_importer.js':services,'lib/email.js':Email,'lib/model/audit.js':{getAuditCaptureForUser:()=>services.audit},formidable:{IncomingForm},fs:{...require('node:fs'),readFileAsync:()=>P.resolve(csv.value)}});
  return {router,user,employee,company,model,services,file,csv,allowance,get uploadLimits(){return uploadLimits;}};
}
it('UNIT-USERS add/import screens and sample export preserve department identity and human-readable fields',async()=>{
  const f=fixture();expect((await routes.invoke(f.router,'get','/add/',f)).reply.args[0]).toBe('user_add');expect((await routes.invoke(f.router,'get','/import/',f)).reply.args[0]).toBe('users_import');const sample=await routes.invoke(f.router,'post','/import-sample/',f);expect(sample.attachments).toEqual(['Team.csv']);expect(sample.reply.args[0]).toContain('ada@team.test,User,Ada,Sales');
});
it.each([{}, {email_address:'bad'},{department:'bad'},{adjustment:'bad'},{adjustment:'0.25'},{start_date:'bad'},{end_date:'bad'},{end_date:'2025-01-01'},{password_confirm:'different'},{password_one:''}])('UNIT-USERS add input %j validates before write',async(overrides)=>{
  const f=fixture(),r=await routes.invoke(f.router,'post','/add/',{...f,body:{...form,...overrides}});if(Object.keys(overrides).length){expect(r.errors.length).toBeGreaterThan(0);expect(f.services.add_user).not.toHaveBeenCalled();}else{expect(f.services.add_user).toHaveBeenCalledWith(expect.objectContaining({email:'ada@team.test',department_id:'2',company_id:8}));expect(f.services.email).toHaveBeenCalledOnce();expect(r.messages.join(' ')).toContain('successfully added');}
});
it('UNIT-USERS LDAP account creation permits omitted password and handled domain errors remain visible',async()=>{
  const f=fixture();f.company.ldap_auth_enabled=true;expect((await routes.invoke(f.router,'post','/add/',{...f,body:{...form,password_one:'',password_confirm:''}})).errors).toEqual([]);
  for(const error of [new Error('offline'),Object.assign(new Error('domain error'),{tom_error:true,user_error_message:'Email unavailable'})]){
    f.services.add_user.mockImplementation(()=>P.reject(error));const r=await routes.invoke(f.router,'post','/add/',{...f,body:form});expect(r.errors).toContain('Failed to add new user');if(error.tom_error)expect(r.errors).toContain('Email unavailable');
  }
});
it.each(['valid','empty','large','too-many','all-success','all-failed'])('UNIT-USERS import %s validates file limits and reports each imported/failed account',async(scenario)=>{
  const f=fixture();if(scenario==='empty')f.file.size=0;if(scenario==='large')f.file.size=2097153;if(scenario==='too-many')f.csv.value=Array(203).fill('a,b,c,d').join('\n');
  if(scenario==='all-success')f.services.add_users_in_bulk.mockImplementation(()=>P.resolve({users:[{email:'a@team.test'}],errors:[]}));if(scenario==='all-failed')f.services.add_users_in_bulk.mockImplementation(()=>P.resolve({users:[],errors:[{email:'bad',error:'invalid'}]}));
  const r=await routes.invoke(f.router,'post','/import/',f);expect(f.uploadLimits).toEqual({maxFileSize:2097152,maxFieldsSize:65536});expect(r.reply.args).toEqual(['/users/import/']);if(['empty','large','too-many'].includes(scenario)){expect(f.services.add_users_in_bulk).not.toHaveBeenCalled();expect(r.errors.join(' ')).toContain('Failed to import');}else{expect(f.services.add_users_in_bulk).toHaveBeenCalled();expect(r.messages.length).toBe(scenario==='all-failed'?0:1);expect(r.errors.length).toBe(scenario==='all-success'?0:1);}
});
it.each(['/edit/:user_id/','/edit/:user_id/absences/','/edit/:user_id/schedule/','/edit/:user_id/calendar/'])('UNIT-USERS %s loads scoped employee data and rejects malformed IDs',async(path)=>{
  const f=fixture();let r=await routes.invoke(f.router,'get',path,{...f,params:{user_id:'2'},query:{year:'2026'}});expect(r.reply.args[0]).toBe('user_details');expect(r.reply.args[1].employee).toBe(f.employee);
  r=await routes.invoke(f.router,'get',path,{...f,params:{user_id:'bad'}});expect(r.reply.kind).toBe('redirect_with_session');
});
it('UNIT-USERS absences with zero allowance show zero percentages and default-year calendar remains stable',async()=>{
  const f=fixture();f.allowance.total_number_of_days_in_allowance=0;const r=await routes.invoke(f.router,'get','/edit/:user_id/absences/',{...f,params:{user_id:'2'}});expect(r.reply.args[1].leave_statistics.used_so_far_percent).toBe(0);expect(r.reply.args[1].leave_statistics.remaining_percent).toBe(0);expect((await routes.invoke(f.router,'get','/edit/:user_id/calendar/',{...f,params:{user_id:'2'}})).reply.args[1].current_year).toBe('2026');
});
it.each(['normal','adjustment','half-adjustment','zero-adjustment','admin-revoke','last-admin','email-conflict','reactivate','reactivate-foreign','dated-reactivate','dated-still-inactive'])('UNIT-USERS edit %s preserves account/email/admin constraints and audit updates',async(scenario)=>{
  const f=fixture(),body={...form,password_one:'',password_confirm:''};
  if(scenario.includes('adjustment')){body.adjustment=scenario==='zero-adjustment'?'0':scenario==='half-adjustment'?'0.5':'2';body.back_to_absences='1';}
  if(['admin-revoke','last-admin'].includes(scenario)){f.employee.admin=true;if(scenario==='last-admin')f.model.User.count.mockImplementation(()=>P.resolve(0));}
  if(scenario==='email-conflict'){body.email_address='other@team.test';f.model.User.find_by_email.mockImplementation(()=>P.resolve({id:4}));}
  if(scenario.includes('reactivate')||scenario==='dated-still-inactive'){f.employee.end_date='2025-01-01';if(scenario==='reactivate-foreign')f.model.User.find_by_email.mockImplementation(()=>P.resolve({companyId:99}));if(scenario==='dated-reactivate')body.end_date='2999-01-01';if(scenario==='dated-still-inactive')body.end_date='2026-01-02';}
  const r=await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body,params:{user_id:'2'}});
  if(['last-admin','email-conflict','reactivate-foreign'].includes(scenario)){expect(r.errors.length).toBeGreaterThan(0);expect(f.employee.updateAttributes).not.toHaveBeenCalled();}
  else{expect(f.employee.updateAttributes).toHaveBeenCalledOnce();expect(f.services.audit).toHaveBeenCalledOnce();if(scenario.includes('adjustment'))expect(f.employee.promise_to_update_adjustment).toHaveBeenCalledWith({year:moment.utc().format('YYYY'),adjustment:body.adjustment});}
});
it('UNIT-USERS edit hashes explicit new passwords and malformed IDs never persist changes',async()=>{
  const f=fixture();await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body:form,params:{user_id:'2'}});expect(f.employee.updateAttributes.mock.calls[0][0].password).toBe('hash:pass');f.employee.updateAttributes.mockClear();expect((await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body:{...form,back_to_absences:'1'},params:{user_id:'bad'}})).reply.args).toEqual(['./absences/']);expect(f.employee.updateAttributes).not.toHaveBeenCalled();
});
it.each([false,true])('UNIT-USERS removal failure=%s records successful removals only',async(failure)=>{
  const f=fixture();if(failure)f.employee.remove.mockImplementation(()=>P.reject(new Error('admin cannot remove')));const r=await routes.invoke(f.router,'post','/delete/:user_id/',{...f,params:{user_id:'2'}});expect(f.services.audit).toHaveBeenCalledTimes(failure?0:1);expect(r.reply.args).toEqual([failure?'../../edit/2/':'../..']);
});
it('UNIT-USERS search accepts JSON/email only and returns same-company query results',async()=>{
  const f=fixture();expect((await routes.invoke(f.router,'all','/search/',{...f,accepts:()=>false})).reply.kind).toBe('redirect_with_session');expect((await routes.invoke(f.router,'all','/search/',{...f,accepts:()=>true,body:{email:'bad'}})).reply.args).toEqual([[]]);
  expect((await routes.invoke(f.router,'all','/search/',{...f,accepts:()=>true,body:{email:'ADA@team.test'}})).reply.args[0]).toEqual([f.employee]);f.company.users=[];expect((await routes.invoke(f.router,'all','/search/',{...f,accepts:()=>true,body:{email:'a@team.test'}})).reply.args).toEqual([[]]);
});
it('UNIT-USERS list and CSV project department and allowance fields with optional department query',async()=>{
  const f=fixture();let r=await routes.invoke(f.router,'get','/',f);expect(r.reply.args[0]).toBe('users');expect(r.reply.args[1].users_info[0]).toMatchObject({user_id:2,department_name:'Sales',number_of_days_available_in_allowance:15});
  r=await routes.invoke(f.router,'get','/',{...f,query:{department:'2','as-csv':'1'}});expect(r.attachments[0]).toContain('Team_employees_on_2026_Jun_01.csv');expect(r.reply.args[0]).toContain('ada@team.test,User,Ada,Sales,15,5');
});
it('UNIT-USERS list sorts multiple users by last name rather than database return order',async()=>{
  const f=fixture();f.company.users.unshift({...f.employee,id:3,lastname:'Z'});const r=await routes.invoke(f.router,'get','/',f);expect(r.reply.args[1].users_info.map(u=>u.user_lastname)).toEqual(['User','Z']);
});
it('UNIT-USERS empty start date is rejected and omitted password/adjustment leave those fields untouched',async()=>{
  const f=fixture();let r=await routes.invoke(f.router,'post','/add/',{...f,body:{...form,start_date:''}});expect(r.errors.length).toBeGreaterThan(0);
  await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body:{...form,password_one:'',password_confirm:'',adjustment:''},params:{user_id:'2'}});expect(f.employee.updateAttributes.mock.calls[0][0]).not.toHaveProperty('password');expect(f.employee.promise_to_update_adjustment).not.toHaveBeenCalled();
});
it('UNIT-USERS a late validation error from the session contract returns to the add form without claiming success',async()=>{
  const f=fixture();let checks=0;const session={flash_has_errors:()=>++checks>1,flash_error:vi.fn(),flash_message:vi.fn()};const r=await routes.invoke(f.router,'post','/add/',{...f,body:form,session});expect(r.reply.args).toEqual(['../add/']);expect(session.flash_message).not.toHaveBeenCalled();
});
it('UNIT-USERS foreign email reactivation is rejected for a future end date and write failures propagate to the controller catch',async()=>{
  const f=fixture();f.employee.end_date='2025-01-01';f.model.User.find_by_email.mockImplementation(()=>P.resolve({companyId:99}));let r=await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body:{...form,end_date:'2999-01-01'},params:{user_id:'2'}});expect(r.errors.join(' ')).toContain('active account');
  f.employee.end_date=null;f.model.User.find_by_email.mockImplementation(()=>P.resolve(null));f.employee.updateAttributes.mockImplementation(()=>P.reject(new Error('offline')));r=await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body:form,params:{user_id:'2'}});expect(r.errors).toContain('Failed to save changes.');
});
it('UNIT-USERS an unused new email is accepted and list rendering restores each leave’s owner association',async()=>{
  const f=fixture();const r=await routes.invoke(f.router,'post','/edit/:user_id/',{...f,body:{...form,email_address:'free@team.test'},params:{user_id:'2'}});expect(r.errors).toEqual([]);expect(f.employee.updateAttributes).toHaveBeenCalledWith(expect.objectContaining({email:'free@team.test'}));
  f.employee.my_leaves=[{id:9}];await routes.invoke(f.router,'get','/',f);expect(f.employee.my_leaves[0].user).toBe(f.employee);
});
