import {it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createHarness}=require('../helpers/harness.cjs');
it('REC-001 dependency fails before decision write; restore and retry once',async()=>{
  const h=await createHarness();
  try{
    const leave=await h.leave();const cookie=await h.login('supervisor');
    const before=leave.get({plain:true});const originalUpdate=h.db.Leave.update;
    h.db.Leave.update=function(){return Promise.reject(new Error('Controlled storage outage before commit'));};
    try{
      const failed=await h.request(cookie,'/requests/approve/',{request:String(leave.id)});
      expect(failed.html).toContain('Failed to approve');
      await leave.reload();expect(leave.status).toBe(before.status);expect(leave.approverId).toBe(before.approverId);
      expect(await h.db.Leave.count()).toBe(1);
    }finally{h.db.Leave.update=originalUpdate;}
    await h.request(cookie,'/requests/approve/',{request:String(leave.id)});
    await leave.reload();expect(leave.status).toBe(2);expect(leave.id).toBe(before.id);
    await h.request(cookie,'/requests/approve/',{request:String(leave.id)});
    await leave.reload();expect(leave.status).toBe(2);expect(await h.db.Leave.count()).toBe(1);
  }finally{await h.close();}
});
