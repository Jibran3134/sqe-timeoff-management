import fs from 'node:fs';
import path from 'node:path';

// Include the running server and its extensionless Node entrypoints.
// Database migrations are outside this denominator at the user's explicit request.
export const coverageInclude = ['lib/**/*.js', 'app.js', 'bin/**'];
export const coverageExclude = ['migrations/**'];
const code = /\.(?:[cm]?js|ts|tsx|jsx|py)$/;
const rootConfigs = new Set(['playwright.config.cjs', 'stryker.config.mjs', 'vitest.config.mjs', 'vitest.mutation.config.mjs']);
const categories = {
  migrations: ['database migration (excluded by user)', 'Schema and legacy-data upgrades; explicitly excluded from coverage by user instruction on 28 November 2026. Separate tests do not imply inclusion in the coverage denominator.'],
  public: ['client/static assets', 'Browser scripts and third-party assets; not executed on the server. Application scripts only manipulate forms, dates and notifications; server rules are in lib.'],
  views: ['presentation templates', 'Handlebars templates display results and controls; authorization and state changes are enforced in lib.'],
  config: ['configuration data', 'JSON settings consumed by covered server modules; not executable source.'],
  scss: ['styles', 'Stylesheets; no server business decisions.'],
  scripts: ['assessment/development tooling', 'Synthetic seeding/reset, verification, scanners, generators and packaging; not the production MIS rule implementation.'],
  tests: ['team tests/fixtures', 'Test code, not production business logic.'],
  t: ['upstream tests/fixtures', 'Original compatibility tests; not production business logic or team credit.'],
  performance: ['load-test tooling', 'Synthetic workload definitions; not production business logic.'],
  docs: ['documentation', 'Project records and documentation; not executable production code.'],
  '.github': ['CI configuration', 'Build/quality workflow and templates; not production business logic.'],
};
const skip = new Set(['.git', '.sqe', '.scannerwork', '.stryker-tmp', 'node_modules', 'coverage', 'dist', 'evidence', 'playwright-report', 'test-results', '__pycache__']);
export function auditScope(root = process.cwd()) {
  const rows = [];
  function visit(folder) {
    for (const entry of fs.readdirSync(folder, {withFileTypes:true})) {
      const absolute = path.join(folder, entry.name);
      const relative = path.relative(root, absolute).replaceAll('\\', '/');
      const top = relative.split('/')[0];
      if (skip.has(top) || entry.name === '__pycache__') continue;
      if (entry.isSymbolicLink()) throw new Error('Unreviewed source link: ' + relative);
      if (entry.isDirectory()) { visit(absolute); continue; }
      let included = false, classification, rationale;
      if (relative === 'app.js' || ['lib','bin'].includes(top)) {
        if (code.test(relative) || top === 'bin') {
          if (!relative.endsWith('.js') && !['bin/wwww','bin/wwww_cluster'].includes(relative)) {
            throw new Error('New server source type needs a coverage include: ' + relative);
          }
          included = true;
          classification = top === 'bin' ? 'server entrypoint/command' : relative.startsWith('lib/model/') ? 'business logic and persistence' : 'server application/transport/support';
          rationale = 'Included without business-logic exclusions.';
        } else throw new Error('Unclassified server file: ' + relative);
      } else if (categories[top]) [classification,rationale] = categories[top];
      else if (rootConfigs.has(relative)) { classification='test-tool configuration'; rationale='Runner configuration, not production business logic.'; }
      else if (code.test(relative)) throw new Error('Unclassified executable source: ' + relative);
      else { classification='repository metadata/data'; rationale='Non-executable project metadata or local data.'; }
      rows.push({path:relative, classification, coverageIncluded:included, rationale});
    }
  }
  visit(root);
  return rows.sort((a,b)=>a.path.localeCompare(b.path));
}
export function serverFiles(root=process.cwd()) {
  return auditScope(root).filter(row=>row.coverageIncluded).map(row=>row.path).sort();
}
