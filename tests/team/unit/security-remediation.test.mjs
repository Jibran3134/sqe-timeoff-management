import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs');
afterEach(()=>vi.unstubAllEnvs());
function sessionConfig(){
  function session(options){return options;}session.Store=function(){};
  const make=load('lib/middleware/withSession.js',{'express-session':session,
    'connect-session-sequelize':()=>function(options){this.options=options;},'config/app.json':{},
    'lib/middleware/serialize_store_writes.js':store=>store});
  return ()=>make({sequelizeDb:{getDialect:()=> 'postgres'}});
}
it('SEC-FIX session signing requires production secrets, rejects weak keys and supports deliberate rotation',()=>{
  const create=sessionConfig();vi.stubEnv('NODE_ENV','production');vi.stubEnv('SESSION_SECRET','');
  expect(create).toThrow('required in production');
  vi.stubEnv('SESSION_SECRET','short');expect(create).toThrow('at least 32 bytes');
  vi.stubEnv('SESSION_SECRET','a'.repeat(48));vi.stubEnv('SESSION_PREVIOUS_SECRETS','b'.repeat(48)+','+'c'.repeat(48));
  const config=create();expect(config.secret).toEqual(['a'.repeat(48),'b'.repeat(48),'c'.repeat(48)]);
  expect(config.cookie).toEqual({httpOnly:true,secure:true,sameSite:'lax',maxAge:28800000});
  vi.stubEnv('SESSION_PREVIOUS_SECRETS','weak-old-key');expect(create).toThrow('at least 32 bytes');
});
it('SEC-FIX unconfigured local runs use random independent process material and explicit HTTP cookie policy',()=>{
  vi.stubEnv('NODE_ENV','development');vi.stubEnv('SESSION_SECRET','');vi.stubEnv('SESSION_PREVIOUS_SECRETS','');
  const first=sessionConfig()(),second=sessionConfig()();
  expect(first.secret[0]).toHaveLength(64);expect(first.secret[0]).not.toBe(second.secret[0]);
  expect(first.cookie).toMatchObject({httpOnly:true,secure:false,sameSite:'lax'});
});
it.each(['/calendar/?year=2026','../requests/','?year=2026','#history'])('SEC-FIX same-site relative redirect %s remains usable',target=>{
  const middleware=require('../../../lib/middleware/session_aware_redirect'),res={redirect:vi.fn()};
  middleware({session:{save:done=>done()}},res,vi.fn());res.redirect_with_session(target);
  expect(res.redirect).toHaveBeenCalledWith(target);
});
it.each(['https://untrusted.invalid/','//untrusted.invalid/','//internal.invalid','', '/\\untrusted.invalid/','javascript:alert(1)','/bad\nheader','//[',undefined])('SEC-FIX external or malformed redirect %j falls back internally',target=>{
  const middleware=require('../../../lib/middleware/session_aware_redirect'),res={redirect:vi.fn()};
  middleware({session:{save:done=>done()}},res,vi.fn());res.redirect_with_session(303,target);
  expect(res.redirect).toHaveBeenCalledWith(303,'/');
});
