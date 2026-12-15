import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertSameOrigin, envValueOrDefault, resolveSandboxTarget } from './v3-test-helpers.mjs';
import { ensureExtensionsDir, publishStagedExtensionDir } from './sandbox/sandbox.mjs';

test('resolveSandboxTarget resolves defaults, single PORT, single URL, and normalizes localhost to 127.0.0.1', () => {
  assert.deepEqual(resolveSandboxTarget({}), { port: '18082', baseUrl: 'http://127.0.0.1:18082' });
  assert.deepEqual(resolveSandboxTarget({ V3_TEST_PORT: '18123' }), { port: '18123', baseUrl: 'http://127.0.0.1:18123' });
  assert.deepEqual(resolveSandboxTarget({ V3_TEST_URL: 'http://localhost:18124' }), { port: '18124', baseUrl: 'http://127.0.0.1:18124' });
  assert.deepEqual(
    resolveSandboxTarget({ V3_TEST_PORT: '18125', V3_TEST_URL: 'http://127.0.0.1:18125/' }),
    { port: '18125', baseUrl: 'http://127.0.0.1:18125' }
  );
});

test('resolveSandboxTarget fails closed on conflicting PORT/URL, https, IPv6, port 0, production :8082, and non-loopback', () => {
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_PORT: '18123', V3_TEST_URL: 'http://127.0.0.1:18124' }),
    /Conflicting V3_TEST_PORT/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_URL: 'https://127.0.0.1:18123' }),
    /plain http:/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_URL: 'http://[::1]:18123' }),
    /non-IPv4-loopback/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_URL: 'http://127.0.0.1:0' }),
    /Out-of-range/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_PORT: '8082' }),
    /reserved production port 8082/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_URL: 'http://127.0.0.1:8082' }),
    /reserved production port 8082/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_URL: 'http://rss.example.com:18082' }),
    /non-IPv4-loopback/
  );
  assert.throws(
    () => resolveSandboxTarget({ V3_TEST_PORT: 'not-a-port' }),
    /Invalid V3_TEST_PORT/
  );
});

test('resolveSandboxTarget redacts query tokens and embedded credentials from error messages', () => {
  const secretToken = 'SECRET_API_TOKEN_987654';
  const secretPass = 'SECRET_BASIC_PASS_123456';

  let queryErr = null;
  try {
    resolveSandboxTarget({ V3_TEST_URL: `http://127.0.0.1:18082/i/?token=${secretToken}#frag` });
  } catch (e) {
    queryErr = e;
  }
  assert.ok(queryErr instanceof Error);
  assert.match(queryErr.message, /bare origin without path\/query\/hash/);
  assert.equal(queryErr.message.includes(secretToken), false);

  let credErr = null;
  try {
    resolveSandboxTarget({ V3_TEST_URL: `http://tester:${secretPass}@127.0.0.1:18082` });
  } catch (e) {
    credErr = e;
  }
  assert.ok(credErr instanceof Error);
  assert.match(credErr.message, /must not embed URL credentials/);
  assert.equal(credErr.message.includes(secretPass), false);

  let portPasteErr = null;
  try {
    resolveSandboxTarget({ V3_TEST_PORT: `http://tester:${secretPass}@127.0.0.1:18082/?token=${secretToken}` });
  } catch (e) {
    portPasteErr = e;
  }
  assert.ok(portPasteErr instanceof Error);
  assert.match(portPasteErr.message, /Invalid V3_TEST_PORT/);
  assert.equal(portPasteErr.message.includes(secretPass), false);
  assert.equal(portPasteErr.message.includes(secretToken), false);
});

test('envValueOrDefault preserves literal "0" while falling back on undefined or empty string', () => {
  assert.equal(envValueOrDefault({ V3_TEST_PASS: '0' }, 'V3_TEST_PASS', 'testpass'), '0');
  assert.equal(envValueOrDefault({ V3_TEST_PASS: '' }, 'V3_TEST_PASS', 'testpass'), 'testpass');
  assert.equal(envValueOrDefault({}, 'V3_TEST_PASS', 'testpass'), 'testpass');
});

test('publishStagedExtensionDir reuses already-published extension on concurrent directory rename collision', () => {
  const root = mkdtempSync(join(tmpdir(), 'aurora-mpr-publish-'));
  const required = ['metadata.json', 'extension.php', 'static/script.js', 'static/style.css'];
  const populate = (dir, tag) => {
    mkdirSync(join(dir, 'static'), { recursive: true });
    for (const rel of required) {
      writeFileSync(join(dir, rel), `${tag}:${rel}`, 'utf8');
    }
  };

  try {
    const stage1 = join(root, 'stage-1', 'xExtension-MarkPreviousAsRead');
    const stage2 = join(root, 'stage-2', 'xExtension-MarkPreviousAsRead');
    const target = join(root, 'extensions', 'xExtension-MarkPreviousAsRead');
    mkdirSync(join(root, 'extensions'), { recursive: true });
    populate(stage1, 'first');
    populate(stage2, 'second');

    assert.equal(publishStagedExtensionDir(stage1, target, required), 'published');
    assert.equal(publishStagedExtensionDir(stage2, target, required), 'reused');
    // Mimic sandbox.mjs finally cleanup of stage-2
    rmSync(join(root, 'stage-2'), { recursive: true, force: true });

    for (const rel of required) {
      assert.equal(existsSync(join(target, rel)), true);
      assert.equal(readFileSync(join(target, rel), 'utf8'), `first:${rel}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ensureExtensionsDir reuses readable cache with zero chmod writes and fails closed without mutating unreadable caches or V3_EXTENSIONS_DIR', () => {
  const root = mkdtempSync(join(tmpdir(), 'aurora-mpr-umask-'));
  const required = ['metadata.json', 'extension.php', 'static/script.js', 'static/style.css'];
  try {
    // 1. Valid readable cache (0775/0664 inside a private 0700 parent .cache) is reused
    // purely read-only with zero chmod writes (preserving 0775/0664 and 0700 parent).
    const readableRoot = join(root, 'Review Space', 'readable-cache');
    const readableExt = join(readableRoot, 'extensions');
    const readableMpr = join(readableExt, 'xExtension-MarkPreviousAsRead');
    mkdirSync(join(readableMpr, 'static'), { recursive: true });
    for (const rel of required) {
      const fp = join(readableMpr, rel);
      writeFileSync(fp, rel, 'utf8');
      chmodSync(fp, 0o664);
    }
    chmodSync(join(readableMpr, 'static'), 0o775);
    chmodSync(readableMpr, 0o775);
    chmodSync(readableExt, 0o775);
    chmodSync(readableRoot, 0o700);

    assert.equal(ensureExtensionsDir({ env: {}, cacheRoot: readableRoot }), readableExt);
    assert.equal(statSync(readableRoot).mode & 0o777, 0o700);
    assert.equal(statSync(readableExt).mode & 0o777, 0o775);
    assert.equal(statSync(readableMpr).mode & 0o777, 0o775);
    assert.equal(statSync(join(readableMpr, 'metadata.json')).mode & 0o777, 0o664);

    // 2. Stale 0700/0600 mounted cache tree fails closed with space-safe path notice (no unquoted `rm -rf`)
    const staleRoot = join(root, 'Review Space', 'stale-cache');
    const staleExt = join(staleRoot, 'extensions');
    const staleMpr = join(staleExt, 'xExtension-MarkPreviousAsRead');
    mkdirSync(join(staleMpr, 'static'), { recursive: true });
    for (const rel of required) {
      const fp = join(staleMpr, rel);
      writeFileSync(fp, rel, 'utf8');
      chmodSync(fp, 0o600);
    }
    chmodSync(join(staleMpr, 'static'), 0o700);
    chmodSync(staleMpr, 0o700);
    chmodSync(staleExt, 0o700);
    chmodSync(staleRoot, 0o700);

    let staleErr = null;
    try {
      ensureExtensionsDir({ env: {}, cacheRoot: staleRoot });
    } catch (e) {
      staleErr = e;
    }
    assert.ok(staleErr instanceof Error);
    assert.match(staleErr.message, /lacks world read\/traverse permissions/);
    assert.equal(staleErr.message.includes(JSON.stringify(staleExt)), true);
    assert.equal(staleErr.message.includes('rm -rf'), false);
    assert.equal(statSync(staleExt).mode & 0o777, 0o700);

    // 3. External user-supplied V3_EXTENSIONS_DIR with 0750/0640 must fail closed WITHOUT mutating user modes
    const customExt = join(root, 'custom-ext');
    const customMpr = join(customExt, 'xExtension-MarkPreviousAsRead');
    mkdirSync(join(customMpr, 'static'), { recursive: true });
    for (const rel of required) {
      const fp = join(customMpr, rel);
      writeFileSync(fp, rel, 'utf8');
      chmodSync(fp, 0o640);
    }
    chmodSync(customMpr, 0o750);
    chmodSync(customExt, 0o750);

    assert.throws(
      () => ensureExtensionsDir({ env: { V3_EXTENSIONS_DIR: customExt }, cacheRoot: readableRoot }),
      /dedicated readable copy/
    );
    assert.equal(statSync(customExt).mode & 0o777, 0o750);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('assertSameOrigin accepts matching sandbox origin and fails closed on redirects to another port or host', () => {
  assert.equal(
    assertSameOrigin('http://127.0.0.1:18082/i/?c=auth&a=login', 'http://127.0.0.1:18082', 'login'),
    'http://127.0.0.1:18082'
  );
  assert.throws(
    () => assertSameOrigin('http://127.0.0.1:8082/i/?c=auth&a=login', 'http://127.0.0.1:18082', 'login'),
    /unexpected origin/
  );
  assert.throws(
    () => assertSameOrigin('https://evil.example/login?secret=1', 'http://127.0.0.1:18082', 'login'),
    /unexpected origin/
  );
  assert.throws(
    () => assertSameOrigin('not-a-url', 'http://127.0.0.1:18082', 'login'),
    /invalid target URL/
  );
});

test('sandbox rejects foreign projects and mounts', async () => {
  const { projectFor, assertOwned } = await import('./sandbox/sandbox.mjs');
  const dir = (await import('node:url')).fileURLToPath(new URL('./sandbox', import.meta.url));
  const name = projectFor(dir);
  assert.notEqual(name, projectFor(dir + ' copy'));
  const labels = { 'com.docker.compose.project': name, 'aurora.checkout': dir, 'com.docker.compose.service': 'freshrss' };
  assertOwned(labels);
  assert.throws(() => assertOwned({ ...labels, 'aurora.checkout': 'other' }), /Refusing/);
  assert.throws(() => assertOwned(labels, []), /Refusing/);
});

test('stopped WSL sandbox allows recovery but never a live test or foreign cleanup', async () => {
  const { projectFor, verifyMount } = await import('./sandbox/sandbox.mjs');
  const dir = (await import('node:url')).fileURLToPath(new URL('./sandbox', import.meta.url));
  const name = projectFor(dir);
  const labels = {
    'com.docker.compose.project': name, 'aurora.checkout': dir,
    'com.docker.compose.service': 'freshrss',
    'com.docker.compose.project.config_files': join(dir, 'docker-compose.yml'),
  };
  const mounts = [
    { Destination: '/var/www/FreshRSS/data', Name: name + '_aurora_sandbox_data' },
    { Destination: '/var/www/FreshRSS/p/themes/Aurora', Type: 'bind', RW: false,
      Source: '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/Ubuntu/test' },
  ];
  const noExec = () => assert.fail('must not exec on stopped container');
  verifyMount(labels, mounts, false, false, noExec);
  assert.throws(() => verifyMount(labels, mounts, false, true, noExec), /stopped/);
  assert.throws(() => verifyMount(labels, mounts, true, true, () => 'wrong'), /does not match/);
  labels['com.docker.compose.project.config_files'] = 'other';
  assert.throws(() => verifyMount(labels, mounts, false, false, noExec), /Refusing/);
});
