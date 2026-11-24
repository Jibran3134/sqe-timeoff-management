import {beforeAll, afterAll, beforeEach, describe, it, expect} from 'vitest';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const {createHarness} = require('../helpers/harness.cjs');
let h, LeaveRequest, LeaveDay, moment, UserAllowance;
beforeAll(async () => {
  h = await createHarness();
  LeaveRequest = require('../../../lib/model/leave_request_parameters');
  LeaveDay = require('../../../lib/model/leave_day');
  moment = require('moment');
  UserAllowance = require('../../../lib/model/user_allowance');
});
afterAll(async () => {await h?.close();});

describe('BR02 complete MCC and MC/DC', () => {
  it.each([[false,false,false],[false,true,true],[true,false,true],[true,true,true]])(
    'UNIT-AUTO user=%s type=%s -> %s', (user, type, expected) => {
      expect(h.db.Leave.does_skip_approval({is_auto_approve: () => user}, {is_auto_approve: () => type})).toBe(expected);
    });
});

describe('BR04 half-day truth table', () => {
  for (const existing of [1,2,3]) for (const incoming of [1,2,3]) {
    it(`UNIT-OVERLAP existing=${existing} incoming=${incoming}`, () => {
      const request = new LeaveRequest(h.form({from_date_part: incoming, to_date_part: incoming}));
      const day = new LeaveDay({date: '2026-12-07', day_part: existing,
        leave_type_id: h.type.id, sequelize: h.db.sequelize});
      expect(request.does_fit_with_leave_day(day)).toBe(existing !== 1 && incoming !== 1 && existing !== incoming);
      expect(request.does_fit_with_leave_day_at_start(day)).toBe(existing !== 1 && incoming !== 1 && existing !== incoming);
      expect(request.does_fit_with_leave_day_at_end(day)).toBe(existing !== 1 && incoming !== 1 && existing !== incoming);
    });
  }
  it('UNIT-OVERLAP different dates cannot be joined as one day', () => {
    const request = new LeaveRequest(h.form());
    const day = new LeaveDay({date:'2026-12-08',day_part:2,leave_type_id:h.type.id,sequelize:h.db.sequelize});
    expect(request.does_fit_with_leave_day(day)).toBe(false);
    expect(request.is_within_one_day()).toBe(true);
    request.to_date = '2026-12-08';
    expect(request.is_within_one_day()).toBe(false);
    expect(request.as_data_object().to_date).toBe('2026-12-08');
  });
  it.each(['leave_type','from_date','from_date_part','to_date','to_date_part','reason'])(
    'UNIT-REQUEST missing mandatory %s', field => {
      const form = h.form(); delete form[field];
      expect(() => new LeaveRequest(form)).toThrow(/mandatory/);
    });
  it('UNIT-REQUEST rejects reversed dates', () => {
    expect(() => new LeaveRequest(h.form({to_date:'2026-12-06'}))).toThrow(/before/);
  });
});

describe('BR01 independent allowance arithmetic', () => {
  it.each([[20,0,0,0,20],[20,5,2,3,20],[20,20,0,0,0],[20,20.5,0,0,-0.5]])(
    'UNIT-ALLOW nominal=%s taken=%s adjustment=%s carry=%s', (nominal,taken,adjustment,carry,expected) => {
      const user = {start_date:'2025-01-01',end_date:null,department:{is_accrued_allowance:false}};
      const allowance = new UserAllowance({user, nominal_allowance:nominal,number_of_days_taken_from_allowance:taken,
        manual_adjustment:adjustment,carry_over:carry,now:moment.utc('2026-06-01')});
      expect(allowance.number_of_days_available_in_allowance).toBe(expected);
      expect(allowance.carry_over).toBe(carry);
      expect(allowance.manual_adjustment).toBe(adjustment);
    });
  it('UNIT-ALLOW future employment has no current allowance', () => {
    const allowance = new UserAllowance({user:{start_date:'2027-01-01',department:{}},nominal_allowance:20,
      number_of_days_taken_from_allowance:0,manual_adjustment:0,carry_over:0,now:moment.utc('2026-06-01')});
    expect(allowance.number_of_days_available_in_allowance).toBe(0);
  });
  it.each([0.5,1,1.5])('UNIT-ALLOW remaining boundary %s for a one-day request', async remaining => {
    await h.reset();
    await h.department.update({allowance:remaining === 0.5 ? 0 : 1});
    await h.users.employee.promise_to_update_adjustment({year:2026, adjustment: remaining - (remaining === 0.5 ? 0 : 1)});
    const leave = h.db.Leave.build({userId:h.users.employee.id,leaveTypeId:h.type.id,status:1,
      date_start:'2026-12-07',date_end:'2026-12-07',day_part_start:1,day_part_end:1});
    const call = h.users.employee.validate_leave_fits_into_remaining_allowance({leave,leave_type:h.type,year:moment.utc('2026-01-01')});
    if (remaining < 1) await expect(call).rejects.toThrow(/remaining allowance/);
    else await expect(call).resolves.toBeUndefined();
  });
});

describe('working-day deduction', () => {
  it.each([['2026-12-07',1,1],['2026-12-07',2,0.5],['2026-12-07',3,0.5],
    ['2026-12-12',1,0],['2026-12-25',1,0]])('UNIT-DAYS %s part=%s', async (date,part,expected) => {
    await h.reset();
    const leave = await h.leave(1,{date_start:date,date_end:date,day_part_start:part,day_part_end:part});
    const employee = await h.users.employee.reload_with_leave_details({year:moment.utc('2026-01-01')});
    await employee.reload_with_session_details(); await employee.company.reload_with_bank_holidays();
    expect(leave.get_deducted_days_number({user:employee,leave_type:h.type,year:2026})).toBe(expected);
  });
});
