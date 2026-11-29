import fs from 'node:fs';
import { parse, stringify } from 'yaml';
import { createRequire } from 'node:module';
import { generate } from './generate-api-data.mjs';

const require = createRequire(import.meta.url);
const { createHarness } = require('../../tests/team/helpers/harness.cjs');

const output = 'evidence/runs/generator';
fs.mkdirSync(output, { recursive: true });

let h;

async function main() {
  const before = parse(
    fs.readFileSync('openapi/leave-management.yaml', 'utf8')
  );
  const after = structuredClone(before);

  after.info.version = '1.1.0-exercise';
  after['x-sqe-policy'].remainingAllowance = 2;
  after['x-sqe-policy'].leaveTypeLimit = 11;

  const results = [];
  h = await createHarness();

  for (const [label, spec] of [
    ['before', before],
    ['after', after]
  ]) {
    const generated = generate(spec);

    fs.writeFileSync(`${output}/spec-${label}.yaml`, stringify(spec));
    fs.writeFileSync(
      `${output}/generated-${label}.json`,
      JSON.stringify(generated, null, 2)
    );

    for (const testCase of generated.cases.filter(
      item => item.location === 'policy'
    )) {
      await h.reset();

      if (testCase.field === 'remainingAllowance') {
        await h.department.update({
          allowance: testCase.configuredLimit
        });
      } else {
        await h.sick.update({
          limit: testCase.configuredLimit
        });
      }

      const options =
        testCase.field === 'leaveTypeLimit'
          ? { leave_type: String(h.sick.id) }
          : {};
      const form = h.formForDays(testCase.value, options);
      const cookie = await h.login('employee');

      await h.request(cookie, '/calendar/bookleave/', form);

      const count = await h.db.Leave.count();
      const passed = count === (testCase.valid ? 1 : 0);

      results.push({
        label,
        id: testCase.id,
        field: testCase.field,
        configuredLimit: testCase.configuredLimit,
        value: testCase.value,
        accepted: count === 1,
        expectedAccepted: testCase.valid,
        passed
      });

      if (!passed) {
        throw new Error(
          `Regenerated policy case failed: ${testCase.id} ${label}`
        );
      }
    }
  }

  const first = generate(before);
  const second = generate(after);
  const changes = first.cases
    .map((testCase, index) => ({
      id: testCase.id,
      field: testCase.field,
      before: testCase.value,
      after: second.cases[index].value
    }))
    .filter(testCase => JSON.stringify(testCase.before) !== JSON.stringify(testCase.after));

  fs.writeFileSync(
    `${output}/comparison.json`,
    JSON.stringify(
      {
        changedConstraints: [
          'remainingAllowance: 1 -> 2',
          'leaveTypeLimit: 10 -> 11'
        ],
        changes,
        results,
        implementationChange:
          'Fixture policy values installed in database; server code and checked-in contract unchanged'
      },
      null,
      2
    )
  );

  console.log(
    `Verified ${results.length} generated boundary cases under two policy specifications.`
  );
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await h?.close();
    process.exit(process.exitCode || 0);
  });
