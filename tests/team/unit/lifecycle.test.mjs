import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createHarness } = require('../helpers/harness.cjs');

let h;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h?.close();
});

for (const state of [1, 2, 3, 4, 5]) {
  for (const action of ['approve', 'reject', 'cancel', 'revoke']) {
    const transitions = {
      1: { approve: 2, reject: 3, cancel: 5 },
      2: { revoke: 4 },
      3: {},
      4: { approve: 3, reject: 2 },
      5: {}
    };

    it(`UNIT-STATE ${state} ${action}`, async () => {
      const leave = await h.leave(state);
      const call = () =>
        leave[`promise_to_${action}`]({ by_user: h.users.supervisor });

      if (transitions[state][action] !== undefined) {
        await call();
        await leave.reload();

        expect(leave.status).toBe(transitions[state][action]);
      } else {
        await expect(Promise.resolve().then(call)).rejects.toThrow();
        await leave.reload();

        expect(leave.status).toBe(state);
      }
    });
  }
}

it('UNIT-STATE missing decision actor is rejected', async () => {
  const leave = await h.leave();

  expect(() => leave.promise_to_approve()).toThrow(
    'promise_to_approve has to have by_user parameter'
  );
  expect(() => leave.promise_to_reject()).toThrow(
    'promise_to_reject has to have by_user parameter'
  );
});

it(
  'UNIT-STATE secondary supervisor identity is persisted on approval and rejection',
  async () => {
    for (const action of ['approve', 'reject']) {
      const leave = await h.leave();

      await leave[`promise_to_${action}`]({
        by_user: h.users.secondary
      });
      await leave.reload();

      expect(leave.approverId).toBe(h.users.secondary.id);
    }
  }
);

it('UNIT-STATE stale model cannot overwrite a completed decision', async () => {
  const original = await h.leave();
  const stale = await h.db.Leave.findById(original.id);

  await original.promise_to_approve({ by_user: h.users.supervisor });

  await expect(
    stale.promise_to_reject({ by_user: h.users.supervisor })
  ).rejects.toThrow(/changed/);

  await original.reload();

  expect(original.status).toBe(2);
});

it.each([2, 3, 4, 5])(
  'UNIT-STATE cancellation diagnoses non-pending state %s without changing the record',
  async state => {
    const leave = await h.leave(state);
    expect(() => leave.promise_to_cancel()).toThrow(
      'An attempt to cancel non-new leave request id : ' + leave.id
    );
    await leave.reload();
    expect(leave.status).toBe(state);
  }
);

it('UNIT-STATE transition reports its source-state rejection and leaves the approver intact', async () => {
  const leave = await h.leave(3);
  const approverId = leave.approverId;
  await expect(leave._promise_transition_to({allowed: [1], status: 2}))
    .rejects.toThrow('Leave state does not allow this transition');
  await leave.reload();
  expect(leave.status).toBe(3);
  expect(leave.approverId).toBe(approverId);
});

it('UNIT-LEAVE type name distinguishes absent and loaded association', async () => {
  expect(h.db.Leave.build({ status: 1 }).get_leave_type_name()).toBe('');

  const leave = await h.leave();
  await leave.reloadWithAssociates();

  expect(leave.get_leave_type_name()).toBe('Holiday');
});
