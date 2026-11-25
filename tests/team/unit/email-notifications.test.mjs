import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),P=require('bluebird'),load=require('../helpers/load-unit.cjs');
afterEach(()=>vi.restoreAllMocks());
function fixture(){
  const settings={send_emails:true,email_transporter:{host:'fake'},application_sender_email:'sender@team.test'};
  const transport=vi.fn(()=>({sendMail}));
  const sendMail=vi.fn((message,done)=>done(null,{id:'sent'})),render=vi.fn((file,context)=>P.resolve(file.endsWith('wrapper.hbs')?'wrapped:'+context.body:'Subject\n=====\nBody'));
  const Email=load('lib/email.js',{'lib/config.js':{get:key=>settings[key]},
    'express-handlebars':{create:()=>({render})},nodemailer:{createTransport:transport},
    'lib/model/db/index.js':{Leave:{does_skip_approval:(user,type)=>user.auto||type.auto}},'lib/model/comment.js':{getCommentsForLeave:()=>P.resolve([{comment:'Reason'}])}});
  const person=email=>({email,reload_with_session_details:vi.fn(()=>P.resolve()),record_email_addressed_to_me:vi.fn(()=>P.resolve()),getCompany:()=>P.resolve({id:1})});
  const user=person('employee@team.test'),approver=person('boss@team.test'),secondary=person('secondary@team.test'),type={auto:false};
  user.promise_allowance=()=>P.resolve({available:20});user.promise_supervisors=()=>P.resolve([approver,secondary]);
  const leave={get:key=>({user,approver,leave_type:type})[key]};return {email:new Email(),settings,sendMail,transport,render,user,approver,secondary,type,leave};
}
it('UNIT-EMAIL template rendering unfolds only explicit user context and separates subject from wrapped HTML',async()=>{
  const f=fixture();expect(await f.email.promise_rendered_email_template({template_name:'test',context:{user:f.user}})).toEqual({subject:'Subject',body:'wrapped:Body'});
  expect(f.user.reload_with_session_details).toHaveBeenCalledOnce();expect(f.render.mock.calls[1][1]).toEqual({subject:'Subject',body:'Body'});
  expect(await f.email.promise_rendered_email_template({template_name:'test'})).toEqual({subject:'Subject',body:'wrapped:Body'});
});
it('UNIT-EMAIL disabled transport never sends; enabled transport passes message and propagates errors',async()=>{
  const f=fixture();vi.spyOn(console,'log').mockImplementation(()=>{});
  f.settings.send_emails=false;await f.email.get_send_email()({to:'nobody'});expect(f.sendMail).not.toHaveBeenCalled();
  f.settings.send_emails=true;f.settings.email_transporter=null;await f.email.get_send_email()({});expect(f.sendMail).not.toHaveBeenCalled();
  f.settings.email_transporter={};expect(await f.email.get_send_email()({to:'recipient'})).toEqual({id:'sent'});expect(f.sendMail.mock.calls[0][0]).toEqual({to:'recipient'});expect(f.transport).toHaveBeenCalledWith({secure:true,requireTLS:true,tls:{rejectUnauthorized:true}});
  f.sendMail.mockImplementation((message,done)=>done(new Error('Transport unavailable')));await expect(f.email.get_send_email()({})).rejects.toThrow('Transport unavailable');
});
it.each([['promise_registration_email','registration_complete'],['promise_reset_password_email','reset_password'],['promise_forgot_password_email','forgot_password'],['promise_add_new_user_email','add_new_user']])(
  'UNIT-EMAIL %s sends exactly one recipient and records the delivered content',async(method,template)=>{
    const f=fixture();expect(await f.email[method]({user:f.user,new_user:f.user,admin_user:f.approver,company:{id:1}})).toEqual({id:'sent'});
    expect(f.sendMail).toHaveBeenCalledOnce();expect(f.sendMail.mock.calls[0][0]).toEqual({from:'sender@team.test',to:f.user.email,subject:'Subject',html:'wrapped:Body'});
    expect(f.user.record_email_addressed_to_me).toHaveBeenCalledWith({subject:'Subject',body:'wrapped:Body'});expect(f.render.mock.calls[0][0]).toContain('/'+template+'.hbs');
  });
it.each([false,true])('UNIT-EMAIL request and revoke auto-approval=%s use the right templates and participant list',async(auto)=>{
  for(const method of ['promise_leave_request_emails','promise_leave_request_revoke_emails']){
    const f=fixture();f.type.auto=auto;await f.email[method]({leave:f.leave});
    expect(f.sendMail.mock.calls.map(([m])=>m.to).sort()).toEqual((method==='promise_leave_request_emails'?[f.user.email,f.approver.email,f.secondary.email]:[f.user.email,f.approver.email]).sort());
    expect(f.user.record_email_addressed_to_me).toHaveBeenCalledOnce();expect(f.approver.record_email_addressed_to_me).toHaveBeenCalledOnce();
    const inner=f.render.mock.calls.filter(([name])=>!name.endsWith('wrapper.hbs'));expect(inner.every(([name])=>name.includes('_autoapprove')===auto)).toBe(true);expect(inner.every(([,context])=>context.comments[0].comment==='Reason')).toBe(true);
  }
});
it.each(['promise_leave_request_decision_emails','promise_leave_request_cancel_emails'])('UNIT-EMAIL %s notifies only the employee and actual approver with audited content',async(method)=>{
  const f=fixture();await f.email[method]({leave:f.leave,action:'reject',was_pended_revoke:true});expect(f.sendMail).toHaveBeenCalledTimes(2);
  expect(f.sendMail.mock.calls.map(([m])=>m.to).sort()).toEqual([f.user.email,f.approver.email].sort());expect(f.user.record_email_addressed_to_me).toHaveBeenCalledOnce();expect(f.approver.record_email_addressed_to_me).toHaveBeenCalledOnce();
  if(method.includes('decision'))expect(f.render.mock.calls[0][1]).toMatchObject({action:'reject',was_pended_revoke:true});
});
it('UNIT-EMAIL a failed send does not create a false successful-delivery audit',async()=>{
  const f=fixture();f.sendMail.mockImplementation((m,done)=>done(new Error('delivery failed')));await expect(f.email.promise_registration_email({user:f.user})).rejects.toThrow('delivery failed');expect(f.user.record_email_addressed_to_me).not.toHaveBeenCalled();
});
