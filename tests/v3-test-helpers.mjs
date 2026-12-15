/**
 * Aurora v3 — Shared Playwright Test Harness & Sandbox Target Helpers.
 * Centralizes isolated loopback URL/port validation (fail-closed against
 * production :8082 or non-loopback hosts), reporting, login, and reauth across
 * tests/sandbox/sandbox.mjs and tests/v3-batch1..4-verify.mjs.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const DEFAULT_PORT = '18082';
const RESERVED_PRODUCTION_PORT = '8082';
const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

function parseValidSandboxPort(raw, sourceLabel) {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid ${sourceLabel} (expected integer port 1..65535)`);
  }
  const n = Number(raw);
  if (n < 1 || n > 65535) {
    throw new Error(`Out-of-range ${sourceLabel}="${n}" (expected 1..65535)`);
  }
  if (String(n) === RESERVED_PRODUCTION_PORT) {
    throw new Error(`Refusing to target reserved production port ${RESERVED_PRODUCTION_PORT} via ${sourceLabel}`);
  }
  return String(n);
}

export function envValueOrDefault(env, key, fallback) {
  const v = env ? env[key] : undefined;
  return v !== undefined && v !== '' ? String(v) : fallback;
}

/**
 * Resolves and validates the isolated sandbox target from V3_TEST_PORT / V3_TEST_URL.
 * Normalizes `localhost` to `127.0.0.1` so Compose (`127.0.0.1:PORT`) and HTTP/Playwright
 * always target the exact same IPv4 HTTP endpoint. Never echoes raw URL query/credentials
 * in thrown errors so accidental tokens never leak into terminal or CI logs.
 */
export function resolveSandboxTarget(env = process.env) {
  const rawPort = (env.V3_TEST_PORT || '').trim();
  const rawUrl = (env.V3_TEST_URL || '').trim();

  const parsedPort = rawPort ? parseValidSandboxPort(rawPort, 'V3_TEST_PORT') : null;

  let urlPort = null;
  if (rawUrl) {
    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch (_) {
      throw new Error('Invalid V3_TEST_URL (expected bare http://127.0.0.1:<port> origin)');
    }
    if (parsedUrl.protocol !== 'http:') {
      throw new Error(`Unsupported protocol "${parsedUrl.protocol}" in V3_TEST_URL (sandbox Compose only serves plain http:)`);
    }
    if (parsedUrl.username || parsedUrl.password) {
      throw new Error('V3_TEST_URL must not embed URL credentials; use V3_TEST_USER and V3_TEST_PASS instead');
    }
    if (!ALLOWED_LOOPBACK_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
      throw new Error(`Refusing non-IPv4-loopback host "${parsedUrl.hostname}" in V3_TEST_URL (sandbox Compose binds 127.0.0.1 only)`);
    }
    if ((parsedUrl.pathname && parsedUrl.pathname !== '/') || parsedUrl.search || parsedUrl.hash) {
      throw new Error('V3_TEST_URL must be a bare origin without path/query/hash (e.g. http://127.0.0.1:18082)');
    }
    urlPort = parseValidSandboxPort(parsedUrl.port || '80', 'V3_TEST_URL');
  }

  if (parsedPort && urlPort && parsedPort !== urlPort) {
    throw new Error(
      `Conflicting V3_TEST_PORT (${parsedPort}) and V3_TEST_URL (port ${urlPort}); set only one or make them match`
    );
  }

  const port = parsedPort || urlPort || DEFAULT_PORT;
  const baseUrl = `http://127.0.0.1:${port}`;
  return { port, baseUrl };
}

const resolvedTarget = resolveSandboxTarget(process.env);
export const PORT = resolvedTarget.port;
export const BASE = resolvedTarget.baseUrl;
export const USER = envValueOrDefault(process.env, 'V3_TEST_USER', 'tester');
export const PASS = envValueOrDefault(process.env, 'V3_TEST_PASS', 'testpass');

let cachedChromium = null;
export function getChromium() {
  if (!cachedChromium) {
    const require = createRequire(import.meta.url);
    cachedChromium = require('@playwright/test').chromium;
  }
  return cachedChromium;
}

// Keep direct `chromium` export for existing batch scripts while still allowing
// non-Playwright callers (e.g. sandbox.mjs) to import resolveSandboxTarget cleanly.
export const chromium = {
  launch: (...args) => getChromium().launch(...args),
};

export function getOutDir(defaultDir) {
  const dir = process.env.V3_SHOT_DIR ? process.env.V3_SHOT_DIR + '/' + defaultDir.split('/').pop() : defaultDir;
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function createReporter(batchLabel) {
  const passes = [];
  const failures = [];

  function check(name, cond, detail = '') {
    if (cond) {
      passes.push({ name, detail });
      console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`);
    } else {
      failures.push({ name, detail });
      console.error(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
    }
  }

  function finish() {
    console.log(`\n=== ${batchLabel} SUMMARY: ${passes.length} passed, ${failures.length} failed ===`);
    if (failures.length > 0) process.exitCode = 1;
  }

  return { check, finish, passes, failures };
}

export function assertSameOrigin(actualUrl, expectedBaseUrl, contextLabel = 'navigation') {
  let actual;
  let expected;
  try {
    actual = new URL(actualUrl);
  } catch (_) {
    throw new Error(`Refusing ${contextLabel}: invalid target URL`);
  }
  try {
    expected = new URL(expectedBaseUrl);
  } catch (_) {
    throw new Error(`Refusing ${contextLabel}: invalid expected base URL`);
  }
  if (actual.origin !== expected.origin) {
    throw new Error(
      `Refusing ${contextLabel}: redirected or targeting unexpected origin "${actual.origin}" (expected "${expected.origin}")`
    );
  }
  return actual.origin;
}

export async function login(page, { baseUrl = BASE, username = USER, password = PASS } = {}) {
  const { assertRunningSandbox } = await import('./sandbox/sandbox.mjs');
  assertSameOrigin(baseUrl, BASE, 'sandbox target');
  assertRunningSandbox();
  await page.goto(`${baseUrl}/i/?c=auth&a=login`, { waitUntil: 'networkidle' });
  assertSameOrigin(page.url(), baseUrl, 'login navigation');
  if (!page.url().includes('login')) return;
  const formAction = await page.evaluate(() => {
    const btn = document.querySelector('#loginButton');
    const form = btn?.closest('form') || document.querySelector('form');
    return form ? new URL(form.getAttribute('action') || window.location.href, window.location.href).href : window.location.href;
  });
  assertSameOrigin(formAction, baseUrl, 'login form submission');
  await page.locator('input[name=username]').fill(username);
  await page.locator('input#passwordPlain').fill(password);
  await page.waitForFunction(() => {
    const b = document.querySelector('#loginButton');
    return b && !b.disabled;
  }, undefined, { timeout: 10000 });
  await Promise.all([
    page.waitForURL((u) => !u.toString().includes('login'), { timeout: 15000 }),
    page.locator('#loginButton').click(),
  ]);
  assertSameOrigin(page.url(), baseUrl, 'post-login navigation');
}

export async function handleReauthIfNeeded(page, { baseUrl = BASE, password = PASS } = {}) {
  assertSameOrigin(page.url(), baseUrl, 'reauth page');
  if (!page.url().includes('reauth')) return;
  const formAction = await page.evaluate(() => {
    const form = document.querySelector('main.prompt form') || document.querySelector('form');
    return form ? new URL(form.getAttribute('action') || window.location.href, window.location.href).href : window.location.href;
  });
  assertSameOrigin(formAction, baseUrl, 'reauth form submission');
  await page.locator('input#passwordPlain').fill(password);
  await page.waitForFunction(() => {
    const b = document.querySelector('main.prompt button[type="submit"]');
    return b && !b.disabled;
  }, undefined, { timeout: 10000 });
  await Promise.all([
    page.waitForURL((u) => !u.toString().includes('reauth'), { timeout: 15000 }),
    page.locator('main.prompt button[type="submit"]').click(),
  ]);
  assertSameOrigin(page.url(), baseUrl, 'post-reauth navigation');
}
