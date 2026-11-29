import {it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createHarness}=require('../helpers/harness.cjs');
it('DEF-005 response error handlers delegate after headers are committed',async()=>{
  const h=await createHarness();
  try{
    const handlers=h.app._router.stack.filter(layer=>layer.handle.length===4);
    expect(handlers.length).toBeGreaterThan(0);
    for(const {handle}of handlers){
      const next=vi.fn(),response={headersSent:true,render:vi.fn(),status:vi.fn()};response.status.mockReturnValue(response);
      const error=new Error('Late controlled response error');handle(error,{},response,next);
      expect(response.render).not.toHaveBeenCalled();expect(next).toHaveBeenCalledWith(error);
    }
  }finally{await h.close();}
});
it('DEF-005 session-save failure is forwarded and does not redirect',()=>{
  const middleware=require('../../../lib/middleware/session_aware_redirect');
  const error=new Error('Controlled session write failure'),next=vi.fn(),response={redirect:vi.fn(),headersSent:false};
  middleware({session:{save:callback=>callback(error)}},response,next);
  response.redirect_with_session('/requests/');
  expect(response.redirect).not.toHaveBeenCalled();expect(next).toHaveBeenCalledWith(error);
});
it('UNIT-HTTP redirect preserves status/location and is sent once',()=>{
  const middleware=require('../../../lib/middleware/session_aware_redirect'),next=vi.fn(),response={redirect:vi.fn(),headersSent:false};
  middleware({session:{save:callback=>{callback();callback();}}},response,next);
  response.redirect_with_session(303,'/requests/');expect(response.redirect).toHaveBeenCalledExactlyOnceWith(303,'/requests/');
});
it('UNIT-HTTP a successfully saved session does not redirect after another response committed headers',()=>{
  const middleware=require('../../../lib/middleware/session_aware_redirect'),response={headersSent:true,redirect:vi.fn()};middleware({session:{save:done=>done()}},response,vi.fn());response.redirect_with_session('/');expect(response.redirect).not.toHaveBeenCalled();
});
