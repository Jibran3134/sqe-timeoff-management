import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs'),P=require('bluebird'),moment=require('moment');
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('UNIT-STARTUP production/development middleware initializes local state and safely renders errors',()=>{
  function noop(req,res,next){next();}
  const passport={initialize:()=>noop,session:()=>noop},stub=function routeStub(){};
  const replacements={'lib/model/db/index.js':{sequelize:{}},'lib/passport/index.js':()=>passport,'lib/middleware/withSession.js':()=>noop};
  for(const route of ['feed','dashboard','calendar','settings','departments','bankHolidays','users/summary','users/index','requests','audit','reports','api/index'])replacements['lib/route/'+route+'.js']=stub;
  replacements['lib/route/login.js']=()=>stub;replacements['lib/route/integration_api.js']=()=>stub;
  for(const env of ['development','production']){
    vi.stubEnv('TRUST_PROXY_CIDRS',env==='production'?'loopback':'');
    vi.stubEnv('NODE_ENV',env);const app=load('app.js',replacements),handlers=app._router.stack.filter(l=>l.handle.name==='').map(l=>l.handle);
    expect(app.enabled('x-powered-by')).toBe(false);
    expect(app.get('trust proxy')).toBe(env==='production'?'loopback':false);
    const response={set:vi.fn()},advance=vi.fn();
    app._router.stack.find(l=>l.handle.name==='securityHeaders').handle({},response,advance);
    expect(response.set).toHaveBeenCalledWith(expect.objectContaining({'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}));
    const tlsResponse={locals:{},set:vi.fn()};
    app._router.stack.find(l=>l.handle.name==='securityHeaders').handle({secure:true},tlsResponse,vi.fn());
    if(env==='production')expect(tlsResponse.set).toHaveBeenCalledWith('Strict-Transport-Security','max-age=31536000');
    app._router.stack.find(l=>l.handle.name==='privateResponsePolicy').handle({},response,advance);
    expect(response.set).toHaveBeenCalledWith('Cache-Control','no-store');expect(advance).toHaveBeenCalledTimes(2);
    const ordinary=handlers.filter(fn=>fn.length===3),errors=handlers.filter(fn=>fn.length===4);
    for(const user of [undefined,{company:{get_today:()=>moment.utc('2026-06-01'),is_team_view_hidden:false},admin:false},{company:{get_today:()=>moment.utc('2026-06-01'),is_team_view_hidden:true},admin:false},{company:{get_today:()=>moment.utc('2026-06-01'),is_team_view_hidden:true},admin:true}]){
      const req={user,session:{id:'fixture'},originalUrl:'/calendar/'},res={locals:{},render:vi.fn()},next=vi.fn();ordinary[0](req,res,next);expect(res.locals.logged_user).toBe(user);expect(res.locals.requested_path).toBe('/calendar/');expect(res.locals.keep_team_view_hidden).toBe(!!(user?.company.is_team_view_hidden&&!user.admin));expect(moment.isMoment(res.locals.booking_start)).toBe(true);
      ordinary[1](req,res,next);expect(res.locals.custom_java_script).toContain('/js/global.js');ordinary.at(-1)(req,res,next);expect(res.render).toHaveBeenCalledWith('not_found');
    }
    expect(errors).toHaveLength(env==='development'?2:1);
    for(const handler of errors)for(const status of [undefined,403]){const error=Object.assign(new Error('controlled'),status?{status}:{}),res={headersSent:false,status:vi.fn(),render:vi.fn()},next=vi.fn();handler(error,{},res,next);expect(res.status).toHaveBeenCalledWith(status||500);expect(res.render.mock.calls[0][0]).toBe('error');}
    for(const handler of errors){const error=new Error('late'),res={headersSent:true,render:vi.fn()},next=vi.fn();handler(error,{},res,next);expect(next).toHaveBeenCalledWith(error);expect(res.render).not.toHaveBeenCalled();}
  }
});
it('UNIT-BOOTSTRAP model with no optional hooks is valid on its own',()=>{
  function Sequelize(){this.import=()=>({name:'Bare'});}
  const db=load('lib/model/db/index.js',{fs:{readdirSync:()=>['bare.js']},sequelize:Sequelize,'config/db.json':{test:{database:'fake'}}});expect(db.Bare).toEqual({name:'Bare'});
});
it('UNIT-BOOTSTRAP registers only visible model files and honors optional association/scope hooks',()=>{
  const hooks={associate:vi.fn(),loadScope:vi.fn(),scopeAssociate:vi.fn()},bare={name:'Bare'},rich={name:'Rich',...hooks};
  function Sequelize(){this.import=file=>file.endsWith('bare.js')?bare:rich;}
  const old=process.env.NODE_ENV;delete process.env.NODE_ENV;
  try{const db=load('lib/model/db/index.js',{'fs':{readdirSync:()=>['.hidden','index.js','bare.js','rich.js']},sequelize:Sequelize,'config/db.json':{development:{database:'fake'}}});expect(Object.keys(db).sort()).toEqual(['Bare','Rich','Sequelize','sequelize']);expect(hooks.associate).toHaveBeenCalledWith(db);expect(hooks.loadScope).toHaveBeenCalledWith(db);expect(hooks.scopeAssociate).toHaveBeenCalledWith(db);}finally{if(old!==undefined)process.env.NODE_ENV=old;}
});
it.each([false,true])('UNIT-CLI carry-over failure=%s executes its service and logs the actual outcome',async(failure)=>{
  const log=vi.spyOn(console,'log').mockImplementation(()=>{}),users=[{id:1}],calculate=vi.fn(()=>failure?P.reject(new Error('offline')):P.resolve());
  load('bin/calculate_carry_over_allowance_for_all_users.js',{'lib/model/db/index.js':{User:{findAll:()=>P.resolve(users)}},'lib/model/calculateCarryOverAllowance.js':{calculateCarryOverAllowance:calculate}});await P.delay(0);expect(calculate).toHaveBeenCalledWith({users});expect(log.mock.calls[0][0]).toContain(failure?'Failed to recalculate':'Done!');
});
it('UNIT-CLI legacy employee-stat collector runs its ordered steps against an in-memory browser and emits the collected values',async()=>{
  const steps=[],cleanup=[],quit=vi.fn(()=>P.resolve()),report=vi.spyOn(console,'dir').mockImplementation(()=>{});
  const driver={quit,findElements:()=>P.resolve([['1','12.5'],['2','7']].map(([id,days])=>({getAttribute:()=>P.resolve(id),findElement:()=>P.resolve({getText:()=>P.resolve(days)})})))};
  vi.stubGlobal('describe',(name,fn)=>fn.call({timeout:vi.fn()}));vi.stubGlobal('it',(name,fn)=>steps.push(fn));vi.stubGlobal('after',fn=>cleanup.push(fn));
  const register=vi.fn(()=>P.resolve({driver})),login=vi.fn(()=>P.resolve()),logout=vi.fn(()=>P.resolve()),open=vi.fn(()=>P.resolve());
  load('bin/fetch_user_stat.js',{'selenium-webdriver/testing':{},'selenium-webdriver':{By:{css:v=>v},until:{}},'t/lib/register_new_user.js':register,'t/lib/login_with_user.js':login,'t/lib/logout_user.js':logout,'t/lib/open_page.js':open,'t/lib/config.js':{get_application_host:()=> 'http://unit/',get_execution_timeout:()=>1000}});
  for(const step of steps)await new Promise(done=>step(done));for(const step of cleanup)await new Promise(done=>step(done));expect(steps).toHaveLength(10);expect(login).toHaveBeenCalledTimes(2);expect(open).toHaveBeenCalledTimes(2);expect(report).toHaveBeenCalledWith({'1':'12.5','2':'7'});expect(quit).toHaveBeenCalledOnce();
});
it('UNIT-CLI legacy search defaults and explicit arguments generate page URLs without real web requests or process exit',async()=>{
  const exit=vi.spyOn(process,'exit').mockImplementation(()=>{});vi.spyOn(console,'log').mockImplementation(()=>{});
  for(const argv of [{},{query:'fixture search',domain:'unit.test'}]){
    let i=0;const driver={sleep:vi.fn(),get:vi.fn(),getPageSource:()=>P.resolve(i++===0?'https://'+(argv.domain||'timeoffmanager.com'):'no matching result'),quit:vi.fn(()=>P.resolve())};
    function Builder(){this.withCapabilities=()=>this;this.build=()=>driver;}
    load('bin/check_where_i_am_on_google.js',{optimist:{argv},'selenium-webdriver':{Builder,Capabilities:{chrome:()=>({})}}});await P.delay(0);
    expect(driver.get).toHaveBeenCalledTimes(51);expect(driver.get.mock.calls[0][0]).toBe('https://www.google.com/search?q='+(argv.query||'time off manager')+'&start=0');expect(driver.quit).toHaveBeenCalledTimes(2);
  }
  expect(exit).toHaveBeenCalledTimes(2);
});
