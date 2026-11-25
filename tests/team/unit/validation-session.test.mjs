import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs');
const validate=load('lib/route/validator/leave_request.js',{'lib/model/db/index.js':{Leave:{leave_day_part_all:()=>1,leave_day_part_morning:()=>2,leave_day_part_afternoon:()=>3}}});
function request(overrides={},normalize=s=>s){const errors=[];return {body:{leave_type:'1',from_date:'2026-06-01',to_date:'2026-06-01',from_date_part:'1',to_date_part:'1',reason:'Reason',...overrides},user:{company:{normalise_date:normalize}},session:{flash_error:s=>errors.push(s),flash_has_errors:()=>!!errors.length},errors};}
it('UNIT-VALIDATE normalizes dates and trims input while preserving an explicit zero employee index',()=>{
  expect(validate({req:request()}).as_data_object()).toMatchObject({leave_type:'1',reason:'Reason'});
  expect(validate({req:request({user:' 0 ',reason:' note '})}).as_data_object()).toMatchObject({user:'0',reason:'note'});
});
it.each([{user:'-1'},{leave_type:'bad'},{from_date:''},{to_date:''},{from_date_part:'0'},{to_date_part:'4'},{to_date:'2027-01-01'}])('UNIT-VALIDATE rejects invalid field %j without constructing a valid request',overrides=>{
  const req=request(overrides);expect(()=>validate({req})).toThrow('validation');expect(req.errors.length).toBeGreaterThan(0);
});
it('UNIT-VALIDATE invalid normalizer results and thrown conversion errors fail closed',()=>{
  for(const normalize of [()=> 'bad-date',()=>{throw new Error('bad conversion');}]){const req=request({},normalize);expect(()=>validate({req})).toThrow('validation');expect(req.errors).toContain('From date should be a date');expect(req.errors).toContain('To date should be a date');}
});
it('UNIT-SESSION configures SQL and Redis collaborators; validates Redis endpoints and propagates connection errors',()=>{
  function session(config){return config;}session.Store=function(){};
  const storeCalls=[],callbacks={},RedisStore=function(options){this.options=options;},SqlStore=function(options){this.options=options;};
  SqlStore.prototype.set=function(id,value,callback){callback(null,value);};
  const client={on:(event,callback)=>{callbacks[event]=callback;}},createClient=vi.fn(()=>client);
  const make=config=>load('lib/middleware/withSession.js',{'config/app.json':config,'express-session':session,
    'connect-session-sequelize':()=>SqlStore,'connect-redis':()=>RedisStore,redis:{createClient},
    'lib/middleware/serialize_store_writes.js':store=>{storeCalls.push(store);return store;}});
  expect(()=>make({})({})).toThrow('Database connection');
  expect(()=>make(null)({})).toThrow('Database connection');
  const pg=make({})({sequelizeDb:{getDialect:()=> 'postgres'}});expect(pg.resave).toBe(false);expect(pg.saveUninitialized).toBe(false);expect(storeCalls).toHaveLength(0);
  const sqlite=make({})({sequelizeDb:{getDialect:()=> 'sqlite'}});expect(sqlite.store.set).not.toBe(SqlStore.prototype.set);
  for(const config of [{useRedis:true},{useRedis:true,redisConnectionConfiguration:{host:'localhost'}},{useRedis:true,redisConnectionConfiguration:{port:6379}}])expect(()=>make({sessionStore:config})({})).toThrow('Missing configuration');
  const redis=make({sessionStore:{useRedis:true,redisConnectionConfiguration:{host:'local',port:6379}}})({});expect(redis.store.options.client).toBe(client);expect(createClient).toHaveBeenCalledWith({host:'local',port:6379});expect(()=>callbacks.error('offline')).toThrow('Failed to connect');callbacks.connect();
});
