import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs');
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
function application(){
  const sync=vi.fn(()=>Promise.resolve()),server={address:()=>({port:4321})};
  const app={set:vi.fn(),get:vi.fn(key=>key==='db_model'?{sequelize:{sync}}:4321),listen:vi.fn((port,ready)=>{queueMicrotask(ready);return server;})};
  return {app,sync};
}
it.each([undefined,'4321'])('UNIT-ENTRY single process syncs before listening with PORT=%s',async port=>{
  vi.stubEnv('PORT',port);const {app,sync}=application();
  load('bin/wwww',{'app.js':app,debug:()=>vi.fn()});await new Promise(setImmediate);
  expect(app.set).toHaveBeenCalledWith('port',port||3000);expect(sync).toHaveBeenCalledOnce();expect(app.listen).toHaveBeenCalledWith(4321,expect.any(Function));
  expect(sync.mock.invocationCallOrder[0]).toBeLessThan(app.listen.mock.invocationCallOrder[0]);
});
it('UNIT-ENTRY cluster master starts two workers and replaces only unexpected failures',()=>{
  const cluster={isMaster:true,on:vi.fn(),fork:vi.fn()};vi.spyOn(console,'log').mockImplementation(()=>{});
  load('bin/wwww_cluster',{'app.js':application().app,cluster});expect(cluster.fork).toHaveBeenCalledTimes(2);
  const exit=cluster.on.mock.calls[0][1];
  exit({suicide:false},0);exit({suicide:true},1);expect(cluster.fork).toHaveBeenCalledTimes(2);
  exit({suicide:false},1);expect(cluster.fork).toHaveBeenCalledTimes(3);
});
it.each([undefined,'4321'])('UNIT-ENTRY cluster worker syncs before listening with PORT=%s',async port=>{
  vi.stubEnv('PORT',port);vi.spyOn(console,'log').mockImplementation(()=>{});const {app,sync}=application(),cluster={isMaster:false,fork:vi.fn()};
  load('bin/wwww_cluster',{'app.js':app,cluster});await new Promise(setImmediate);
  expect(app.set).toHaveBeenCalledWith('port',port||3000);expect(sync).toHaveBeenCalledOnce();expect(app.listen).toHaveBeenCalledWith(4321,expect.any(Function));expect(cluster.fork).not.toHaveBeenCalled();
});
