import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird');
const csrf=require('../../../lib/middleware/csrf');
const reset=require('../../../lib/security/password-reset');
const unitModel=require('../helpers/unit-model.cjs');
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
function request(extra={}){
  return {path:'/calendar/bookleave/',method:'GET',session:{},body:{},user:{id:1},is:type=>type==='application/x-www-form-urlencoded',get:()=>undefined,...extra};
}
function check(req){const res={locals:{}},next=vi.fn();csrf(req,res,next);return {res,next};}
it('SEC-CSRF safe forms generate a session-bound token and accept only matching form values',()=>{
  const req=request(),{res,next}=check(req);expect(next).toHaveBeenCalledWith();expect(res.locals.csrf_token).toBe(req.session.csrfToken);
  req.method='POST';req.body._csrf=res.locals.csrf_token;expect(check(req).next).toHaveBeenCalledWith();
  req.body._csrf='wrong';expect(check(req).next.mock.calls[0][0]).toMatchObject({status:403,code:'EBADCSRFTOKEN'});
  req.body={};expect(check(req).next.mock.calls[0][0]).toMatchObject({status:403});
});
it('SEC-CSRF JSON/header tokens, multipart deferred validation and public authentication protection',()=>{
  const req=request({is:()=>false});check(req);req.method='POST';req.get=()=>req.session.csrfToken;expect(check(req).next).toHaveBeenCalledWith();
  req.get=()=>undefined;expect(check(req).next.mock.calls[0][0]).toMatchObject({status:403});
  const multi=request({path:'/users/import/',method:'POST',is:type=>type==='multipart/form-data'});check(multi);
  expect(()=>multi.assertMultipartCsrf({_csrf:[multi.session.csrfToken]})).not.toThrow();
  expect(()=>multi.assertMultipartCsrf({_csrf:multi.session.csrfToken})).not.toThrow();
  expect(()=>multi.assertMultipartCsrf({})).toThrow('invalid csrf token');
  expect(()=>multi.assertMultipartCsrf({_csrf:['bad']})).toThrow('invalid csrf token');
  for(const path of ['/login','/reset-password','/reset-password/'])expect(check(request({path,method:'POST',user:undefined})).next.mock.calls[0][0]).toMatchObject({status:403});
});
it('SEC-CSRF bearer/feed routes and anonymous protected writes retain their separate authentication contracts',()=>{
  for(const path of ['/integration/v1/summary','/feed/token','/requests/approve/']){
    const req=request({path,method:'POST',user:undefined});expect(check(req).next).toHaveBeenCalledWith();
  }
  expect(check(request({method:'HEAD',user:undefined})).next).toHaveBeenCalledWith();
});
it('SEC-RESET generated tokens expire, bind the current password, and reject tampering',()=>{
  const user={email:'a@team.test',password:'hash'};const token=reset.create(user);const data=reset.decode(token);
  expect(reset.valid(data,user)).toBe(true);expect(reset.create(user)).not.toBe(token);
  expect(reset.valid(data,{...user,password:'changed'})).toBe(false);expect(reset.valid(data,{...user,email:'other@team.test'})).toBe(false);
  vi.spyOn(Date,'now').mockReturnValue(data.expiresAt);expect(reset.decode(token)).toBeUndefined();
});
it('SEC-RESET malformed, expired and invalid-schema tokens are rejected without account lookup',()=>{
  const encoded=data=>Buffer.from(JSON.stringify(data)).toString('base64url')+'.'+'a'.repeat(64);
  for(const token of [undefined,'x'.repeat(4097),'old-base64','eA.'+'a'.repeat(64)])expect(reset.decode(token)).toBeUndefined();
  const base={v:1,email:'a@team.test',expiresAt:Date.now()+10000,nonce:'a'.repeat(48)};
  for(const data of [null,{}, {...base,v:2},{...base,email:1},{...base,expiresAt:1.5},{...base,expiresAt:1},{...base,nonce:'bad'}])expect(reset.decode(encoded(data))).toBeUndefined();
  expect(reset.valid(reset.decode(encoded(base)),{email:base.email,password:'hash'})).toBe(false);
});
it('SEC-RESET production uses configured secrets and rejects missing/weak keys',()=>{
  const user={email:'a@team.test',password:'hash'};
  vi.stubEnv('NODE_ENV','production');vi.stubEnv('PASSWORD_RESET_SECRET','');vi.stubEnv('SESSION_SECRET','');expect(()=>reset.create(user)).toThrow('configured production secret');
  vi.stubEnv('PASSWORD_RESET_SECRET','short');expect(()=>reset.create(user)).toThrow('at least 32 bytes');
  vi.stubEnv('PASSWORD_RESET_SECRET','r'.repeat(48));expect(reset.decode(reset.create(user))).toBeDefined();
  vi.stubEnv('PASSWORD_RESET_SECRET','');vi.stubEnv('SESSION_SECRET','s'.repeat(48));expect(reset.decode(reset.create(user))).toBeDefined();
});
it.each([0,1])('SEC-RESET atomic consume result %s prevents racing replays',async changed=>{
  const {model,build}=unitModel('user'),user=build({id:1,email:'a@team.test',password:'old'});
  const token=user.get_reset_password_token();model.find_by_email=()=>P.resolve(user);user.reload=vi.fn(()=>P.resolve(user));model.update=vi.fn(()=>P.resolve([changed]));
  expect(await model.consume_password_reset(token,'new')).toBe(changed?user:undefined);
  expect(model.update.mock.calls[0][1]).toEqual({where:{id:1,password:'old'}});
  expect(model.update.mock.calls[0][0].password).toMatch(/^scrypt\$/);
});
it('SEC-RESET malformed/unknown account tokens cannot be consumed',async()=>{
  const {model,build}=unitModel('user'),user=build({email:'a@team.test',password:'old'});model.find_by_email=()=>P.resolve(null);
  expect(await model.consume_password_reset(user.get_reset_password_token(),'new')).toBeUndefined();expect(await model.consume_password_reset('bad','new')).toBeUndefined();
});
