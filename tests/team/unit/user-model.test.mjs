import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),unitModel=require('../helpers/unit-model.cjs'),P=require('bluebird'),moment=require('moment');
const setup=()=>unitModel('user');
it('UNIT-USER identity, activity dates, password checks and activation preserve explicit booleans',async()=>{
  const {model,build}=setup(),u=build({id:1,name:'Ada',lastname:'User',email:'ada@team.test',start_date:'2026-01-01',password:model.hashify_password('correct')});
  expect(u.full_name()).toBe('Ada User');expect(u.start_date).toBe('2026-01-01');expect(u.end_date).toBeNull();
  expect(u.is_my_password('correct')).toBe(true);expect(u.is_my_password('wrong')).toBe(false);
  expect(model.hashify_password('correct')).not.toBe(u.password);
  const currentHash=u.password;u.password='legacy-md5';expect(u.is_my_password('correct')).toBe(false);u.password=currentHash;
  u.save=vi.fn(()=>P.resolve(u));expect(await u.maybe_activate()).toBe(u);expect(u.activated).toBe(true);await u.maybe_activate();expect(u.save).toHaveBeenCalledTimes(2);
  expect(u.is_admin()).toBe(false);u.admin=true;expect(u.is_admin()).toBe(true);expect(u.is_auto_approve()).toBe(false);u.auto_approve=true;expect(u.is_auto_approve()).toBe(true);
  expect(u.is_active()).toBe(true);u.end_date='2000-01-01';expect(u.end_date).toBe('2000-01-01');expect(u.is_active()).toBe(false);u.end_date='2999-01-01';expect(u.is_active()).toBe(true);
});
it('UNIT-USER reset tokens are bound to email and current password and reject changed-password or missing accounts',async()=>{
  const {model,build}=setup(),u=build({email:'a@team.test',password:'stored-hash'}),token=u.get_reset_password_token();
  model.find_by_email=vi.fn(()=>P.resolve(u));expect(await model.get_user_by_reset_password_token(token)).toBe(u);
  u.password='changed';expect(await model.get_user_by_reset_password_token(token)).toBeUndefined();model.find_by_email=()=>P.resolve(null);expect(await model.get_user_by_reset_password_token(token)).toBeUndefined();
});
it('UNIT-USER account queries and dynamic scopes use current-day active filters',async()=>{
  const {model,sequelize}=setup(),Leave={status_rejected:()=>3,status_canceled:()=>5};
  const models={...sequelize.models,Department:{},Company:{},Leave,UserFeed:{},UserAllowanceAdjustment:{}};
  model.associate(models);model.loadScope(models);expect(model.associations).toHaveLength(5);
  expect(model.scopes.active()).toEqual({where:model.get_active_user_filter()});expect(model.scopes.withDepartments().include[0].as).toBe('department');
  expect(model.scopes.with_simple_leaves().include[0].where).toEqual({$and:[{status:{$ne:3}},{status:{$ne:5}}]});
  model.find=vi.fn(v=>P.resolve(v));expect(await model.find_by_id(5)).toEqual({where:{id:5}});
  const email=await model.find_by_email('a@team.test');expect(email.where.email).toBe('a@team.test');expect(email.where.$or[1].end_date.$gte).toBe(moment.utc().format('YYYY-MM-DD'));
});
it('UNIT-USER primary/secondary supervisors and managed users are company-scoped, unique and sorted',async()=>{
  const {model,build,sequelize}=setup(),u=build({id:3,lastname:'Z',name:'Self'}),first={id:1,lastname:'A'},other={id:2,lastname:'B'};
  u.admin=true;u.getCompany=()=>P.resolve({users:[u,other,first]});expect((await u.promise_users_I_can_manage()).map(x=>x.id)).toEqual([1,2,3]);
  u.admin=false;u.promise_supervised_departments=()=>P.resolve([{users:[first,other]},{users:[first]}]);expect((await u.promise_users_I_can_manage()).map(x=>x.id)).toEqual([1,2,3]);
  u.getDepartment=()=>P.resolve({boss:first,supervisors:[other]});expect(await u.promise_boss()).toBe(first);expect(await u.promise_supervisors()).toEqual([first,other]);
  const findAll=vi.fn(()=>P.resolve([{id:7}]));sequelize.models.DepartmentSupervisor={findAll:()=>P.resolve([{department_id:7}])};sequelize.models.Department={scope:()=>({findAll})};
  const fresh=build({id:3});expect(await fresh.promise_supervised_departments()).toEqual([{id:7}]);expect(findAll).toHaveBeenCalledWith({where:{$or:[{id:[7]},{bossId:3}]}});
  model.findAll=vi.fn(()=>P.resolve([first]));expect(await fresh.promise_supervised_users()).toEqual([first]);expect(model.findAll).toHaveBeenCalledWith({where:{DepartmentId:[7]}});
});
it('UNIT-USER remove refuses administrators and supervisors before deleting leaves and user',async()=>{
  const {build}=setup(),u=build({id:4,admin:true});expect(()=>u.remove()).toThrow('administrator');
  u.admin=false;u.promise_supervised_departments=()=>P.resolve([{id:1}]);await expect(u.remove()).rejects.toThrow('supervisor');
  const destroyLeave=vi.fn(()=>P.resolve()),destroyUser=vi.fn(()=>P.resolve('deleted'));u.promise_supervised_departments=()=>P.resolve([]);u.getMy_leaves=()=>P.resolve([{destroy:destroyLeave}]);u.destroy=destroyUser;
  expect(await u.remove()).toBe('deleted');expect(destroyLeave).toHaveBeenCalledOnce();expect(destroyUser).toHaveBeenCalledOnce();
});
it('UNIT-USER email audit rejects each malformed object and strips markup in stored messages',async()=>{
  const {build,sequelize}=setup(),u=build({id:3,companyId:8,email:'a@team.test'});
  for(const value of [undefined,{}, {subject:''},{subject:'x'},{subject:'x',body:''}])expect(()=>u.record_email_addressed_to_me(value)).toThrow('incorrect');
  sequelize.models.EmailAudit={create:vi.fn(v=>P.resolve(v))};expect(await u.record_email_addressed_to_me({subject:'<p>Subject</p>',body:'<p>Body</p>'})).toEqual({email:'a@team.test',subject:'Subject',body:'Body',user_id:3,company_id:8});
});
it('UNIT-USER schedule precedence uses cache, personal, company or default in that order',async()=>{
  const {build,sequelize}=setup(),company={id:1,is_user_specific:()=>false},personal={id:2,is_user_specific:()=>true},fallback={id:3};
  const findAll=vi.fn(),defaultFor=vi.fn(()=>P.resolve(fallback));sequelize.models.Schedule={findAll,promise_to_build_default_for:defaultFor};
  for(const [schedules,expected] of [[[],fallback],[[company],company],[[company,personal],personal]]){
    const u=build({id:4,companyId:8});findAll.mockImplementation(()=>P.resolve([...schedules]));expect(await u.promise_schedule_I_obey()).toBe(expected);expect(u.cached_schedule).toBe(expected);
    const count=findAll.mock.calls.length;expect(await u.promise_schedule_I_obey()).toBe(expected);expect(findAll.mock.calls).toHaveLength(count);
  }
});
it('UNIT-USER admin registration rejects duplicate email/link names and sets every initial department boss',async()=>{
  const {model,sequelize}=setup(),attributes=()=>({email:'new@team.test',password:'pass',name:'Ada',lastname:'User',company_name:'Team',country_code:'UK',timezone:'UTC'});
  model.find_by_email=()=>P.resolve({id:1});await expect(model.register_new_admin_user(attributes())).rejects.toThrow('already used');
  model.find_by_email=()=>P.resolve(null);await expect(model.register_new_admin_user({...attributes(),name:'http://spam'})).rejects.toThrow('links');
  const departments=[{id:5,save:vi.fn(()=>P.resolve())},{id:6,save:vi.fn(()=>P.resolve())}];sequelize.models.Company={create_default_company:vi.fn(()=>P.resolve({id:9,getDepartments:()=>P.resolve(departments)}))};
  model.create=vi.fn(v=>P.resolve({...v,id:7}));const user=await model.register_new_admin_user(attributes());expect(user).toMatchObject({id:7,companyId:9,DepartmentId:5,admin:true});
  expect(user.password).not.toBe('pass');expect(departments.every(d=>d.bossId===7)).toBe(true);expect(departments[0].save).toHaveBeenCalledOnce();
});
it('UNIT-USER session and leave reloaders cache the exact supplied collaborators and normalize absent managed users',async()=>{
  const {build,sequelize}=setup(),u=build({id:1}),leaves=[{id:9}],department={id:4},company={id:8};
  sequelize.models.Comment={getEntityTypeLeave:()=> 'LEAVE',findAll:()=>P.resolve([])};
  u.promise_my_active_leaves=()=>P.resolve(leaves);u.getDepartment=()=>P.resolve(department);u.promise_schedule_I_obey=()=>P.resolve({id:3});expect(await u.reload_with_leave_details({})).toBe(u);expect(u.my_leaves).toBe(leaves);expect(u.department).toBe(department);
  u.promise_users_I_can_manage=()=>P.resolve(undefined);u.get_company_with_all_leave_types=()=>P.resolve(company);expect(await u.reload_with_session_details()).toBe(u);expect(u.supervised_users).toEqual([]);expect(u.company).toBe(company);
  u.promise_users_I_can_manage=()=>P.resolve([u]);await u.reload_with_session_details();expect(u.supervised_users).toEqual([u]);
});
it('UNIT-USER allowance wrapper accepts omitted options and always binds the current user',async()=>{
  const {build}=setup(),u=build({id:1,start_date:'2025-01-01',my_leaves:[],department:{allowance:20}});u.promise_adjustment_and_carry_over_for_year=()=>P.resolve({adjustment:0,carried_over_allowance:0});u.calculate_number_of_days_taken_from_allowance=()=>0;
  expect((await u.promise_allowance()).number_of_days_available_in_allowance).toBe(20);expect((await u.promise_allowance({})).user).toBe(u);
});
