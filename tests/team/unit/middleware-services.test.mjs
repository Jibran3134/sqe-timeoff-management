import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs'),P=require('bluebird'),moment=require('moment');
afterEach(()=>vi.restoreAllMocks());
it('UNIT-FLASH moves prior messages once, appends arrays/scalars and preserves errors on explicit keep',()=>{
  const middleware=require('../../../lib/middleware/flash_messages');
  const old={errors:['old error'],messages:['old success']},req={session:{flash:old}},res={locals:{}},next=vi.fn();
  middleware(req,res,next);expect(next).toHaveBeenCalledOnce();expect(res.locals.flash).toBe(old);expect(req.session.flash).toBeUndefined();
  expect(req.session.flash_has_errors()).toBeUndefined();req.session.flash_message('new');expect(req.session.flash_has_errors()).toBe(false);
  req.session.flash_error('error');req.session.flash_error(['second','third']);expect(req.session.flash_has_errors()).toBe(true);
  req.session.keep_old();expect(req.session.flash).toEqual({errors:['error','second','third','old error'],messages:['new','old success']});
  req.session.flash.errors=[];expect(req.session.flash_has_errors()).toBe(false);
  req.session.flash.errors='invalid';req.session.flash_error('repaired');expect(req.session.flash.errors).toEqual(['repaired']);
  for(const flash of [undefined,{}, {errors:['e']},{messages:['m']}]){
    const r={session:{flash}},s={locals:{}};middleware(r,s,()=>{});r.session.keep_old();
    expect(r.session.flash?.errors).toEqual(flash?.errors);expect(r.session.flash?.messages).toEqual(flash?.messages);
  }
});
it('UNIT-PAGER empty, first, middle and final page expose correct navigation and stable filter',()=>{
  const pager=require('../../../lib/route/utils/pager')(),filter={department:'2'};
  for(const [total,page,prev,next,pages] of [[0,1,0,0,[]],[21,1,0,2,[1,2,3]],[21,2,1,3,[1,2,3]],[21,3,2,0,[1,2,3]]]){
    expect(pager.get_pager_object({total_items_count:total,current_page:page,filter})).toEqual({filter,page,page_qnty:pages.length,page_prev:prev,page_next:next,count:total,pages});
  }
});
it('UNIT-SORT locale fallback keeps deterministic order when no locale is configured',()=>{
  const {sorter}=load('lib/util/index.js',{'lib/config.js':{get:()=>undefined}});expect(sorter('A','Z')).toBeLessThan(0);expect(sorter('same','same')).toBe(0);
});
it('UNIT-AUDIT captures changed attributes only and scopes reads to the owning company',async()=>{
  const Audit={create:vi.fn(v=>P.resolve(v)),findAll:vi.fn(()=>P.resolve([{id:5}]))};
  const audit=load('lib/model/audit.js',{'lib/model/db/index.js':{Audit}});
  const result=await audit.getAuditCaptureForUser({byUser:{id:1,companyId:7},forUser:{id:2,name:'Old',allowance:3},newAttributes:{name:'New',allowance:'3'}})();
  expect(result).toEqual([{companyId:7,byUserId:1,entityType:'USER',entityId:2,attribute:'name',oldValue:'Old',newValue:'New'}]);
  expect(await audit.getAudit({companyId:7})).toEqual([{id:5}]);expect(Audit.findAll).toHaveBeenCalledWith({where:{companyId:7},raw:true});
});
it('UNIT-COMMENTS creates a leave-owned comment and queries the same entity type and ID',async()=>{
  const Comment={getEntityTypeLeave:()=> 'LEAVE',create:vi.fn(v=>P.resolve(v)),findAll:vi.fn(()=>P.resolve([]))};
  const service=load('lib/model/comment.js',{'lib/model/db/index.js':{Comment}}),leave={id:3,userId:5};
  expect(await service.commentLeave({leave,comment:'Reason',companyId:8})).toEqual({entityType:'LEAVE',entityId:3,comment:'Reason',companyId:8,byUserId:5});
  expect(await service.getCommentsForLeave({leave})).toEqual([]);expect(Comment.findAll).toHaveBeenCalledWith({raw:true,where:{entityType:'LEAVE',entityId:3}});
});
it.each([[0,12,0],[5,12,5],[5,2.5,2.5]])('UNIT-CARRYOVER cap=%s unused=%s persists %s for next year',async(cap,unused,expected)=>{
  const update=vi.fn(()=>P.resolve()),reload=vi.fn(()=>P.resolve(user));
  const user={id:4,getCompany:()=>P.resolve({carry_over:cap}),reload_with_leave_details:reload,
    promise_allowance:vi.fn(()=>P.resolve({number_of_days_available_in_allowance:unused})),promise_to_update_carried_over_allowance:update};
  await require('../../../lib/model/calculateCarryOverAllowance').calculateCarryOverAllowance({users:[user]});
  expect(update).toHaveBeenCalledWith({carried_over_allowance:expected,year:moment.utc().year()});
  expect(user.promise_allowance.mock.calls[0][0]).toMatchObject({forceNow:true});
  expect(reload.mock.calls[0][0].year.year()).toBe(moment.utc().year()-1);
});
it('UNIT-TOKEN missing, unknown and admin-less tokens fail closed; valid company yields only its admin',async()=>{
  const get=require('../../../lib/passport/getCompanyAdminByToken');
  expect(()=>get({model:{}})).toThrow('FALSY');
  const model={Company:{getCompanyByApiToken:vi.fn(()=>P.resolve(null))}};
  await expect(get({token:'unknown',model})).rejects.toThrow('Cannot find company');
  model.Company.getCompanyByApiToken.mockImplementation(()=>P.resolve({id:1,get:()=>[{is_admin:()=>false}]}));
  await expect(get({token:'no-admin',model})).rejects.toThrow('Failed to find admin');
  const admin={id:3,is_admin:()=>true};model.Company.getCompanyByApiToken.mockImplementation(()=>P.resolve({id:1,get:()=>[{is_admin:()=>false},admin]}));
  expect(await get({token:'valid',model})).toBe(admin);expect(model.Company.getCompanyByApiToken).toHaveBeenLastCalledWith({token:'valid'});
});
it('UNIT-ERROR distinguishes system and user error messages and handles absent or plain errors',()=>{
  const errors=require('../../../lib/error');
  for(const [input,system,user] of [['plain','plain','plain'],[{system_error:'Internal',user_error:'Visible'},'Internal','Visible']]){
    try{errors.throwUserError(input);expect.unreachable();}catch(e){expect(e.message).toBe(system);expect(e.tom_error).toBe(true);expect(errors.extractUserErrorMessage(e)).toBe(user);expect(errors.extractSystemErrorMessage(e)).toBe(e);}
  }
  expect(errors.extractSystemErrorMessage(null)).toBeNull();expect(errors.extractUserErrorMessage(null)).toBeNull();expect(errors.extractUserErrorMessage('raw')).toBe('raw');expect(errors.extractUserErrorMessage(new Error('private'))).toBe('N/A');
  vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});
  expect(()=>errors.throwUserError({wrong:1})).toThrow();
});
