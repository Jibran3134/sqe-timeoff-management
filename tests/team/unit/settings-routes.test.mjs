import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const leaveType={id:1,name:'Annual',leaves:[],updateAttributes:vi.fn(()=>P.resolve()),destroy:vi.fn(()=>P.resolve())};
  const schedule={is_user_specific:()=>false,set:vi.fn(),save:vi.fn(()=>P.resolve()),destroy:vi.fn(()=>P.resolve())};
  const employee={id:3,promise_schedule_I_obey:()=>P.resolve(schedule)};
  const company={id:8,name:'Team',leave_types:[leaveType],getUsers:()=>P.resolve([employee]),get_available_date_formats:()=>['YYYY-MM-DD'],promise_schedule:()=>P.resolve(schedule),get:()=>({url:'ldap://local:389'}),set:vi.fn(),setDataValue:vi.fn(),regenerateIntegrationApiToken:vi.fn(()=>P.resolve()),name_for_machine:()=> 'Team'};
  company.save=vi.fn(()=>P.resolve(company));
  const services={carry:vi.fn(()=>P.resolve()),remove:vi.fn(()=>P.resolve()),backup:vi.fn(()=>P.resolve({promise_as_csv_string:()=>P.resolve('backup-data')}))};
  function Exporter(){this.promiseCompanySummary=services.backup;}
  const router=routes.load('lib/route/settings.js',{'lib/model/company/remover.js':{promiseToRemove:services.remove},'lib/model/calculateCarryOverAllowance.js':{calculateCarryOverAllowance:services.carry},'lib/model/company/exporter/index.js':Exporter});
  const user={id:1,email:'admin@team.test',companyId:8,getCompany:vi.fn(()=>P.resolve(company)),get_company_with_all_leave_types:()=>P.resolve(company)};
  const model={Schedule:{promise_to_build_default_for:vi.fn(()=>P.resolve({...schedule,is_user_specific:()=>true}))},LeaveType:{create:vi.fn(()=>P.resolve())},Leave:{}};
  return {router,user,model,company,schedule,employee,leaveType,services};
}
it('UNIT-SETTINGS general/authentication/API screens expose persisted configuration and complete carry-over choices',async()=>{
  const f=fixture();for(const [path,template] of [['/general/','general_settings'],['/company/authentication/','settings_company_authentication'],['/company/integration-api/','settings_company_integration_api']]){
    const r=await routes.invoke(f.router,'get',path,f);expect(r.reply.args[0]).toBe(template);expect(r.reply.args[1].company).toBe(f.company);if(path==='/general/')expect(r.reply.args[1].carryOverOptions).toHaveLength(22);
  }
});
it.each([{}, {country:'!'},{timezone:'invalid'},{carry_over:'bad'},{date_format:'invalid'}])('UNIT-SETTINGS company validation %j blocks invalid settings before save',async(overrides)=>{
  const f=fixture(),r=await routes.invoke(f.router,'post','/company/',{...f,body:{name:'Changed',country:'UK',date_format:'YYYY-MM-DD',timezone:'UTC',carry_over:'2',share_all_absences:'true',is_team_view_hidden:'true',...overrides}});
  if(Object.keys(overrides).length){expect(r.errors.length).toBeGreaterThan(0);expect(f.company.save).not.toHaveBeenCalled();}else{expect(f.company).toMatchObject({name:'Changed',country:'UK',date_format:'YYYY-MM-DD',timezone:'UTC',carry_over:'2',share_all_absences:true,is_team_view_hidden:true});expect(r.messages).toContain('Company was successfully updated');}
});
it('UNIT-SETTINGS failed company persistence is surfaced without a success message',async()=>{
  const f=fixture();f.company.save.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(f.router,'post','/company/',{...f,body:{country:'UK',date_format:'YYYY-MM-DD',timezone:'UTC',carry_over:'0'}});expect(r.errors.join(' ')).toContain('Failed to update');expect(r.messages).toEqual([]);
});
it.each([false,true])('UNIT-SETTINGS carry-over failure=%s communicates status and returns to settings',async(failure)=>{
  const f=fixture();if(failure)f.services.carry.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(f.router,'post','/carryOverUnusedAllowance/',f);expect(r.reply.args).toEqual(['/settings/general/']);expect(failure?r.errors.join(' '):r.messages.join(' ')).toContain(failure?'incident ID':'successfully carried');
});
it.each(['company','personal','default-personal','revoke','company-failure','personal-failure'])('UNIT-SETTINGS schedule %s saves/revokes the scoped schedule with the right feedback',async(scenario)=>{
  const f=fixture(),personal=!scenario.startsWith('company');if(personal&&scenario!=='default-personal')f.schedule.is_user_specific=()=>true;
  const body={monday:'1',friday:'1',...(personal?{user_id:'3'}:{})};if(scenario==='revoke')body.revoke_user_specific_schedule='1';if(scenario.endsWith('failure'))f.schedule.save.mockImplementation(()=>P.reject(new Error('offline')));
  const r=await routes.invoke(f.router,'post','/schedule/',{...f,body});expect(f.schedule.set.mock.calls).toHaveLength(7);
  if(scenario==='revoke')expect(f.schedule.destroy).toHaveBeenCalledOnce();
  if(scenario==='default-personal')expect(f.model.Schedule.promise_to_build_default_for).toHaveBeenCalledWith({user_id:3});
  expect(r.reply.args[0]).toBe(personal?'/users/edit/3/schedule/':'/settings/general/');expect(scenario.endsWith('failure')?r.errors.length:r.messages.length).toBe(1);
});
it.each(['empty','valid','bad-color','bad-limit','negative','storage-failure'])('UNIT-SETTINGS leave-type %s validates submitted changes and handles storage failures',async(scenario)=>{
  const f=fixture(),body=scenario==='empty'?{}:{name__new:'New',name__1:'Updated',color__1:'leave_type_color_2',limit__new:'0',limit__1:'2',first_record:'1',use_allowance__1:'true',auto_approve__1:'true'};
  if(scenario==='bad-color')body.color__new='red';if(scenario==='bad-limit')body.limit__new='x';if(scenario==='negative')body.limit__new='-1';if(scenario==='storage-failure')f.model.LeaveType.create.mockImplementation(()=>P.reject(new Error('offline')));
  const r=await routes.invoke(f.router,'post','/leavetypes',{...f,body});
  if(['empty','valid'].includes(scenario)){expect(r.messages).toContain('Changes to leave types were saved');if(scenario==='valid')expect(f.leaveType.updateAttributes).toHaveBeenCalledWith(expect.objectContaining({name:'Updated',color:'leave_type_color_2',limit:'2',sort_order:1,use_allowance:true,auto_approve:true}));else expect(f.leaveType.updateAttributes).not.toHaveBeenCalled();}
  else expect(r.errors.join(' ')).toContain('Failed to update leave types');
});
it.each(['bad','missing','used','valid'])('UNIT-SETTINGS leave-type deletion %s protects referenced and foreign types',async(scenario)=>{
  const f=fixture();if(scenario==='missing')f.company.leave_types=[];if(scenario==='used')f.leaveType.leaves=[{id:1}];const r=await routes.invoke(f.router,'post','/leavetypes/delete/:leave_type_id/',{...f,params:{leave_type_id:scenario==='bad'?'x':'1'}});if(scenario==='valid'){expect(f.leaveType.destroy).toHaveBeenCalledOnce();expect(r.messages.length).toBe(1);}else{expect(f.leaveType.destroy).not.toHaveBeenCalled();expect(r.errors.length).toBeGreaterThan(0);}
});
it.each(['enable','rotate','failure'])('UNIT-SETTINGS integration API %s persists its explicit flag and optional token regeneration',async(scenario)=>{
  const f=fixture();if(scenario==='failure')f.company.save.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(f.router,'post','/company/integration-api/',{...f,body:{integration_api_enabled:'true',...(scenario==='rotate'?{regenerate_token:'1'}:{})}});expect(f.company.set).toHaveBeenCalledWith('integration_api_enabled',true);expect(f.company.regenerateIntegrationApiToken).toHaveBeenCalledTimes(scenario==='rotate'?1:0);expect(scenario==='failure'?r.errors.length:r.messages.length).toBe(1);
});
it.each(['valid','invalid-url','denied'])('UNIT-SETTINGS LDAP %s checks the administrator before persisting settings',async(scenario)=>{
  const f=fixture(),close=vi.fn();f.company.get_ldap_server=()=>({on:()=>{},authenticate:(email,password,done)=>done(scenario==='denied'?new Error('denied'):null,{}),close});
  const r=await routes.invoke(f.router,'post','/company/authentication/',{...f,body:{url:scenario==='invalid-url'?'http://invalid':'ldap://local:389',binddn:'bind',bindcredentials:'secret-fixture',searchbase:'dc=team',password_to_check:'fixture',ldap_auth_enabled:'true',allow_unauthorized_cert:'false'}});
  if(scenario==='valid'){expect(f.company.save).toHaveBeenCalledOnce();expect(r.messages).toContain('LDAP configuration was updated');}else{expect(f.company.save).not.toHaveBeenCalled();expect(r.errors.join(' ')).toContain('Failed to update LDAP');}
});
it.each([false,true])('UNIT-SETTINGS backup failure=%s exports a named attachment or returns a bounded error',async(failure)=>{
  const f=fixture();if(failure)f.services.backup.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(f.router,'get','/company/backup/',f);if(failure)expect(r.errors.join(' ')).toContain('Failed to download');else{expect(r.attachments).toEqual(['Team_backup.csv']);expect(r.reply.args).toEqual(['backup-data']);}
});
it.each([false,true])('UNIT-SETTINGS company removal failure=%s forwards confirmation and scoped actor',async(failure)=>{
  const f=fixture();if(failure)f.services.remove.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(f.router,'post','/company/delete/',{...f,body:{confirm_name:'Team'}});expect(f.services.remove).toHaveBeenCalledWith({company:f.company,byUser:f.user,confirmName:'Team'});expect(r.reply.args[0]).toBe(failure?'/settings/general/':'/');
});
it('UNIT-SETTINGS general screen sorts multiple leave types by name',async()=>{
  const f=fixture();f.company.leave_types.push({id:2,name:'A'});const r=await routes.invoke(f.router,'get','/general/',f);expect(r.reply.args[1].leave_types.map(t=>t.name)).toEqual(['A','Annual']);
});
it('UNIT-SETTINGS LDAP event errors and unexpected initialization errors are surfaced without persisting a lockout',async()=>{
  const body={url:'ldap://local:389',password_to_check:'fixture'};
  const f=fixture();f.company.get_ldap_server=()=>({on:(event,callback)=>callback(new Error('event failure')),authenticate:()=>{}});let r=await routes.invoke(f.router,'post','/company/authentication/',{...f,body});expect(r.errors[0]).toContain('Failed to validate');expect(f.company.save).not.toHaveBeenCalled();
  f.company.get_ldap_server=()=>{throw new Error('initialization failure');};r=await routes.invoke(f.router,'post','/company/authentication/',{...f,body});expect(r.errors[0]).toContain('Please contact customer service');
});
it('UNIT-SETTINGS late session errors after LDAP checks do not produce a success message',async()=>{
  const f=fixture();f.company.get_ldap_server=()=>({on:()=>{},authenticate:(email,password,done)=>done(null,{})});let checks=0;const session={flash_has_errors:()=>++checks>1,flash_error:vi.fn(),flash_message:vi.fn()};const r=await routes.invoke(f.router,'post','/company/authentication/',{...f,body:{url:'ldap://local:389'},session});expect(r.reply.kind).toBe('redirect_with_session');expect(session.flash_message).not.toHaveBeenCalled();
});
it('UNIT-SETTINGS missing employee or company handles scheduling failure before any schedule is loaded',async()=>{
  const f=fixture();f.company.getUsers=()=>P.resolve([]);let r=await routes.invoke(f.router,'post','/schedule/',{...f,body:{user_id:'99'}});expect(r.errors).toEqual(['Failed to save user schedule']);expect(r.reply.args).toEqual(['/users/']);
  f.user.getCompany.mockImplementation(()=>P.reject(new Error('offline')));r=await routes.invoke(f.router,'post','/schedule/',f);expect(r.errors).toEqual(['Failed to save company schedule']);expect(r.reply.args).toEqual(['/settings/general/']);
});
it('UNIT-SETTINGS an explicitly user-visible backup error is preserved for correction',async()=>{
  const f=fixture();f.services.backup.mockImplementation(()=>P.reject(Object.assign(new Error('Choose an available format'),{show_to_user:true})));const r=await routes.invoke(f.router,'get','/company/backup/',f);expect(r.errors[0]).toContain('Choose an available format');expect(r.attachments).toEqual([]);
});
