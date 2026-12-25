#!/usr/bin/env node
/**
 * Aurora v3 — Consolidated Verification Runner
 * Executes the static CSS/JS/token gate followed sequentially by all 4 live
 * FreshRSS 1.31.0 Playwright suites (Batches 1–4, ~30 routes, desktop + mobile).
 *
 * Usage:
 *   V3_TEST_URL=http://127.0.0.1:18082 npm run verify:all
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

const suites = [
  { name: 'Static Gate (17 rules)', script: 'tests/v3-static-check.mjs', live: false },
  { name: 'Batch 1 — Core 3-Pane / Reader / Mobile', script: 'tests/v3-batch1-verify.mjs', live: true },
  { name: 'Batch 2 — Global / Dropdowns / MarkPreviousAsRead / Search / Tags', script: 'tests/v3-batch2-verify.mjs', live: true },
  { name: 'Batch 3 — Configure (x8) / Profile / Subscriptions', script: 'tests/v3-batch3-verify.mjs', live: true },
  { name: 'Batch 4 — Extensions / Stats (x4) / ImportExport / Logs / About / Admin / 404', script: 'tests/v3-batch4-verify.mjs', live: true },
  { name: 'Phone settings and editors', script: 'tests/v3-settings-verify.mjs', live: true },
  { name: 'Perf Gate — 300-Row Hover / 180-Table V2EX / Dark Img / Streaming MO', script: 'tests/v3-perf-bench.mjs', args: ['--ci'], live: true },
  { name: 'Cross-Engine Smoke — Firefox & WebKit', script: 'tests/v3-cross-engine-smoke.mjs', live: true },
];

let totalPassed = 0;
let totalFailed = 0;
const summaries = [];

for (const suite of suites) {
  console.log(`\n=== [${suite.name}] ===`);
  const env = { ...process.env };
  // Avoid clobbering individual batch screenshot dirs if V3_SHOT_DIR wasn't explicitly set
  const res = spawnSync(process.execPath, [join(rootDir, suite.script), ...(suite.args || [])], {
    cwd: rootDir,
    env,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
  });

  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);

  const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
  const m = combined.match(/(\d+)\s+passed,\s+(\d+)\s+failed/);
  const passed = m ? Number(m[1]) : 0;
  const failed = m ? Number(m[2]) : (res.status === 0 ? 0 : 1);

  if (suite.live) {
    totalPassed += passed;
    totalFailed += failed;
  }

  summaries.push({
    name: suite.name,
    ok: res.status === 0 && failed === 0,
    passed: suite.live ? passed : null,
    failed: suite.live ? failed : (res.status === 0 ? 0 : 1),
  });

  if (res.status !== 0 || failed > 0) {
    console.error(`\n[v3-verify-all] FAILED in "${suite.name}" (exit=${res.status})`);
    process.exit(res.status || 1);
  }
}

console.log('\n============================================================');
console.log('Aurora v3 Consolidated Verification Summary');
console.log('============================================================');
for (const s of summaries) {
  const detail = s.passed !== null ? `${s.passed} passed, ${s.failed} failed` : 'PASS';
  console.log(`  [PASS] ${s.name} — ${detail}`);
}
console.log('------------------------------------------------------------');
console.log(`TOTAL LIVE ASSERTIONS: ${totalPassed} passed, ${totalFailed} failed`);
console.log('============================================================\n');
