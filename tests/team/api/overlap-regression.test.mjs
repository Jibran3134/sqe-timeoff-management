import {it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createHarness}=require('../helpers/harness.cjs');
it('DEF-003 enclosing interval rejects inner leave without a duplicate',async()=>{
  const h=await createHarness();
  try {
    const original=await h.leave(2,{date_start:'2026-12-07',date_end:'2026-12-11'});
    await h.book(await h.login('employee'),{from_date:'2026-12-09',to_date:'2026-12-09'});
    expect(await h.db.Leave.count()).toBe(1); await original.reload(); expect(original.status).toBe(2);
  }finally{await h.close();}
});
