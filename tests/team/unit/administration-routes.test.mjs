import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'error').mockImplementation(()=>{});vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const link={destroy:vi.fn(()=>P.resolve()),bulkCreate:vi.fn(v=>P.resolve(v))};
  const dep={id:2,name:'Sales',bossId:1,users:[],get:key=>dep[key],destroy:vi.fn(()=>P.resolve()),updateAttributes:vi.fn(()=>P.resolve()),Model:{sequelize:{models:{DepartmentSupervisor:link}}},promise_me_with_supervisors:()=>P.resolve({supervisors:[{id:2}]})};
  const company={id:8,name:'Team',users:[{id:1},{id:2}],getDepartments:vi.fn(()=>P.resolve([dep]))};
  const user={id:1,companyId:8,company:{get_today:()=>moment.utc('2026-06-01'),normalise_date:s=>s,get_default_date_format:()=> 'YYYY-MM-DD'},getCompany:vi.fn(()=>P.resolve(company))};
  const model={Department:{create:vi.fn(v=>P.resolve(v))}};return {link,dep,company,user,model};
}
const departmentRouter=()=>routes.load('lib/route/departments.js');
it('UNIT-DEPARTMENTS list and edit expose sorted departments and all 101 half-day allowance choices',async()=>{
  const f=fixture();for(const path of ['/departments/','/departments/edit/:department_id/']){
    const r=await routes.invoke(departmentRouter(),'get',path,{...f,params:{department_id:'2'}});expect(r.reply.kind).toBe('render');expect(r.reply.args[1].allowance_options).toHaveLength(101);expect(r.reply.args[1].company).toBe(f.company);
  }
});
it('UNIT-DEPARTMENTS multiple department records are sorted alphabetically in the overview',async()=>{
  const f=fixture();f.company.getDepartments=()=>P.resolve([{name:'Z'},{name:'A'}]);const r=await routes.invoke(departmentRouter(),'get','/departments/',f);expect(r.reply.args[1].departments.map(d=>d.name)).toEqual(['A','Z']);
});
it.each([{}, {allowance__new:'bad'},{allowance__new:'-1'},{allowance__new:'51'},{boss_id__new:'bad'},{boss_id__new:'999'}])('UNIT-DEPARTMENTS create boundary %j prevents invalid writes',async(overrides)=>{
  const f=fixture(),body={name__new:'New',allowance__new:'20',boss_id__new:'1',...overrides},r=await routes.invoke(departmentRouter(),'post','/departments/',{...f,body});
  if(Object.keys(overrides).length){expect(r.errors.length).toBeGreaterThan(0);expect(f.model.Department.create).not.toHaveBeenCalled();}
  else{expect(f.model.Department.create).toHaveBeenCalledWith(expect.objectContaining({name:'New',allowance:'20',bossId:'1',companyId:8}));expect(r.messages).toContain('Changes to departments were saved');}
});
it('UNIT-DEPARTMENTS create storage failure is surfaced instead of claiming success',async()=>{
  const f=fixture();f.model.Department.create.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(departmentRouter(),'post','/departments/',{...f,body:{name__new:'New',allowance__new:'20',boss_id__new:'1'}});expect(r.errors.join(' ')).toContain('Failed to add');expect(r.messages).toEqual([]);
});
it.each(['bad','missing','in-use','valid'])('UNIT-DEPARTMENTS delete %s validates identity and emptiness',async(scenario)=>{
  const f=fixture();if(scenario==='missing')f.company.getDepartments=()=>P.resolve([]);if(scenario==='in-use')f.dep.users=[{id:4}];
  const r=await routes.invoke(departmentRouter(),'post','/departments/delete/:department_id/',{...f,params:{department_id:scenario==='bad'?'bad':'2'}});
  if(scenario==='valid'){expect(f.dep.destroy).toHaveBeenCalledOnce();expect(r.messages).toContain('Department was successfully removed');}else{expect(f.dep.destroy).not.toHaveBeenCalled();expect(r.errors.length).toBeGreaterThan(0);}
});
it.each(['bad','missing-company','missing-department'])('UNIT-DEPARTMENTS edit lookup %s rejects unrelated references',async(scenario)=>{
  const f=fixture();if(scenario==='missing-company')f.user.getCompany=()=>P.resolve(null);if(scenario==='missing-department')f.company.getDepartments=()=>P.resolve([]);
  const r=await routes.invoke(departmentRouter(),'get','/departments/edit/:department_id/',{...f,params:{department_id:scenario==='bad'?'x':'2'}});expect(r.reply.kind).toBe('redirect_with_session');expect(r.errors.join(' ')).toContain('Failed to fetch');
});
it.each(['update','invalid','remove','foreign-remove','add','empty-add'])('UNIT-DEPARTMENTS %s scopes supervisor links and updates to the selected company',async(scenario)=>{
  const f=fixture(),body={name:'Renamed',allowance:'0',boss_id:'1',include_public_holidays:'true',is_accrued_allowance:'true'};
  if(scenario==='invalid')body.allowance='invalid';if(scenario==='remove')body.remove_supervisor_id='2';if(scenario==='foreign-remove')body.remove_supervisor_id='999';
  if(scenario.includes('add')){body.do_add_supervisors='1';if(scenario==='add')body.supervisor_id=['2','999'];}
  const r=await routes.invoke(departmentRouter(),'post','/departments/edit/:department_id/',{...f,body,params:{department_id:'2'}});
  if(scenario==='update'){expect(f.dep.updateAttributes).toHaveBeenCalledWith({name:'Renamed',allowance:'0',bossId:'1',include_public_holidays:true,is_accrued_allowance:true});}
  if(scenario==='invalid'){expect(f.dep.updateAttributes).not.toHaveBeenCalled();expect(r.errors.length).toBeGreaterThan(0);}
  if(scenario==='remove')expect(f.link.destroy).toHaveBeenCalledWith({where:{department_id:2,user_id:'2'}});
  if(scenario==='foreign-remove')expect(f.link.destroy).not.toHaveBeenCalled();
  if(scenario.includes('add'))expect(f.link.bulkCreate).toHaveBeenCalledWith(scenario==='add'?[{user_id:2,department_id:2}]:[]);
});
it('UNIT-DEPARTMENTS available supervisors excludes the primary boss and marks existing secondary supervisors',async()=>{
  const f=fixture();let r=await routes.invoke(departmentRouter(),'get','/departments/available-supervisors/:department_id/',{...f,params:{department_id:'2'}});expect(r.reply.args[1].users).toEqual([{id:2,_marked:true}]);
  r=await routes.invoke(departmentRouter(),'get','/departments/available-supervisors/:department_id/',{...f,params:{department_id:'bad'}});expect(r.reply.args).toEqual(['REQUEST FAILED']);
});
it.each([0,1,3,'error'])('UNIT-NOTIFICATIONS pending count %s produces accurate singular/plural or a bounded error',async(count)=>{
  const user={id:1,promise_leaves_to_be_processed:()=>count==='error'?P.reject(new Error('offline')):P.resolve(Array(count).fill({}))};
  const r=await routes.invoke(routes.load('lib/route/api/index.js'),'get','/notifications/',{user});
  if(count==='error')expect(r.reply.args[0]).toEqual({error:'Failed to fetch notifications.'});else{expect(r.reply.args[0].data).toHaveLength(count?1:0);if(count)expect(r.reply.args[0].data[0].label).toBe(count===1?'A leave request to process':'3 leave requests to process');}
});
it('UNIT-DASHBOARD preserves flash and directs anonymous and authenticated requests to the correct page',async()=>{
  const router=routes.load('lib/route/dashboard.js');expect((await routes.invoke(router,'get','/')).reply.args).toEqual(['./login/']);expect((await routes.invoke(router,'get','/',{user:{id:1}})).reply.args).toEqual(['./calendar/']);expect((await routes.invoke(router,'get','/foo/',{user:{id:1}})).reply.args[0]).toBe('dashboard');
});
