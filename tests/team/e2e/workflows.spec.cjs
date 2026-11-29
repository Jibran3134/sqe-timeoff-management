const { test, expect } = require('@playwright/test');
const { createHarness } = require('../helpers/harness.cjs');

let h;

test.beforeAll(async () => {
  h = await createHarness();
});

test.afterAll(async () => {
  await h?.close();
});

test.beforeEach(async () => {
  await h.reset();
});

async function login(page, role) {
  await page.goto(h.browserBase + '/login');
  await page.locator('#email_inp').fill(h.users[role].email);
  await page.locator('#pass_inp').fill(h.password);

  await Promise.all([
    page.waitForURL('**/calendar/'),
    page.locator('#submit_login').click()
  ]);
}

async function openForm(page, overrides = {}) {
  await page.locator('[data-target="#book_leave_modal"]').first().click();

  const form = page.locator('#book_leave_modal');
  // Bootstrap moves focus when its opening transition completes. Wait for that
  // event before typing so it cannot interrupt the datepicker input on fast CI.
  await expect(form).toBeFocused();

  const data = h.form(overrides);
  await form.locator('[name="leave_type"]').selectOption(data.leave_type);

  for (const field of ['from_date', 'to_date']) {
    const input = form.locator(`[name="${field}"]`);

    // End delivers a non-navigation keyup so the legacy datepicker parses a
    // complete pasted value. Arrow keys instead change its selected calendar day.
    await input.fill(data[field]);
    await input.press('End');
    await input.press('Tab');
    await expect(input).toHaveValue(data[field]);
  }

  await form.locator('[name="from_date_part"]').selectOption(data.from_date_part);
  await form.locator('[name="to_date_part"]').selectOption(data.to_date_part);
  await form.locator('[name="reason"]').fill(data.reason);

  for (const field of ['from_date', 'to_date']) {
    await expect(form.locator(`[name="${field}"]`)).toHaveValue(data[field]);
  }

  return form;
}

async function submit(page, form) {
  await Promise.all([
    page.waitForNavigation(),
    form.locator('button[type="submit"]').click()
  ]);
}

function actionForm(page, action, id) {
  return page
    .locator(`form[action="/requests/${action}/"]`)
    .filter({
      has: page.locator(`input[name="request"][value="${id}"]`)
    });
}

async function clickAction(page, action, id) {
  const form = actionForm(page, action, id);

  await Promise.all([
    page.waitForNavigation(),
    form.locator('[type="submit"]').click()
  ]);
}

async function persisted(leave, status, count = 1) {
  await leave.reload();
  expect(leave.status).toBe(status);
  expect(await h.db.Leave.count()).toBe(count);
}

test('UC01-M ordinary request, keyboard task and pending persistence', async ({ page }) => {
  await login(page, 'employee');
  await page.locator('[data-target="#book_leave_modal"]').first().click();

  const form = page.locator('#book_leave_modal');
  await expect(form).toBeFocused();

  const fields = [
    '#leave_type',
    '[name="from_date_part"]',
    '#from',
    '[name="to_date_part"]',
    '#to',
    '#leave_reason'
  ];

  await page.keyboard.press('Tab');
  await expect(form.locator('button.close')).toBeFocused();

  for (const selector of fields) {
    await page.keyboard.press('Tab');
    await expect(form.locator(selector)).toBeFocused();

    if (selector === '#from' || selector === '#to') {
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('2026-12-07');
    }

    if (selector === '#leave_reason') {
      await page.keyboard.type('Keyboard synthetic request');
    }
  }

  await page.keyboard.press('Tab');
  await expect(form.locator('button.btn-link')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.locator('button[type="submit"]')).toBeFocused();

  await Promise.all([
    page.waitForNavigation(),
    page.keyboard.press('Enter')
  ]);

  await expect(page.locator('body')).toContainText('New leave request was added');

  const leave = await h.db.Leave.findOne();
  expect(leave.userId).toBe(h.users.employee.id);
  await persisted(leave, 1);
});

test('UC01-A1 non-allowance type preserves vacation capacity', async ({ page }) => {
  await login(page, 'employee');
  await submit(page, await openForm(page, { leave_type: String(h.sick.id) }));

  const leave = await h.db.Leave.findOne();
  expect(leave.leaveTypeId).toBe(h.sick.id);
  await persisted(leave, 1);
  expect(
    leave.get_deducted_days_number({
      user: h.users.employee,
      leave_type: h.sick,
      year: 2026
    })
  ).toBe(0);
  await expect(page.locator('body')).toContainText('New leave request was added');
});

test('UC01-A2 auto approval bypasses supervisor queue', async ({ page }) => {
  await h.users.employee.update({ auto_approve: true });
  await login(page, 'employee');

  await submit(page, await openForm(page));
  await persisted(await h.db.Leave.findOne(), 2);
  await expect(page.locator('body')).toContainText('New leave request was added');
});

test('UC01-E1 allowance rejection explains correction then success', async ({ page }) => {
  await h.department.update({ allowance: 0 });
  await h.users.employee.promise_to_update_adjustment({
    year: 2026,
    adjustment: 0.5
  });
  await login(page, 'employee');

  await submit(page, await openForm(page));
  await expect(page.locator('body'))
    .toContainText('longer than remaining allowance');
  expect(await h.db.Leave.count()).toBe(0);

  // Correct the requested amount to the available half day using the actual form.
  await submit(
    page,
    await openForm(page, {
      from_date_part: '2',
      to_date_part: '2'
    })
  );
  await expect(page.locator('body')).toContainText('New leave request was added');

  const leave = await h.db.Leave.findOne();
  expect(leave.leaveTypeId).toBe(h.type.id);
  expect(leave.day_part_start).toBe(2);
  expect(leave.day_part_end).toBe(2);
  await persisted(leave, 1);
});

test('UC01-E2 overlap rejection preserves original record', async ({ page }) => {
  const leave = await h.leave();

  await login(page, 'employee');
  await submit(page, await openForm(page));

  await expect(page.locator('body')).toContainText('Overlapping');
  await persisted(leave, 1);
});

for (const scenario of [
  {
    id: 'UC02-M',
    state: 1,
    action: 'cancel',
    expected: 5,
    text: 'canceled'
  },
  {
    id: 'UC02-A1',
    state: 2,
    action: 'revoke',
    expected: 4,
    text: 'requested leave to be revoked'
  },
  {
    id: 'UC02-A2',
    state: 2,
    action: 'revoke',
    expected: 3,
    auto: true,
    text: 'requested leave to be revoked'
  },
  {
    id: 'UC02-E1',
    state: 1,
    action: 'cancel',
    expected: 2,
    stale: 2,
    text: 'Failed to cancel'
  },
  {
    id: 'UC02-E2',
    state: 2,
    action: 'revoke',
    expected: 5,
    stale: 5,
    text: 'Failed to revoke'
  }
]) {
  test(`${scenario.id} own-request ${scenario.action}`, async ({ page }) => {
    if (scenario.auto) {
      await h.users.employee.update({ auto_approve: true });
    }

    const leave = await h.leave(scenario.state);
    await login(page, 'employee');
    await page.goto(h.browserBase + '/requests/');

    if (scenario.stale) {
      await leave.update({ status: scenario.stale });
    }

    await clickAction(page, scenario.action, leave.id);
    await expect(page.locator('body')).toContainText(scenario.text);
    await persisted(leave, scenario.expected);
  });
}

for (const action of ['approve', 'reject']) {
  const uc = action === 'approve' ? 'UC03' : 'UC04';
  const normal = action === 'approve' ? 2 : 3;
  const revoke = action === 'approve' ? 3 : 2;

  for (const scenario of [
    { id: 'M', state: 1, expected: normal },
    { id: 'A1', state: 4, expected: revoke },
    {
      id: 'A2',
      state: 1,
      expected: normal,
      role: action === 'approve' ? 'secondary' : 'supervisor',
      multiple: true,
      details: true
    },
    {
      id: 'E1',
      state: 1,
      expected: action === 'approve' ? 5 : 2,
      stale: action === 'approve' ? 5 : 2
    },
    { id: 'E2', state: 1, expected: 1, expired: true }
  ]) {
    test(`${uc}-${scenario.id} supervisor ${action}`, async ({ page, browser }) => {
      const leave = await h.leave(scenario.state);
      let other;

      if (scenario.multiple) {
        other = await h.leave(1, {
          date_start: '2026-12-08',
          date_end: '2026-12-08'
        });
      }

      await login(page, scenario.role || 'supervisor');
      await page.goto(h.browserBase + '/requests/');
      await expect(actionForm(page, action, leave.id)).toBeVisible();

      if (scenario.details) {
        await page.locator(`a[data-leave-id="${leave.id}"]`).first().click();
        await expect(page.locator('.popover')).toBeVisible();
        await page.locator('h1').click();
      }

      if (scenario.stale) {
        await leave.update({ status: scenario.stale });
      }
      if (scenario.expired) {
        await h.db.sequelize.models.Session.destroy({ where: {} });
      }

      await clickAction(page, action, leave.id);

      if (scenario.expired) {
        await expect(page).toHaveURL(/login/);
      } else {
        const message = scenario.stale ? `Failed to ${action}` : 'was processed';
        await expect(page.locator('body')).toContainText(message);
      }

      await persisted(
        leave,
        scenario.expected,
        scenario.multiple ? 2 : 1
      );

      if (other) {
        await other.reload();
        expect(other.status).toBe(1);
      }

      if (!scenario.stale && !scenario.expired) {
        const employeeContext = await browser.newContext();
        const employeePage = await employeeContext.newPage();

        await login(employeePage, 'employee');
        await employeePage.goto(h.browserBase + '/requests/');

        const row = employeePage
          .locator('.leave-request-row')
          .filter({
            has: employeePage.locator(`[data-leave-id="${leave.id}"]`)
          });
        await expect(row).toContainText(
          scenario.expected === 2 ? 'Approved' : 'Rejected'
        );

        await employeeContext.close();
      }
    });
  }
}
