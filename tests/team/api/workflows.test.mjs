import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { createHarness } = require('../helpers/harness.cjs');

let h;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  await h.reset();
});

const generated = JSON.parse(
  fs.readFileSync(
    new URL('../generated/api-cases.json', import.meta.url),
    'utf8'
  )
);
const bodyCases = generated.cases.filter(
  c => c.endpoint === '/calendar/bookleave/' && c.location === 'form'
);

describe('generated submission partitions and boundaries', () => {
  for (const c of bodyCases) {
    it(`${c.id} ${c.field} ${c.partition}`, async () => {
      const cookie = await h.login('employee');
      let value = c.value;

      if (c.field === 'leave_type' && c.partition === 'valid-example') {
        value = h.type.id;
      }
      if (c.field === 'leave_type' && c.technique === 'BVA' && c.value >= 1) {
        value = h.type.id + c.value - 1;
      }

      const form = h.form();
      if (c.omit) {
        delete form[c.field];
      } else {
        form[c.field] = String(value);
      }

      const before = await h.db.Leave.count();
      await h.request(cookie, '/calendar/bookleave/', form);
      const rows = await h.db.Leave.findAll();
      // Schema-valid IDs are additionally resolved against fixture existence.
      const valid =
        c.valid &&
        (c.field !== 'leave_type' ||
          [h.type.id, h.sick.id].includes(Number(value))) &&
        (c.field !== 'user' || c.omit || Number(value) === 0);

      expect(rows.length - before).toBe(valid ? 1 : 0);

      if (valid) {
        expect(rows.at(-1).userId).toBe(h.users.employee.id);
        expect(rows.at(-1).status).toBe(1);
      }
    });
  }
});

describe('cross-workflow approval and rejection', () => {
  it.each([
    ['approve', 2],
    ['reject', 3]
  ])('API-FLOW %s same persisted record', async (action, status) => {
    const employee = await h.login('employee');
    const supervisor = await h.login('supervisor');
    const response = await h.book(employee);

    expect(response.html).toContain('New leave request was added');

    const leave = await h.db.Leave.findOne();
    expect(leave.status).toBe(1);
    expect(leave.userId).toBe(h.users.employee.id);
    expect(leave.leaveTypeId).toBe(h.type.id);
    expect(new Date(leave.date_start).toISOString().slice(0, 10))
      .toBe('2026-12-07');
    expect(new Date(leave.date_end).toISOString().slice(0, 10))
      .toBe('2026-12-07');
    expect(leave.day_part_start).toBe(1);
    expect(leave.day_part_end).toBe(1);
    expect(leave.employee_comment).toBe('Team synthetic request');

    const comment = await h.db.Comment.findOne({
      where: {
        entityId: leave.id,
        entityType: 'LEAVE'
      }
    });
    expect(comment.comment).toBe('Team synthetic request');
    expect(comment.byUserId).toBe(h.users.employee.id);

    const queue = await h.request(supervisor, '/requests/');
    expect(queue.html).toContain(`data-leave-id="${leave.id}"`);

    await h.request(supervisor, `/requests/${action}/`, {
      request: String(leave.id)
    });
    await leave.reload();

    expect(leave.status).toBe(status);
    expect(leave.approverId).toBe(h.users.supervisor.id);
    expect(await h.db.Leave.count()).toBe(1);

    const own = await h.request(employee, '/requests/');
    expect(own.html).toContain(status === 2 ? 'Approved' : 'Rejected');

    await h.request(supervisor, `/requests/${action}/`, {
      request: String(leave.id)
    });
    await leave.reload();

    expect(leave.status).toBe(status);
    expect(await h.db.Leave.count()).toBe(1);
  });

  it.each(['employee', 'outsider'])(
    'API-AUTH %s cannot approve',
    async role => {
      const leave = await h.leave();
      const cookie = await h.login(role);

      await h.request(cookie, '/requests/approve/', {
        request: String(leave.id)
      });
      await leave.reload();

      expect(leave.status).toBe(1);
      expect(await h.db.Leave.count()).toBe(1);
    }
  );

  it('API-AUTH unauthorized actor and nonprocessable state are both rejected', async () => {
    const leave = await h.leave(3);

    await h.request(
      await h.login('outsider'),
      '/requests/approve/',
      { request: String(leave.id) }
    );
    await leave.reload();

    expect(leave.status).toBe(3);
    expect(await h.db.Leave.count()).toBe(1);
  });

  it('API-REPEAT duplicate full-day submission is rejected', async () => {
    const cookie = await h.login('employee');

    await h.book(cookie);
    await h.book(cookie);

    expect(await h.db.Leave.count()).toBe(1);
  });

  it.each([
    { from_date: '2026-12-08', to_date: '2026-12-07' },
    { to_date: '2027-01-01' }
  ])('API-DATE invalid relational range %j', async fields => {
    const response = await h.book(await h.login('employee'), fields);

    expect(response.html).toContain('Failed to create');
    expect(await h.db.Leave.count()).toBe(0);
  });

  it('API-OVERLAP complementary half days coexist; a third conflicts', async () => {
    const cookie = await h.login('employee');

    await h.book(cookie, {
      from_date_part: '2',
      to_date_part: '2'
    });
    await h.book(cookie, {
      from_date_part: '3',
      to_date_part: '3'
    });

    expect(await h.db.Leave.count()).toBe(2);

    await h.book(cookie, {
      from_date_part: '3',
      to_date_part: '3'
    });

    expect(await h.db.Leave.count()).toBe(2);
  });

  it(
    'API-OVERLAP enclosing existing request blocks an inner booking [DEF-003]',
    async () => {
      const existing = await h.leave(2, {
        date_start: '2026-12-07',
        date_end: '2026-12-11'
      });
      const cookie = await h.login('employee');

      await h.book(cookie, {
        from_date: '2026-12-09',
        to_date: '2026-12-09'
      });

      expect(await h.db.Leave.count()).toBe(1);
      await existing.reload();
      expect(existing.status).toBe(2);
    }
  );

  it('API-USER invalid employee index must not silently book for self [DEF-002]', async () => {
    const cookie = await h.login('supervisor');

    await h.book(cookie, { user: '99999' });

    expect(await h.db.Leave.count()).toBe(0);
  });

  it.each([
    [false, false, 1],
    [false, true, 2],
    [true, false, 2],
    [true, true, 2]
  ])('API-AUTO full MCC user=%s type=%s', async (user, type, status) => {
    await h.users.employee.update({ auto_approve: user });
    await h.type.update({ auto_approve: type });
    await h.book(await h.login('employee'));

    expect((await h.db.Leave.findOne()).status).toBe(status);
  });
});

describe('full five-state action table', () => {
  const transitions = {
    1: { approve: 2, reject: 3, cancel: 5 },
    2: { revoke: 4 },
    3: {},
    4: { approve: 3, reject: 2 },
    5: {}
  };

  for (const state of [1, 2, 3, 4, 5]) {
    for (const action of ['approve', 'reject', 'cancel', 'revoke']) {
      it(
        `API-STATE ${state} ${action} -> ${transitions[state][action] ?? state}`,
        async () => {
          const leave = await h.leave(state);
          const role = ['approve', 'reject'].includes(action)
            ? 'supervisor'
            : 'employee';
          const cookie = await h.login(role);

          await h.request(cookie, `/requests/${action}/`, {
            request: String(leave.id)
          });
          await leave.reload();

          expect(leave.status).toBe(transitions[state][action] ?? state);
          expect(await h.db.Leave.count()).toBe(1);
        }
      );
    }
  }
});

describe('generated policy BVA and fixture-installed constraints', () => {
  const policyCases = generated.cases.filter(c => c.location === 'policy');

  for (const c of policyCases) {
    it(`${c.id} ${c.field} ${c.value}`, async () => {
      const cookie = await h.login('employee');

      if (c.field === 'remainingAllowance') {
        await h.department.update({ allowance: c.configuredLimit });
      } else {
        await h.sick.update({ limit: c.configuredLimit });
      }

      const options =
        c.field === 'leaveTypeLimit'
          ? { leave_type: String(h.sick.id) }
          : {};
      const form = h.formForDays(c.value, options);

      await h.request(cookie, '/calendar/bookleave/', form);

      expect(await h.db.Leave.count()).toBe(c.valid ? 1 : 0);
    });
  }
});
