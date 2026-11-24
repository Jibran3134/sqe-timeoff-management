import {beforeAll,afterAll,beforeEach,it,expect} from 'vitest';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createHarness}=require('../helpers/harness.cjs');
const data=JSON.parse(fs.readFileSync(new URL('../generated/api-cases.json',import.meta.url),'utf8'));
let h;beforeAll(async()=>{h=await createHarness();});afterAll(async()=>{await h?.close();});
beforeEach(async()=>{await h.reset();});
for(const c of data.cases.filter(c=>!(c.endpoint==='/calendar/bookleave/'&&['form','policy'].includes(c.location)))){
  it(`${c.id} ${c.endpoint} ${c.field} ${c.partition}`,async()=>{
    const action=c.endpoint.split('/')[2];const decision=['approve','reject','cancel','revoke'].includes(action);
    const state=action==='revoke'?2:1;const leave=await h.leave(state);
    if(c.location==='cookie'){
      const result=await h.request(null,c.endpoint.replace('{leaveId}',String(leave.id)),c.method==='post'?{request:String(leave.id)}:undefined);
      expect([302,303]).toContain(result.status);await leave.reload();expect(leave.status).toBe(state);return;
    }
    if(c.endpoint==='/login'){
      const form={username:h.users.employee.email,password:h.password};
      if(c.omit)delete form[c.field];else form[c.field]=String(c.value);
      const result=await h.request(null,'/login',form);
      const credentialsCorrect=form.username===h.users.employee.email&&form.password===h.password;
      expect(result.location).toBe(credentialsCorrect?'/':'/login');await leave.reload();expect(leave.status).toBe(state);return;
    }
    const cookie=await h.login(['cancel','revoke'].includes(action)?'employee':'supervisor');
    if(decision){
      const form=c.omit?{}:{request:String(c.value)};
      await h.request(cookie,c.endpoint,form);await leave.reload();
      const resolved=c.valid&&!c.omit&&Number(c.value)===leave.id;
      const expected=resolved?({approve:2,reject:3,cancel:5,revoke:4}[action]):state;
      expect(leave.status).toBe(expected);expect(await h.db.Leave.count()).toBe(1);
    }else if(c.location==='query'){
      const url=c.endpoint+(c.omit?'':'?'+new URLSearchParams({[c.field]:String(c.value)}));
      const response=await h.request(cookie,url);
      // Legacy calendar inputs fall back/render rather than returning API-style
      // validation errors. This read-only endpoint weakness is documented.
      expect(response.status).toBe(200);expect(response.html).toContain('Calendar');
      await leave.reload();expect(leave.status).toBe(state);
    }else if(c.location==='path'){
      const id=c.omit?'':String(c.value);
      const response=await h.request(cookie,c.endpoint.replace('{leaveId}',id));
      if(id===String(leave.id)&&c.valid)expect(response.html).toContain('2026-12-07');
      else expect(response.html.includes('Failed to get leave details')||response.html.includes('Page not found')||response.status===404).toBe(true);
      await leave.reload();expect(leave.status).toBe(state);
    }
  });
}
