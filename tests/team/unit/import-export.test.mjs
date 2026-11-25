import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),load=require('../helpers/load-unit.cjs');
afterEach(()=>vi.restoreAllMocks());
function importer(){
  const model={Department:{findOne:vi.fn(()=>P.resolve({id:2}))},User:{hashify_password:s=>'hash:'+s,find_by_email:vi.fn(()=>P.resolve(null)),create:vi.fn(v=>P.resolve(v))},Company:{scope:()=>({findOne:()=>P.resolve({id:8,name:'Team',departments:[{name:'Sales',id:2}]})})}};
  return {model,service:load('lib/model/user_importer.js',{'lib/model/db/index.js':model,'node-uuid':{v4:()=> 'generated-password'}})};
}
const attributes={email:'ADA@team.test',name:'Ada',lastname:'User',company_id:8,department_id:2};
it('UNIT-IMPORT validates and normalizes user data and uses default password/date policy',async()=>{
  const {model,service}=importer();expect(await service.add_user(attributes)).toEqual({email:'ada@team.test',name:'Ada',lastname:'User',companyId:8,DepartmentId:2,password:'hash:generated-password',admin:false,auto_approve:false,end_date:null});
  expect(await service.add_user({...attributes,start_date:'2026-01-01',end_date:'2026-12-31',password:'explicit',admin:true,auto_approve:true})).toMatchObject({start_date:'2026-01-01',end_date:'2026-12-31',password:'hash:explicit',admin:true,auto_approve:true});
  expect(model.Department.findOne).toHaveBeenCalledWith({where:{id:2,companyId:8}});
});
it('UNIT-IMPORT invalid email, foreign department and duplicate account fail before user creation',async()=>{
  const {model,service}=importer();vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});
  expect(()=>service.add_user({...attributes,email:'invalid'})).toThrow('validation');expect(()=>service.validate_email_to_be_free({email:'bad'})).toThrow('validation');
  model.Department.findOne.mockImplementation(()=>P.resolve(null));await expect(service.add_user(attributes)).rejects.toThrow('Mismatch');
  model.Department.findOne.mockImplementation(()=>P.resolve({id:2}));model.User.find_by_email.mockImplementation(()=>P.resolve({id:1}));await expect(service.add_user(attributes)).rejects.toThrow('already in use');expect(model.User.create).not.toHaveBeenCalled();
});
it('UNIT-IMPORT bulk validates all department names then partitions successful and failed rows',async()=>{
  const {model,service}=importer();await expect(service.add_users_in_bulk({to_company_id:8,bulk_data:[['a@team.test','User','Ada','Unknown']]})).rejects.toThrow('unknown departments');
  model.User.find_by_email.mockImplementation(email=>P.resolve(email==='duplicate@team.test'?{id:1}:null));
  const result=await service.add_users_in_bulk({to_company_id:8,bulk_header:[],bulk_data:[['a@team.test','User','Ada','Sales'],['duplicate@team.test','User','Bob','Sales']]});
  expect(result.users).toHaveLength(1);expect(result.users[0].DepartmentId).toBe(2);expect(result.errors).toHaveLength(1);expect(result.errors[0].email).toBe('duplicate@team.test');expect(result.errors[0].error.message).toBe('Email is already in use');
});
it('UNIT-REMOVE requires a matching normalized company name and same-company admin before deleting sensitive records',async()=>{
  const model={User:{count:vi.fn(()=>P.resolve(1)),destroy:vi.fn(()=>P.resolve())},EmailAudit:{destroy:vi.fn(()=>P.resolve())},Leave:{destroy:vi.fn(()=>P.resolve())}};
  const Remove=load('lib/model/company/remover.js',{'lib/model/db/index.js':model});const company={id:8,name:'Team Company',getUsers:()=>P.resolve([{id:1},{id:2}]),destroy:vi.fn(()=>P.resolve('removed'))},byUser={id:5};
  expect(()=>Remove.promiseToRemove({})).toThrow('validation');expect(()=>Remove.promiseToRemove({company,byUser,confirmName:'wrong'})).toThrow('does not match');
  model.User.count.mockImplementation(()=>P.resolve(0));await expect(Remove.promiseToRemove({company,byUser,confirmName:'TeamCompany'})).rejects.toThrow('unrelated');expect(model.EmailAudit.destroy).not.toHaveBeenCalled();
  model.User.count.mockImplementation(()=>P.resolve(1));expect(await Remove.promiseToRemove({company,byUser,confirmName:' team company '})).toBe('removed');expect(model.User.count).toHaveBeenLastCalledWith({where:{id:5,companyId:8,admin:true}});expect(model.Leave.destroy.mock.calls).toEqual([[{where:{userId:1}}],[{where:{userId:2}}]]);expect(model.User.destroy).toHaveBeenCalledWith({where:{companyId:8}});
});
it('UNIT-EXPORT validates arguments and emits department/name-sorted CSV with all day-part variants',async()=>{
  const Summary=require('../../../lib/model/company/exporter/summary'),Exporter=require('../../../lib/model/company/exporter');
  expect(()=>new Summary({})).toThrow('validation');expect(()=>new Exporter({})).toThrow('validation');
  const company={id:7,get_default_date_format:()=> 'YYYY-MM-DD',departments:[{id:1,name:'Z'},{id:2,name:'A'}],leave_types:[{id:1,name:'Annual'}]};
  const leave=(start,end,from,to)=>({date_start:start,date_end:end,leaveTypeId:1,does_start_half_morning:()=>from===2,does_start_half_afternoon:()=>from===3,does_end_half_morning:()=>to===2,does_end_half_afternoon:()=>to===3});
  const users=[{DepartmentId:1,name:'Ada',lastname:'A',email:'a@team.test',my_leaves:[leave('2026-01-01','2026-01-01',2,2)]},
    {DepartmentId:2,name:'Bob',lastname:'B',email:'b@team.test',my_leaves:[leave('2026-01-01','2026-01-02',3,2),leave('2026-01-03','2026-01-04',1,3),leave('2026-01-05','2026-01-06',1,1)]},
    {DepartmentId:2,name:'Cal',lastname:'A',email:'c@team.test',my_leaves:[]}];
  const summary=new Summary({company,users});expect(summary.company).toBe(company);expect(summary.users).toEqual(users);
  const csv=summary.as_csv_data();expect(csv[1]).toEqual(['A','B','Bob','b@team.test','Annual','2026-01-01','Afternoon','2026-01-02','Morning']);expect(csv[2].slice(6)).toEqual(['All Day','2026-01-04','Afternoon']);expect(csv[3].slice(6)).toEqual(['All Day','2026-01-06','All Day']);expect(csv[4].slice(6)).toEqual(['Morning','2026-01-01','Morning']);expect(await summary.promise_as_csv_string()).toContain('Department,Last name,Name');
  const findOne=vi.fn(()=>P.resolve(company)),findAll=vi.fn(()=>P.resolve(users)),dbSchema={Company:{scope:()=>({findOne})},User:{scope:()=>({findAll})}},exporter=new Exporter({dbSchema});
  expect(exporter.dbModel).toBe(dbSchema);expect(()=>exporter.promiseCompanySummary({})).toThrow('validation');expect(await exporter.promiseCompanySummary({company})).toBeInstanceOf(Summary);expect(findAll).toHaveBeenCalledWith({where:{companyId:7}});expect(findOne).toHaveBeenCalledWith({where:{id:7}});
});
