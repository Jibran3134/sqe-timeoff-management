import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),serialize=require('../../../lib/middleware/serialize_store_writes');
it('UNIT-SESSION request writes never overlap and preserve store context',async()=>{
  const events=[];let active=0,max=0;
  const store={marker:'store',set(id,data,callback){expect(this.marker).toBe('store');active++;max=Math.max(max,active);events.push('start'+id);
    setTimeout(()=>{events.push('end'+id);active--;callback(null,id);},5);},touch(id,data,callback){this.set(id,data,callback);}};
  // Capture touch before wrapping so its implementation does not recursively
  // queue another operation behind itself.
  store.touch=store.set;serialize(store);
  const results=await Promise.all([store.set('A',{}),store.touch('B',{}),store.set('C',{})]);
  expect(results).toEqual(['A','B','C']);expect(max).toBe(1);expect(events).toEqual(['startA','endA','startB','endB','startC','endC']);
});
it('UNIT-SESSION failed callback is delivered once and next write succeeds',async()=>{
  const failure=new Error('storage unavailable'),callback=vi.fn();
  const store=serialize({set(id,data,cb){id==='bad'?cb(failure):cb(null,id);}});
  await store.set('bad',{},callback);expect(callback).toHaveBeenCalledExactlyOnceWith(failure);
  await expect(store.set('good',{})).resolves.toBe('good');
  const success=vi.fn();await store.set('callback',{},success);expect(success).toHaveBeenCalledExactlyOnceWith(null,'callback');
});
it('UNIT-SESSION promise caller receives synchronous store failure without poisoning queue',async()=>{
  const store=serialize({set(id,data,cb){if(id==='bad')throw new Error('sync failure');cb(null,id);}});
  await expect(store.set('bad',{})).rejects.toThrow('sync failure');await expect(store.set('good',{})).resolves.toBe('good');
});
