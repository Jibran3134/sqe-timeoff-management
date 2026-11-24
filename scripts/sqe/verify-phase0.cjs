'use strict';

// Run in a fresh clone. This recreates only its synthetic db.sqe.sqlite fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const {spawn, spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
process.chdir(root);
const pkg = require('../../package.json');
const npmCli = process.env.npm_execpath;
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const output = path.join(root, 'evidence/phase0/runs', runId);
const manifest = {runId, startedAt: new Date().toISOString(), timezone: 'Asia/Karachi',
  purpose: 'Phase 0 setup verification; not assignment functional-test credit',
  environment: {node: process.version, platform: os.platform(), release: os.release(),
    architecture: os.arch(), cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length,
    totalMemoryBytes: os.totalmem()}, steps: []};

function git(args) {
  const result = spawnSync('git', args, {cwd: root, encoding: 'utf8', windowsHide: true});
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'git ' + args.join(' '));
  return result.stdout.trim();
}

function run(name, args) {
  const startedAt = new Date().toISOString();
  const result = spawnSync(process.execPath, [npmCli, ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 600000,
    maxBuffer: 20 * 1024 * 1024
  });
  const log = name + '.log';
  fs.writeFileSync(path.join(output, log),
    'STDOUT\n' + (result.stdout || '') + '\nSTDERR\n' + (result.stderr || ''));
  manifest.steps.push({name, command: 'npm ' + args.join(' '), startedAt,
    endedAt: new Date().toISOString(), exitCode: result.status, signal: result.signal,
    error: result.error?.message, log});
  console.log(name + ': exit ' + result.status);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, name + ' failed; inspect ' + path.join(output, log));
}

async function verifyStartup() {
  assert.equal(pkg.scripts.start, 'node bin/wwww', 'Verify the real npm start entrypoint');
  const port = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const value = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(value));
    });
  });
  const startedAt = new Date().toISOString();
  const server = spawn(process.execPath, ['bin/wwww'], {
    cwd: root, env: {...process.env, PORT: String(port)}, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const stdout = [], stderr = [];
  server.stdout.on('data', chunk => stdout.push(chunk));
  server.stderr.on('data', chunk => stderr.push(chunk));
  let launchError;
  server.on('error', error => {launchError = error;});
  const exited = new Promise(resolve => server.once('close', (code, signal) => resolve({code, signal})));
  let passed = false;
  try {
    const base = 'http://127.0.0.1:' + port;
    let login;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (launchError) throw launchError;
      if (server.exitCode !== null) throw new Error('Application exited before becoming ready');
      try {
        login = await fetch(base + '/login', {signal: AbortSignal.timeout(1000)});
        break;
      } catch {
        await new Promise(resolve => setTimeout(resolve, 200));
      }
    }
    assert(login, 'Application must become ready within 20 seconds');
    assert.equal(login.status, 200);
    assert((await login.text()).includes('id="submit_login"'), 'Real login form must render');
    const response = await fetch(base + '/login', {
      method: 'POST', body: new URLSearchParams({username: 'employee@sqe.test', password: 'SQE-Demo-2026!'}),
      redirect: 'manual', signal: AbortSignal.timeout(5000)
    });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/');
    const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    assert(cookie, 'Login must establish a session');
    const calendar = await fetch(base + '/calendar/', {
      headers: {cookie}, redirect: 'manual', signal: AbortSignal.timeout(5000)
    });
    assert.equal(calendar.status, 200);
    assert((await calendar.text()).includes('Calendar'), 'Authenticated calendar must render');
    passed = true;
  } finally {
    if (server.exitCode === null && !launchError) server.kill();
    const termination = await exited;
    fs.writeFileSync(path.join(output, 'startup.log'),
      'STDOUT\n' + Buffer.concat(stdout).toString() + '\nSTDERR\n' + Buffer.concat(stderr).toString());
    manifest.steps.push({name: 'startup', command: 'node bin/wwww (exact npm start entrypoint)',
      startedAt, endedAt: new Date().toISOString(), port, passed,
      shutdown: 'Owned child terminated after HTTP assertions', termination, log: 'startup.log'});
  }
}

async function main() {
  assert(npmCli && fs.existsSync(npmCli), 'Invoke with npm run verify:phase0');
  assert.equal(process.versions.node, pkg.engines.node);
  assert(!process.env.NODE_ENV || process.env.NODE_ENV === 'development', 'Development environment required');
  assert(!/assessment-runtime[\\/]preload/.test(process.env.NODE_OPTIONS || ''), 'Assessment adapter must not be used');
  require('../demo-db.cjs').assertDemoEnvironment();
  manifest.sourceCommit = git(['rev-parse', 'HEAD']);
  manifest.initialGitStatus = git(['status', '--porcelain']);
  assert.equal(manifest.initialGitStatus, '', 'Start from a clean fresh checkout');
  git(['merge-base', '--is-ancestor', '5b1c1be08038e606bdd6ac5337c937847af1aa11', 'HEAD']);
  fs.mkdirSync(output, {recursive: true});
  run('versions', ['--version']);
  assert.equal(fs.readFileSync(path.join(output, 'versions.log'), 'utf8').split('\n')[1].trim(), pkg.engines.npm);
  run('install', ['ci', '--offline=false', '--no-audit', '--no-fund']);
  run('seed-first', ['run', 'db:seed']);
  run('seed-repeat', ['run', 'db:seed']);
  run('setup', ['run', 'test:setup']);
  run('upstream-units', ['run', 'test:upstream']);
  // Compile to ignored generated output so the checked-in CSS remains unchanged.
  const sass = spawnSync(process.execPath, [path.join(root, 'node_modules/sass/sass.js'),
    '--no-source-map', 'scss/main.scss', path.join(output, 'style-check.css')],
    {cwd: root, encoding: 'utf8', windowsHide: true});
  fs.writeFileSync(path.join(output, 'sass.log'), 'STDOUT\n' + (sass.stdout || '') + '\nSTDERR\n' + (sass.stderr || ''));
  manifest.steps.push({name: 'sass', command: 'node node_modules/sass/sass.js --no-source-map scss/main.scss <run>/style-check.css',
    exitCode: sass.status, log: 'sass.log'});
  if (sass.error) throw sass.error;
  assert.equal(sass.status, 0);
  await verifyStartup();
  run('reset-after-startup', ['run', 'db:reset']);
  run('seed-after-reset', ['run', 'db:seed']);
  manifest.finalGitStatus = git(['status', '--porcelain']);
  assert.equal(manifest.finalGitStatus, '', 'Setup must not modify tracked source or create unignored files');
  manifest.status = 'PASS';
}

main().catch(error => {
  manifest.status = 'FAIL'; manifest.error = error.stack; process.exitCode = 1;
  console.error(error.message);
}).finally(() => {
  fs.mkdirSync(output, {recursive: true});
  manifest.endedAt = new Date().toISOString();
  manifest.files = fs.readdirSync(output).filter(file => file !== 'manifest.json').map(file => ({file,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(output, file))).digest('hex')}));
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Evidence: ' + path.join(output, 'manifest.json'));
});
