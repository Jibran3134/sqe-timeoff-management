import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),load=require('../helpers/load-unit.cjs');
beforeEach(()=>{vi.spyOn(console,'error').mockImplementation(()=>{});vi.spyOn(console,'log').mockImplementation(()=>{});});afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const strategies=[],passport={use:s=>strategies.push(s),serializeUser:fn=>{passport.serialize=fn;},deserializeUser:fn=>{passport.deserialize=fn;}};
  function Strategy(verify){this.verify=verify;}
  const user={id:7,password:'fixture-hash',email:'a@team.test',maybe_activate:vi.fn(()=>P.resolve(user)),reload_with_session_details:vi.fn(()=>P.resolve(user)),is_my_password:p=>p==='correct',getCompany:()=>P.resolve({ldap_auth_enabled:false})};
  const User={find_by_email:vi.fn(()=>P.resolve(user)),find:vi.fn(()=>P.resolve(user))},token=vi.fn(()=>P.resolve(user));
  expect(load('lib/passport/index.js',{'lib/model/db/index.js':{User},passport,'passport-local':{Strategy},'passport-http-bearer':{Strategy},'lib/passport/getCompanyAdminByToken.js':token})()).toBe(passport);
  const call=fn=>new Promise((resolve,reject)=>{try{fn((...args)=>resolve(args));}catch(e){reject(e);}});
  return {passport,strategies,user,User,token,call};
}
it('UNIT-AUTH local login normalizes email and activates/loads only a valid password; unknown users and DB failures fail closed',async()=>{
  const f=fixture(),local=f.strategies[0].verify;expect(await f.call(done=>local('A@TEAM.TEST','correct',done))).toEqual([null,f.user]);expect(f.User.find_by_email).toHaveBeenCalledWith('a@team.test');expect(f.user.maybe_activate).toHaveBeenCalledOnce();
  expect(await f.call(done=>local('A@TEAM.TEST','wrong',done))).toEqual([null,false]);f.User.find_by_email.mockImplementation(()=>P.resolve(null));expect(await f.call(done=>local('a@team.test','correct',done))).toEqual([null,false]);f.User.find_by_email.mockImplementation(()=>P.reject(new Error('offline')));expect(await f.call(done=>local('a@team.test','correct',done))).toEqual([null,false]);
});
it.each(['valid','denied','unavailable'])('UNIT-AUTH LDAP %s delegates to the configured server without a network connection',async(mode)=>{
  const f=fixture(),close=vi.fn(),server={close,authenticate:(email,password,done)=>done(mode==='denied'?new Error('denied'):null,{})};
  f.user.getCompany=()=>P.resolve({ldap_auth_enabled:true,get_ldap_server:()=>{if(mode==='unavailable')throw new Error('offline');return server;}});
  const result=await f.call(done=>f.strategies[0].verify(f.user.email,'password',done));expect(result).toEqual([null,mode==='valid'?f.user:false]);if(mode!=='unavailable')expect(close).toHaveBeenCalled();
});
it('UNIT-AUTH bearer tokens and deserialization propagate only loaded users and safely deny errors',async()=>{
  const f=fixture();expect(await f.call(done=>f.strategies[1].verify('token',done))).toEqual([null,f.user]);f.token.mockImplementation(()=>P.reject(new Error('unknown token')));expect(await f.call(done=>f.strategies[1].verify('invalid',done))).toEqual([null,false]);
  const [error,stored]=await f.call(done=>f.passport.serialize(f.user,done));expect(error).toBeNull();expect(stored).toEqual({id:7,version:expect.stringMatching(/^[a-f0-9]{64}$/)});expect(await f.call(done=>f.passport.deserialize(stored,done))).toEqual([null,f.user]);expect(f.User.find).toHaveBeenCalledWith({where:{id:7}});f.User.find.mockImplementation(()=>P.reject(new Error('offline')));expect(await f.call(done=>f.passport.deserialize(stored,done))).toEqual([null,false,{message:'Failed to fetch session user'}]);
});
it('UNIT-AUTH company lookup and session preparation failures complete their callback instead of hanging login',async()=>{
  const f=fixture();f.user.getCompany=()=>P.reject(new Error('company unavailable'));expect(await f.call(done=>f.strategies[0].verify(f.user.email,'correct',done))).toEqual([null,false]);
  f.user.getCompany=()=>P.resolve({ldap_auth_enabled:false});f.user.maybe_activate.mockImplementation(()=>P.reject(new Error('activation unavailable')));
  const [error]=await f.call(done=>f.strategies[0].verify(f.user.email,'correct',done));expect(error.message).toBe('activation unavailable');
});

it('SEC-SESSION rejects legacy/malformed sessions, deleted users and password changes',async()=>{const f=fixture();for(const stored of [null,7,{id:0,version:'a'.repeat(64)},{id:7,version:'bad'}])expect(await f.call(done=>f.passport.deserialize(stored,done))).toEqual([null,false]);const [,stored]=await f.call(done=>f.passport.serialize(f.user,done));f.user.password='new-hash';expect(await f.call(done=>f.passport.deserialize(stored,done))).toEqual([null,false]);f.User.find.mockImplementation(()=>P.resolve(null));expect(await f.call(done=>f.passport.deserialize(stored,done))).toEqual([null,false]);});
