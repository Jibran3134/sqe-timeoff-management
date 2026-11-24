import {it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createHarness}=require('../helpers/harness.cjs');
it('API-SESSION ten concurrent logins have independent persistent sessions and readable queues',async()=>{
  const h=await createHarness();
  try{
    await h.leave();
    const cookies=await Promise.all(Array.from({length:10},()=>h.login('supervisor')));
    expect(new Set(cookies).size).toBe(10);
    const responses=await Promise.all(cookies.map(cookie=>h.request(cookie,'/requests/')));
    for(const result of responses){expect(result.status).toBe(200);expect(result.html).toContain('requests-to-approve-table');}
    expect(await h.db.sequelize.models.Session.count()).toBe(10);expect(await h.db.Leave.count()).toBe(1);
  }finally{await h.close();}
});
