import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),routes=require('../helpers/route-unit.cjs');
beforeEach(()=>vi.spyOn(console,'error').mockImplementation(()=>{}));afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const settings={allow_create_new_accounts:'true',promotion_website_domain:'https://about.test',countries:{UK:{}}},account={id:2,name:'Ada',password:'old',save:vi.fn(()=>P.resolve(account))};
  const User={register_new_admin_user:vi.fn(()=>P.resolve(account)),find_by_email:vi.fn(()=>P.resolve(account)),get_user_by_reset_password_token:vi.fn(()=>P.resolve(account)),hashify_password:v=>'hash:'+v};
  User.consume_password_reset=vi.fn((token,password)=>User.get_user_by_reset_password_token(token).then(user=>{if(!user)return;user.password=User.hashify_password(password);return user.save();}));
  const email={promise_registration_email:()=>P.resolve(),promise_forgot_password_email:()=>P.resolve(),promise_reset_password_email:()=>P.resolve()};function Email(){Object.assign(this,email);}
  let authError=null,authUser=account;const passport={authenticate:(name,done)=>(()=>done(authError,authUser))};
  const router=routes.load('lib/route/login.js',{'lib/config.js':{get:key=>settings[key]},'lib/email.js':Email},[passport]);
  return {router,model:{User},account,settings,email,get:()=> 'localhost',logIn:(user,options,done)=>done(null),logout:vi.fn((options,done)=>done(null)),auth:(error,user)=>{authError=error;authUser=user;}};
}
const registration={email:'ADA@team.test',name:'Ada',lastname:'User',password:'password',password_confirmed:'password',country:'UK',timezone:'UTC',company_name:'Team'};
it('UNIT-LOGIN anonymous pages use correct site root and registration respects account creation policy',async()=>{
  const f=fixture();for(const path of ['/login','/forgot-password/'])expect((await routes.invoke(f.router,'get',path,f)).reply.args[1].url_to_the_site_root).toBe('/');
  expect((await routes.invoke(f.router,'get','/login',{...f,get:()=> 'app.timeoff.management'})).reply.args[1].url_to_the_site_root).toBe('https://about.test');
  expect((await routes.invoke(f.router,'get','/register',f)).reply.args[0]).toBe('register');f.settings.allow_create_new_accounts='false';expect((await routes.invoke(f.router,'get','/register',f)).reply.kind).toBe('redirect_with_session');f.settings.allow_create_new_accounts='true';expect((await routes.invoke(f.router,'get','/register',{...f,user:f.account})).reply.args).toEqual([303,'/']);
});
it('UNIT-LOGIN successful and denied credentials, middleware failure and session-login failure complete explicitly',async()=>{
  const f=fixture();expect((await routes.invoke(f.router,'post','/login',f)).messages).toEqual(['Welcome back Ada!']);f.auth(null,false);expect((await routes.invoke(f.router,'post','/login',f)).errors).toEqual(['Incorrect credentials']);
  f.auth(new Error('strategy error'));await expect(routes.invoke(f.router,'post','/login',f)).rejects.toThrow('strategy error');f.auth(null,f.account);await expect(routes.invoke(f.router,'post','/login',{...f,logIn:(user,options,done)=>done(new Error('session error'))})).rejects.toThrow('session error');
  expect((await routes.invoke(f.router,'get','/logout',f)).reply.args).toEqual([303,'/']);expect((await routes.invoke(f.router,'get','/logout',{...f,user:f.account})).reply.args[0]).toBe('logout');expect(f.logout).not.toHaveBeenCalled();expect((await routes.invoke(f.router,'post','/logout',{...f,user:f.account})).reply.args).toEqual(['/']);expect(f.logout).toHaveBeenCalledOnce();expect((await routes.invoke(f.router,'post','/logout',f)).reply.args).toEqual([303,'/']);await expect(routes.invoke(f.router,'post','/logout',{...f,user:f.account,logout:(options,done)=>done(new Error('logout failed'))})).rejects.toThrow('logout failed');
});
it.each([{email:''},{email:'invalid'},{name:''},{lastname:''},{password:''},{password_confirmed:'different'},{country:'!'},{timezone:'invalid'}])('UNIT-REGISTER invalid fields %j never create an account',async(overrides)=>{
  const f=fixture(),r=await routes.invoke(f.router,'post','/register',{...f,body:{...registration,...overrides}});expect(r.errors.length).toBeGreaterThan(0);expect(f.model.User.register_new_admin_user).not.toHaveBeenCalled();
});
it('UNIT-REGISTER success normalizes email and sends confirmation; authenticated requests and DB errors cannot create another account',async()=>{
  const f=fixture();let r=await routes.invoke(f.router,'post','/register',{...f,body:registration});expect(r.messages).toEqual(['Registration is complete.']);expect(f.model.User.register_new_admin_user).toHaveBeenCalledWith(expect.objectContaining({email:'ada@team.test',company_name:'Team'}));
  r=await routes.invoke(f.router,'post','/register',{...f,user:f.account,body:registration});expect(r.reply.args).toEqual([303,'/']);
  for(const show of [false,true]){f.model.User.register_new_admin_user.mockImplementation(()=>P.reject(Object.assign(new Error('cannot register'),{show_to_user:show})));r=await routes.invoke(f.router,'post','/register',{...f,body:registration});expect(r.errors[0]).toContain('Failed to register');expect(r.errors[0].includes('cannot register')).toBe(show);}
});
it.each(['empty','malformed','unknown','valid','failure'])('UNIT-FORGOT password %s preserves account-existence privacy',async(scenario)=>{
  const f=fixture();if(scenario==='unknown')f.model.User.find_by_email.mockImplementation(()=>P.resolve(null));if(scenario==='failure')f.model.User.find_by_email.mockImplementation(()=>P.reject(new Error('offline')));
  const r=await routes.invoke(f.router,'post','/forgot-password/',{...f,body:{email:scenario==='empty'?'':scenario==='malformed'?'invalid':'ADA@team.test'}});
  if(['unknown','valid'].includes(scenario))expect(r.messages).toEqual(['Please check your email box for further instructions']);else expect(r.errors.length).toBe(1);
});
it('UNIT-RESET valid token renders form and matching passwords persist only the hashed password',async()=>{
  const f=fixture();expect((await routes.invoke(f.router,'get','/reset-password/',{...f,query:{t:'token'}})).reply.args[1].token).toBe('token');
  f.model.User.get_user_by_reset_password_token.mockImplementation(()=>P.resolve(null));expect((await routes.invoke(f.router,'get','/reset-password/',f)).reply.args).toEqual(['/forgot-password/']);
  f.model.User.get_user_by_reset_password_token.mockImplementation(()=>P.resolve(f.account));let r=await routes.invoke(f.router,'post','/reset-password/',{...f,body:{t:'token',password:'new',confirm_password:'different'}});expect(r.reply.args).toEqual(['/reset-password/?t=token']);expect(f.account.save).not.toHaveBeenCalled();
  r=await routes.invoke(f.router,'post','/reset-password/',{...f,body:{t:'token',password:'new',confirm_password:'new'}});expect(f.account.password).toBe('hash:new');expect(f.account.save).toHaveBeenCalledOnce();expect(r.reply.args).toEqual(['/login/']);
});
it('UNIT-REGISTER a session login error reaches middleware once',async()=>{
  const f=fixture();await expect(routes.invoke(f.router,'post','/register',{...f,body:registration,logIn:(user,options,done)=>done(new Error('session unavailable'))})).rejects.toThrow('session unavailable');
});
it('UNIT-RESET unknown tokens and storage failures stop the password chain and redirect exactly once',async()=>{
  const f=fixture(),body={t:'bad-token',password:'new',confirm_password:'new'};f.model.User.get_user_by_reset_password_token.mockImplementation(()=>P.resolve(null));let r=await routes.invoke(f.router,'post','/reset-password/',{...f,body});expect(r.errors[0]).toContain('Unknown reset password link');expect(f.account.save).not.toHaveBeenCalled();expect(r.responses).toHaveLength(1);
  f.model.User.get_user_by_reset_password_token.mockImplementation(()=>P.reject(new Error('offline')));r=await routes.invoke(f.router,'post','/reset-password/',{...f,body});expect(r.errors[0]).toContain('Failed to reset password');expect(r.responses).toHaveLength(1);
});
it('SEC-FIX login, registration and logout propagate renewal failure without continuing authentication',async()=>{
  for(const [method,path,extra] of [['post','/login',{}],['post','/register',{body:registration}],['post','/logout',{user:{id:2}}]]){
    const f=fixture();await expect(routes.invoke(f.router,method,path,{...f,...extra,
      sessionData:{regenerate:done=>done(new Error('renewal failed'))}})).rejects.toThrow('renewal failed');
  }
});
it('SEC-FIX disabled registration is enforced on POST without creating an account',async()=>{
  const f=fixture();f.settings.allow_create_new_accounts='false';
  const r=await routes.invoke(f.router,'post','/register',{...f,body:registration});
  expect(r.reply.args).toEqual(['/']);expect(f.model.User.register_new_admin_user).not.toHaveBeenCalled();
});
