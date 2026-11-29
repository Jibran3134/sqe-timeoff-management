import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),moment=require('moment'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const existing={id:1,date:'2026-06-01',name:'Existing',updateAttributes:vi.fn(()=>P.resolve()),destroy:vi.fn(()=>P.resolve())};
  const company={id:8,country:'UK',bank_holidays:[existing],normalise_date:s=>s,get_today:()=>moment.utc('2026-06-01'),get_default_date_format:()=> 'YYYY-MM-DD'};
  const user={id:1,companyId:8,company,getCompany:()=>P.resolve(company)};const model={BankHoliday:{create:vi.fn(v=>P.resolve(v)),bulkCreate:vi.fn(v=>P.resolve(v))},EmailAudit:{findAndCountAll:vi.fn(()=>P.resolve({rows:[],count:0}))},User:{findAll:()=>P.resolve([])}};
  const countries={UK:{bank_holidays:[{date:'2026-06-01',name:'Existing'},{date:'2026-12-25',name:'New'},{date:'2025-01-01',name:'Old'}]}};countries.GB=countries.UK;
  const router=routes.load('lib/route/bankHolidays.js',{'lib/config.js':{get:()=>countries}});return {router,user,company,model,existing};
}
it('UNIT-HOLIDAYS list limits holidays to selected year and renders all twelve calendar months',async()=>{
  const f=fixture();f.company.bank_holidays.push({date:'2025-01-01'});const r=await routes.invoke(f.router,'get','/bankholidays/',{...f,query:{year:'2026'}});expect(r.reply.args[1].calendar).toHaveLength(12);expect(r.reply.args[1].bankHolidays).toEqual([f.existing]);
});
it.each(['none','valid','invalid','failure'])('UNIT-HOLIDAYS editing %s validates dates and never claims failed persistence as success',async(scenario)=>{
  const f=fixture(),body={year:'2026',...(scenario==='none'?{}:{name__new:'New',date__new:scenario==='invalid'?'bad':'2026-12-25',name__1:'Updated',date__1:'2026-06-01'})};
  if(scenario==='failure')f.model.BankHoliday.create.mockImplementation(()=>P.reject(new Error('offline')));const r=await routes.invoke(f.router,'post','/bankholidays/',{...f,body});
  if(['none','valid'].includes(scenario)){expect(r.messages.length).toBe(1);if(scenario==='valid')expect(f.model.BankHoliday.create).toHaveBeenCalledWith({name:'New',date:'2026-12-25',companyId:8});}
  else{expect(r.errors.length).toBeGreaterThan(0);expect(r.messages).toEqual([]);if(scenario==='invalid')expect(f.existing.updateAttributes).not.toHaveBeenCalled();}
});
it.each(['new','empty','fallback-country','failure'])('UNIT-HOLIDAYS import %s avoids duplicate dates and other years',async(scenario)=>{
  const f=fixture();if(scenario==='fallback-country')f.company.country=null;if(scenario==='empty')f.company.bank_holidays.push({date:'2026-12-25'});if(scenario==='failure')f.model.BankHoliday.bulkCreate.mockImplementation(()=>P.reject(new Error('offline')));
  const r=await routes.invoke(f.router,'post','/bankholidays/import/',{...f,body:{year:'2026'}});if(scenario==='failure')expect(r.errors).toContain('Failed to import bank holidays');else if(scenario==='empty')expect(r.messages).toContain('No more new bank holidays exist');else{expect(f.model.BankHoliday.bulkCreate).toHaveBeenCalledWith([{name:'New',date:'2026-12-25',companyId:8}]);expect(r.messages[0]).toContain('New');}
});
it.each(['bad','valid'])('UNIT-HOLIDAYS deletion %s requires an integer ID before writing',async(scenario)=>{
  const f=fixture(),r=await routes.invoke(f.router,'post','/bankholidays/delete/:bankHolidayId/',{...f,params:{bankHolidayId:scenario==='bad'?'bad':'1'}});expect(f.existing.destroy).toHaveBeenCalledTimes(scenario==='valid'?1:0);expect(r.responses).toHaveLength(1);
});
it('UNIT-HOLIDAYS unknown IDs redirect once without falsely reporting a successful deletion',async()=>{
  const f=fixture();const r=await routes.invoke(f.router,'post','/bankholidays/delete/:bankHolidayId/',{...f,params:{bankHolidayId:'99'}});expect(r.responses).toHaveLength(1);expect(r.messages).toEqual([]);expect(r.errors.length).toBe(1);expect(f.existing.destroy).not.toHaveBeenCalled();
});
it('UNIT-HOLIDAYS import domain and empty rejection reasons remain contained',async()=>{
  for(const error of [null,{tom_error:true,user_error_message:'Policy failed'}]){const f=fixture();f.model.BankHoliday.bulkCreate.mockImplementation(()=>P.reject(error));const r=await routes.invoke(f.router,'post','/bankholidays/import/',f);expect(r.errors).toContain('Failed to import bank holidays');if(error)expect(r.errors).toContain('Policy failed');}
});
it.each([{}, {start_date:'2026-01-01'}, {end_date:'2026-12-31'}, {start_date:'2026-01-01',end_date:'2026-12-31',user_id:'3',page:'2'}])('UNIT-AUDIT email filter %j stays company-scoped with exact pagination',async(query)=>{
  const f=fixture(),r=await routes.invoke(routes.load('lib/route/audit.js'),'get',/email/,{...f,query});expect(r.reply.args[0]).toBe('audit/emails');const args=f.model.EmailAudit.findAndCountAll.mock.calls[0][0];expect(args.where.company_id).toBe(8);expect(args.offset).toBe(query.page?10:0);if(query.start_date)expect(args.where.created_at.$gte).toBe(query.start_date);if(query.end_date)expect(args.where.created_at.$lte).toBe(query.end_date);if(query.user_id)expect(args.where.user_id).toBe(3);
});
