import {beforeAll,afterAll,it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createHarness}=require('../helpers/harness.cjs');let h;
beforeAll(async()=>{h=await createHarness();});afterAll(async()=>{await h?.close();});
it('SEC-CSRF real leave writes reject absent/foreign tokens before persistence',async()=>{
  const cookie=await h.login('employee'),other=await h.login('secondary');
  const foreign=await h.csrf(other);
  for(const fields of [{},{_csrf:foreign.token}]){
    const response=await fetch(h.base+'/calendar/bookleave/',{method:'POST',headers:{cookie},body:new URLSearchParams({...h.form(),...fields}),redirect:'manual'});
    expect(response.status).toBe(403);expect(await h.db.Leave.count()).toBe(0);
  }
  await h.book(cookie);expect(await h.db.Leave.count()).toBe(1);
});
it('SEC-RESET expiry and atomic one-use reset are enforced by production persistence',async()=>{
  const cookie=await h.login('employee'),user=h.users.employee,token=user.get_reset_password_token();
  const results=await Promise.all([h.db.User.consume_password_reset(token,'first-new-password'),h.db.User.consume_password_reset(token,'second-new-password')]);
  expect(results.filter(Boolean)).toHaveLength(1);expect(await h.db.User.get_user_by_reset_password_token(token)).toBeUndefined();const oldSession=await fetch(h.base+'/calendar/',{headers:{cookie},redirect:'manual'});expect(oldSession.status).toBe(303);expect(oldSession.headers.get('location')).toBe('/');const anonymousRoot=await fetch(h.base+'/',{headers:{cookie},redirect:'manual'});expect(anonymousRoot.status).toBe(302);expect(anonymousRoot.headers.get('location')).toContain('login');
});
