import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs');
const moment=require('moment'),Calendar=require('../../../lib/model/calendar_month'),Day=require('../../../lib/model/leave_day');
const sequelize={models:{Leave:{leave_day_part_all:()=>1,leave_day_part_morning:()=>2,leave_day_part_afternoon:()=>3}}};
const day=(date,part,type=1,leave)=>Object.assign(new Day({date,day_part:part,leave_type_id:type,sequelize}),{leave});
const schedule={is_it_working_day:({day})=>![0,6].includes(day.day())};
const make=(extra={},date='2026-06-01')=>new Calendar(date,{today:moment.utc('2026-06-03'),schedule,...extra});
afterEach(()=>vi.restoreAllMocks());
it('UNIT-CALENDAR rejects absent today or schedule instead of producing an unusable calendar',()=>{
  expect(()=>new Calendar('2026-06-01')).toThrow('requires today');
  expect(()=>new Calendar('2026-06-01',{})).toThrow('requires today');
  expect(()=>new Calendar('2026-06-01',{today:moment.utc()})).toThrow('requires schedule');
});
it('UNIT-CALENDAR UTC month boundaries, weekdays, leap year and defensive base-date copy',()=>{
  const c=make();expect(c.how_many_days()).toBe(30);expect(c.week_day()).toBe(1);
  expect(c.how_many_blanks_at_the_start()).toBe(0);expect(c.how_many_blanks_at_the_end()).toBe(5);
  c.get_base_date().add(4,'months');expect(c.get_base_date().format('YYYY-MM-DD')).toBe('2026-06-01');
  expect(c.is_current_day(3)).toBe(true);expect(c.is_current_day(4)).toBe(false);
  expect(c.is_weekend(6)).toBe(true);expect(c.is_weekend(8)).toBe(false);
  expect(make({},'2024-02-01').how_many_days()).toBe(29);
  const sunday=make({},'2026-02-01');expect(sunday.week_day()).toBe(7);expect(sunday.how_many_blanks_at_the_start()).toBe(6);
});
it('UNIT-CALENDAR full-day dominance and complementary half-day merging preserve both type identities',()=>{
  const c=make({leave_days:[day('2026-06-01',1),day('2026-06-01',2,2),
    day('2026-06-02',2),day('2026-06-02',1,2),day('2026-06-03',2),day('2026-06-03',2,3),
    day('2026-06-04',3,2),day('2026-06-04',2,1),day('2026-06-05',2,1),day('2026-06-05',3,2)]});
  expect(c.get_morning_leave_type_id(1)).toBe('1');expect(c.get_morning_leave_type_id(2)).toBe('2');
  expect(c.is_leave(3)).toBe(false);expect(c.is_leave_morning(3)).toBe(true);expect(c.is_leave_afternoon(3)).toBe(false);
  for(const d of [4,5]){expect(c.is_leave(d)).toBe(true);expect(c.get_morning_leave_type_id(d)).toBe('1');expect(c.get_afternoon_leave_type_id(d)).toBe('2');}
  expect(c.get_leave_obj(10)).toBeNull();expect(c.get_morning_leave_type_id(10)).toBeNull();expect(c.get_afternoon_leave_type_id(10)).toBeNull();
  expect(c.is_leave_morning(10)).toBeUndefined();expect(c.is_leave_afternoon(10)).toBeUndefined();
  expect(c.is_new_leave(1)).toBeUndefined();expect(c.is_approved_leave(1)).toBeUndefined();
});
it('UNIT-CALENDAR render holiday, weekend, current, pending/approved, split labels and color fallbacks',()=>{
  const approved={is_new_leave:()=>false,is_approved_leave:()=>true},pending={is_new_leave:()=>true,is_approved_leave:()=>false};
  const c=make({bank_holidays:[{date:'2026-06-08',name:'Holiday'},{date:'2026-06-09',name:''}],
    leave_types:[{id:1,name:'Annual',get_color_class:()=> 'annual'},{id:2,name:'Sick',get_color_class:()=> 'sick'},{id:3,name:'',get_color_class:()=> 'other'}],
    leave_days:[day('2026-06-01',1,1,pending),day('2026-06-02',2,1,approved),day('2026-06-03',3,2,approved),
      day('2026-06-04',2,1,approved),day('2026-06-04',3,2,approved),day('2026-06-05',1,3,approved),
      day('2026-06-10',1,1,{is_new_leave:()=>false,is_approved_leave:()=>false})]});
  expect(c.get_bank_holiday_name(1)).toBeNull();expect(c.get_bank_holiday_name(8)).toBe('Holiday');
  const result=c.as_for_template(),days=result.weeks.flat().filter(d=>d.val);
  expect(result.month).toBe('June');expect(days).toHaveLength(30);
  const at=n=>days.find(d=>d.val===n);
  expect(at(1)).toMatchObject({is_new_leave:true,leaveLabel:'Annual',leave_color_class_morning:'annual'});
  expect(at(2)).toMatchObject({is_approved_leave:true,leaveLabel:'Annual (morning) '});
  expect(at(3)).toMatchObject({is_current_day:true,leaveLabel:'Sick (afternoon)'});
  expect(at(4).leaveLabel).toBe('Annual (morning) Sick (afternoon)');
  expect(at(5).leaveLabel).toBe('morning (morning) afternoon (afternoon)');
  expect(at(6).is_weekend).toBe(true);expect(at(8).bank_holiday_name).toBe('Holiday');expect(at(9).bank_holiday_name).toBe('N/A');
  expect(at(10).leave_obj).toBeTruthy();expect(at(10).is_new_leave).toBeUndefined();
  const team=c.as_for_team_view();expect(team).toHaveLength(30);expect(team[0].moment.format('YYYY-MM-DD')).toBe('2026-06-01');
  expect(make({},'2026-02-01').as_for_template().weeks[0].slice(0,6)).toEqual(Array(6).fill({val:''}));
});
it('UNIT-VIEW date helpers select explicit/company/default format and company timezone without local-date drift',()=>{
  const values={application_domain:'https://team.test',promotion_website_domain:'https://about.test'};
  const h=load('lib/view/helpers.js',{'lib/config.js':{get:k=>values[k]}})();
  const opts=(who='logged_user')=>({data:{root:{[who]:{company:{get_default_date_format:()=> 'DD/MM/YYYY',timezone:'Asia/Karachi'}}}}});
  expect(h.as_date('',{})).toBe('');expect(h.as_date('2026-06-01',{})).toBe('2026-06-01');
  for(const options of [{data:{}},{data:{root:{}}},{data:{root:{logged_user:null}}},{data:{root:{user:{}}}}])expect(h.as_date('2026-06-01',options)).toBe('2026-06-01');
  expect(h.as_date('2026-06-01',opts())).toBe('01/06/2026');expect(h.as_date('2026-06-01',opts('user'))).toBe('01/06/2026');
  expect(h.as_date_formatted('2026-06-01','YYYY',{})).toBe('2026');expect(h.as_datetime('2026-06-01T20:30:00Z',{})).toBe('2026-06-01 20:30:00');
  expect(h.as_date_from_timestamp('2026-06-01T23:30:00Z',opts())).toBe('02/06/2026');
  expect(h.as_datetime_from_timestamp('2026-06-01T20:30:00Z',opts())).toBe('02/06/2026 01:30:00');
  expect(h.as_datetime_from_timestamp('2026-01-01T20:30:00Z',{})).toBe('2026-01-01 20:30:00');
  expect(h.get_application_domain()).toBe('https://team.test');expect(h.get_promotion_website_domain()).toBe('https://about.test');expect(h.concatenate('a',2,'c',{})).toBe('a2c');
  const blocks={fn:()=> 'yes',inverse:()=> 'no'};expect(h.if_equal(1,1,blocks)).toBe('yes');expect(h.if_equal(1,'1',blocks)).toBe('no');
  for(const [method,key] of [['is_ga_analitics_on','ga_analytics_on'],['is_force_to_explicitly_select_type_when_requesting_new_leave','force_to_explicitly_select_type_when_requesting_new_leave']]){
    values[key]=false;expect(h[method](blocks)).toBe('no');values[key]=true;expect(h[method](blocks)).toBe('yes');
  }
});
