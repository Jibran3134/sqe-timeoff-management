import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),unitModel=require('../helpers/unit-model.cjs'),P=require('bluebird'),moment=require('moment');
afterEach(()=>vi.restoreAllMocks());
it('UNIT-SCHEDULE weekdays, ownership, setters and validation enforce the schedule contract',async()=>{
  const {model,build}=unitModel('schedule');model.associate({Company:{},User:{}});expect(model.associations).toHaveLength(2);
  const defaults=build();for(const name of ['monday','tuesday','wednesday','thursday','friday','saturday','sunday']){
    defaults[name]=true;expect(defaults['works_'+name]()).toBe(true);defaults[name]=false;expect(defaults['works_'+name]()).toBe(false);
  }
  const company=await model.promise_to_build_default_for({company_id:8});expect(company.company_id).toBe(8);expect(company.is_user_specific()).toBe(false);
  const user=await model.promise_to_build_default_for({user_id:9});expect(user.is_user_specific()).toBe(true);
  expect(()=>model.promise_to_build_default_for({})).toThrow('either');expect(()=>company.is_it_working_day({})).toThrow('day');
  expect(company.is_it_working_day({day:'2026-06-01'})).toBe(true);expect(company.is_it_working_day({day:'2026-06-06'})).toBe(false);
  vi.spyOn(console,'error').mockImplementation(()=>{});
  const validators=model.options.validate;
  for(const values of [{},{company_id:1},{user_id:2},{company_id:1,user_id:2}]){
    if(values.company_id&&values.user_id)expect(()=>validators.relatesToEitherUserOrCompanyButNotBoth.call(values)).toThrow('both');
    else expect(()=>validators.relatesToEitherUserOrCompanyButNotBoth.call(values)).not.toThrow();
    if(!values.company_id&&!values.user_id)expect(()=>validators.relatesToUserOrCompany.call(values)).toThrow('related');
    else expect(()=>validators.relatesToUserOrCompany.call(values)).not.toThrow();
  }
});
it('UNIT-COMPANY defaults, formatting, LDAP transport options, token rotation and schedule fallback',async()=>{
  const ldapOptions=[];function Ldap(options){ldapOptions.push(options);}
  const {model,build,sequelize}=unitModel('company',{'ldapauth-fork':Ldap,'uuid/v4':()=> 'new-token'});
  const User={get_active_user_filter:()=>({active:true})},models={User,Department:{},BankHoliday:{},LeaveType:{},EmailAudit:{},Audit:{}};
  model.associate(models);model.loadScope(models);model.scopeAssociate(models);
  expect(model.associations).toHaveLength(6);expect(model.scopes.with_active_users()).toEqual({include:[{model:User,as:'users',where:{active:true}}]});
  const c=build({id:5,name:'A Company',date_format:'DD/MM/YYYY',timezone:'Asia/Karachi'});
  expect(c.name_for_machine()).toBe('A_Company');expect(c.get_default_date_format_for_date_picker()).toBe('dd/mm/yyyy');
  expect(c.get_available_date_formats()).toContain('YYYY-MM-DD');expect(c.normalise_date('03/06/2026')).toBe('2026-06-03');
  c.date_format='unknown';expect(c.get_default_date_format_for_date_picker()).toBe('yyyy-mm-dd');expect(c.get_today().format('YYYY-MM-DD')).toBe(moment.utc().tz('Asia/Karachi').format('YYYY-MM-DD'));
  c.mode=1;expect(c.is_mode_readonly_holidays()).toBe(false);c.mode=2;expect(c.is_mode_readonly_holidays()).toBe(true);
  expect(c.getSortedLeaveTypes()).toEqual([]);c.leave_types=[{name:'Z'},{name:'A'}];expect(c.getSortedLeaveTypes().map(t=>t.name)).toEqual(['A','Z']);
  c.save=vi.fn(()=>P.resolve(c));expect(await c.regenerateIntegrationApiToken()).toBe(c);expect(c.integration_api_token).toBe('new-token');
  c.getBank_holidays=()=>P.resolve([{id:1}]);expect(await c.reload_with_bank_holidays()).toBe(c);expect(c.bank_holidays).toEqual([{id:1}]);
  for(const value of [null,'bad',{url:'ldap://local',allow_unauthorized_cert:false},{url:'ldap://local',allow_unauthorized_cert:true}]){
    c.ldap_auth_config=value;
    if(typeof value==='object'&&value){c.get_ldap_server();expect(ldapOptions.at(-1).tlsOptions).toEqual(value.allow_unauthorized_cert?{rejectUnauthorized:false}:{});}
    else expect(c.ldap_auth_config).toBe('{}');
  }
  c.setDataValue('ldap_auth_config','not-json');vi.spyOn(console,'error').mockImplementation(()=>{});expect(c.ldap_auth_config).toEqual({});
  const fallback={id:'default'},saved={id:'saved'};sequelize.models.Schedule={findOne:()=>P.resolve(null),promise_to_build_default_for:vi.fn(()=>P.resolve(fallback))};
  expect(await c.promise_schedule()).toBe(fallback);expect(sequelize.models.Schedule.promise_to_build_default_for).toHaveBeenCalledWith({company_id:5});
  sequelize.models.Schedule.findOne=()=>P.resolve(saved);expect(await c.promise_schedule()).toBe(saved);
  const findOne=vi.fn(()=>P.resolve(c));model.scope=()=>({findOne});expect(await model.getCompanyByApiToken({token:'api'})).toBe(c);
  expect(findOne).toHaveBeenCalledWith({where:{integration_api_token:'api',integration_api_enabled:true}});
  model.create=vi.fn(v=>P.resolve({...v,id:8}));sequelize.models.Department={create:()=>P.resolve()};sequelize.models.BankHoliday={generate_bank_holidays:()=>P.resolve()};sequelize.models.LeaveType={generate_leave_types:()=>P.resolve()};
  expect(await model.create_default_company({})).toMatchObject({name:'New company',country:'UK',timezone:'Europe/London'});
  expect(await model.create_default_company({name:'Team',country_code:'US',timezone:'UTC'})).toMatchObject({name:'Team',country:'US',timezone:'UTC'});
});
it('UNIT-FEED regenerates only the requesting user/type feed and recognizes legacy teamview aliases',async()=>{
  const {model,build}=unitModel('user_feed',{'node-uuid':{v4:()=> 'rotated'}});model.associate({User:{}});expect(model.associations).toHaveLength(1);
  for(const type of ['calendar','wallchart','teamview','company']){const f=build({type});expect(f.is_calendar()).toBe(type==='calendar');expect(f.is_team_view()).toBe(['wallchart','teamview'].includes(type));}
  const feed=build({type:'calendar',feed_token:'old'});feed.save=vi.fn(()=>P.resolve(feed));model.find=vi.fn(()=>P.resolve(feed));
  expect(await model.promise_new_feed({user:{id:7},type:'calendar'})).toBe(feed);expect(feed.feed_token).toBe('rotated');expect(feed.save).toHaveBeenCalledOnce();
  model.find=()=>P.resolve(null);model.create=vi.fn(v=>P.resolve(v));expect(await model.promise_new_feed({user:{id:7},type:'calendar'})).toEqual({name:'Calendar Feed',feed_token:'rotated',type:'calendar',userId:7});
});
it('UNIT-EMAIL-AUDIT renders HTML as readable text and preserves existing plaintext',()=>{
  const {model,build}=unitModel('email_audit');model.associate({User:{},Company:{}});expect(model.associations).toHaveLength(2);
  expect(build({body:'plain message'}).body_as_text()).toBe('plain message');expect(build({body:'<!DOCTYPE html><p>Hello team</p>'}).body_as_text()).toContain('Hello team');
});
