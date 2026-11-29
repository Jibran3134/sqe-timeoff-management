import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const output = path.join(root, 'evidence/runs/mutation/custom');
fs.mkdirSync(output, { recursive: true });

const mutants = [
  {
    id: 'CM01-a',
    operator: 'HalfDayAllowanceTolerance',
    file: 'lib/model/mixin/user/absence_aware.js',
    from: 'days_remaining_in_allowance - deducted_days < 0',
    to: 'days_remaining_in_allowance - deducted_days < -0.5'
  },
  {
    id: 'CM01-b',
    operator: 'HalfDayAllowanceTolerance',
    file: 'lib/model/mixin/user/absence_aware.js',
    from: 'days_remaining_in_allowance - deducted_days < 0',
    to: 'days_remaining_in_allowance - deducted_days < 0.5'
  },
  ...['status_new', 'status_rejected', 'status_canceled'].map(
    (status, index) => ({
      id: `CM02-${index + 1}`,
      operator: 'ForbiddenRevocationSource',
      file: 'lib/model/db/leave.js',
      from: 'allowed: [Leave.status_approved()]',
      to: `allowed: [Leave.status_approved(), Leave.${status}()]`
    })
  )
];

const results = [];

for (const mutant of [{ id: 'CONTROL', operator: 'Original' }, ...mutants]) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sqe-mutant-'));

  try {
    for (const entry of [
      'lib',
      'bin',
      'config',
      'views',
      'public',
      'tests',
      't',
      'scripts',
      'openapi',
      'app.js',
      'package.json',
      'vitest.mutation.config.mjs'
    ]) {
      fs.cpSync(path.join(root, entry), path.join(temp, entry), {
        recursive: true,
        filter: source => !source.includes(path.sep + 'generated' + path.sep)
      });
    }

    fs.symlinkSync(
      path.join(root, 'node_modules'),
      path.join(temp, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );

    if (mutant.file) {
      const file = path.join(temp, mutant.file);
      const source = fs.readFileSync(file, 'utf8');

      if (source.split(mutant.from).length !== 2) {
        throw new Error(
          'Mutation must target exactly one occurrence: ' + mutant.id
        );
      }

      fs.writeFileSync(file, source.replace(mutant.from, mutant.to));
    }

    const run = spawnSync(
      process.execPath,
      [
        path.join(root, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--config',
        'vitest.mutation.config.mjs',
        '--reporter=json',
        '--outputFile=result.json'
      ],
      {
        cwd: temp,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 180000,
        maxBuffer: 20 * 1024 * 1024
      }
    );
    const reportPath = path.join(temp, 'result.json');
    const report = fs.existsSync(reportPath)
      ? JSON.parse(fs.readFileSync(reportPath, 'utf8'))
      : null;
    const status = run.error
      ? 'ERROR'
      : mutant.id === 'CONTROL'
        ? run.status === 0
          ? 'PASS'
          : 'ERROR'
        : report?.numFailedTests > 0
          ? 'KILLED'
          : run.status === 0
            ? 'SURVIVED'
            : 'ERROR';
    const row = {
      ...mutant,
      status,
      exitCode: run.status,
      failedTests: report?.numFailedTests,
      error: run.error?.message
    };

    results.push(row);
    fs.writeFileSync(
      path.join(output, mutant.id + '.json'),
      JSON.stringify({ mutation: row, report }, null, 2)
    );
    fs.writeFileSync(
      path.join(output, mutant.id + '.log'),
      (run.stdout || '') + '\n' + (run.stderr || '')
    );
    console.log(mutant.id + ': ' + status);

    if (mutant.id === 'CONTROL' && status !== 'PASS') {
      throw new Error(
        'Unmutated control must pass before mutation scores are meaningful'
      );
    }
  } finally {
    // Never recurse through the node_modules junction into the real installation.
    const link = path.join(temp, 'node_modules');

    if (fs.existsSync(link)) {
      if (process.platform === 'win32') {
        fs.rmdirSync(link);
      } else {
        fs.unlinkSync(link);
      }
    }

    if (path.dirname(path.resolve(temp)) !== path.resolve(os.tmpdir())) {
      throw new Error('Unexpected mutation cleanup path');
    }

    fs.rmSync(temp, { recursive: true, force: true });
  }
}

fs.writeFileSync(
  path.join(output, 'summary.json'),
  JSON.stringify(
    {
      results,
      score: results.filter(result => result.status === 'KILLED').length /
        mutants.length *
        100
    },
    null,
    2
  )
);

if (results.some(result => ['SURVIVED', 'ERROR'].includes(result.status))) {
  process.exitCode = 1;
}
