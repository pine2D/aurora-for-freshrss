#!/usr/bin/env node
/**
 * Aurora v3 — Reproducible Isolated FreshRSS 1.31.0 Sandbox Manager.
 *
 * Commands:
 *   node tests/sandbox/sandbox.mjs up      # Start (if needed) & seed idempotently
 *   node tests/sandbox/sandbox.mjs reset   # Tear down sandbox volume & re-seed from scratch
 *   node tests/sandbox/sandbox.mjs down    # Stop & remove sandbox container + volume
 *   node tests/sandbox/sandbox.mjs status  # Print container & HTTP readiness status
 *
 * Environment overrides:
 *   V3_TEST_PORT       (default: 18082, loopback only; refuses production 8082)
 *   V3_TEST_URL        (default: http://127.0.0.1:${V3_TEST_PORT}; fails closed if conflicting with V3_TEST_PORT)
 *   V3_FRESHRSS_IMAGE  (default: auto-detect local 1.31.0 image, else freshrss/freshrss:1.31.0)
 *   V3_EXTENSIONS_DIR  (default: tests/sandbox/.cache/extensions, auto-fetches pinned MarkPreviousAsRead)
 *   V3_TEST_USER       (default: tester)
 *   V3_TEST_PASS       (default: testpass)
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { envValueOrDefault, resolveSandboxTarget } from '../v3-test-helpers.mjs';

const SANDBOX_DIR = dirname(fileURLToPath(import.meta.url));
const COMPOSE_FILE = join(SANDBOX_DIR, 'docker-compose.yml');

export function projectFor(dir) {
  return 'aurora-test-' + createHash('sha256').update(dir).digest('hex').slice(0, 16);
}
const PROJECT_NAME = projectFor(SANDBOX_DIR);
const VOLUME = PROJECT_NAME + '_aurora_sandbox_data';

const THEME = resolve(SANDBOX_DIR, '../../theme');
const WSL = '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/';

export function assertOwned(labels, mounts) {
  const own = labels?.['com.docker.compose.project'] === PROJECT_NAME
    && labels?.['aurora.checkout'] === SANDBOX_DIR;
  if (!own || (mounts && (
    labels['com.docker.compose.service'] !== 'freshrss'
    || !mounts.some(m => m.Destination === '/var/www/FreshRSS/data' && m.Name === VOLUME)
    || !mounts.some(m => m.Destination === '/var/www/FreshRSS/p/themes/Aurora'
      && m.Type === 'bind' && m.RW === false && (m.Source === THEME
        || (m.Source.startsWith(WSL) && labels['com.docker.compose.project.config_files'] === COMPOSE_FILE)))
  ))) throw new Error('Refusing to touch resources belonging to another checkout');
}

export function verifyMount(labels, mounts, running, requireLive, readInode) {
  assertOwned(labels, mounts);
  if (!running) {
    if (requireLive) throw new Error('Sandbox stopped. Run npm run sandbox:up first.');
    return;
  }
  const mount = mounts.find(m => m.Destination === '/var/www/FreshRSS/p/themes/Aurora');
  if (mount.Source.startsWith(WSL) && readInode(mount.Destination) !== String(statSync(THEME).ino)) {
    throw new Error('Sandbox theme mount does not match this checkout');
  }
}

function inspectProject(requireLive = false) {
  const docker = (...args) => run('docker', args, { capture: true }).stdout.trim();
  const filter = 'label=com.docker.compose.project=' + PROJECT_NAME;
  const ids = docker('ps', '-aq', '--filter', filter).split(/\s+/).filter(Boolean);
  for (const id of ids) {
    const labels = JSON.parse(docker('inspect', '-f', '{{json .Config.Labels}}', id));
    assertOwned(labels);
    const mounts = JSON.parse(docker('inspect', '-f', '{{json .Mounts}}', id));
    const running = docker('inspect', '-f', '{{.State.Running}}', id);
    if (!['true', 'false'].includes(running)) throw new Error('Unknown sandbox state');
    verifyMount(labels, mounts, running === 'true', requireLive,
      destination => docker('exec', id, 'stat', '-c', '%i', destination));
  }
  if (docker('volume', 'ls', '-q').split('\n').includes(VOLUME)) {
    assertOwned(JSON.parse(docker('volume', 'inspect', '-f', '{{json .Labels}}', VOLUME)));
  }
  return ids;
}

export function assertRunningSandbox() {
  const ids = inspectProject(true);
  if (ids.length !== 1 || run('docker', ['port', ids[0], '80/tcp'], { capture: true }).stdout.trim() !== '127.0.0.1:' + PORT) {
    throw new Error('No matching sandbox for this checkout and port. Run npm run sandbox:up first.');
  }
  return ids[0];
}

// A real locale changes server-rendered labels and stylesheet URLs. Only
// change the seeded account in the verified container owned by this checkout.
export function setSandboxLanguage(language) {
  const id = assertRunningSandbox();
  run('docker', ['exec', '--user', 'www-data', '-w', '/var/www/FreshRSS', id,
    'php', 'cli/update-user.php', '--user=' + USER, '--language=' + language], { capture: true });
}

async function checkPort(ids) {
  for (const id of ids) {
    const port = run('docker', ['port', id, '80/tcp'], { capture: true, allowFail: true });
    if (port.status === 0 && port.stdout.trim() === '127.0.0.1:' + PORT) return;
  }
  await new Promise((ok, fail) => {
    const server = createServer();
    server.once('error', () => fail(new Error('Port ' + PORT + ' unavailable. Set V3_TEST_PORT to a free port.')));
    server.listen(Number(PORT), '127.0.0.1', () => server.close(ok));
  });
}
const TARGET_FRESHRSS_VERSION = '1.31.0';
const MPR_COMMIT = 'b27c07476e5539717c86052d768f34978d45ec45';
const MPR_TARBALL_URL = `https://github.com/kalvn/freshrss-mark-previous-as-read/archive/${MPR_COMMIT}.tar.gz`;
const MPR_REQUIRED_FILES = [
  'metadata.json',
  'extension.php',
  'static/script.js',
  'static/style.css',
];

const { port: PORT, baseUrl: BASE_URL } = resolveSandboxTarget(process.env);
const USER = envValueOrDefault(process.env, 'V3_TEST_USER', 'tester');
const PASS = envValueOrDefault(process.env, 'V3_TEST_PASS', 'testpass');

function redactArgs(args) {
  return args.map((a) => (/PASS|PASSWORD|TOKEN|SECRET/i.test(a) && a.includes('=')
    ? `${a.slice(0, a.indexOf('=') + 1)}<redacted>`
    : a));
}

function run(bin, args, opts = {}) {
  const res = spawnSync(bin, args, {
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    env: opts.env || process.env,
  });
  if (res.error) throw res.error;
  if (!opts.allowFail && res.status !== 0) {
    const msg = opts.capture ? `\n${res.stderr || res.stdout || ''}` : '';
    throw new Error(`Command failed (${res.status}): ${bin} ${redactArgs(args).join(' ')}${msg}`);
  }
  return res;
}

function ensureWorldReadableTree(targetPath) {
  const lst = lstatSync(targetPath);
  if (lst.isSymbolicLink()) {
    throw new Error(`Refusing to chmod symbolic link inside staged extension archive: "${targetPath}"`);
  }
  if (lst.isDirectory()) {
    chmodSync(targetPath, 0o755);
    for (const entry of readdirSync(targetPath)) {
      ensureWorldReadableTree(join(targetPath, entry));
    }
  } else if (lst.isFile()) {
    chmodSync(targetPath, 0o644);
  }
}

export function assertContainerReadableExtensionTree(
  rootDirs,
  mprDir,
  requiredFiles = MPR_REQUIRED_FILES,
  { remediationHint = 'Provide a dedicated readable directory copy containing xExtension-MarkPreviousAsRead/' } = {}
) {
  const dirsToCheck = [...rootDirs, mprDir, join(mprDir, 'static')];
  for (const d of dirsToCheck) {
    if (!existsSync(d)) continue;
    const mode = statSync(d).mode & 0o777;
    if ((mode & 0o005) !== 0o005) {
      throw new Error(
        `Extension directory "${d}" lacks world read/traverse permissions (mode=${mode.toString(8)}) for container Apache (www-data). ${remediationHint}`
      );
    }
  }
  for (const rel of requiredFiles) {
    const fp = join(mprDir, rel);
    const mode = statSync(fp).mode & 0o777;
    if ((mode & 0o004) !== 0o004) {
      throw new Error(
        `Extension file "${fp}" lacks world read permission (mode=${mode.toString(8)}) for container Apache (www-data). ${remediationHint}`
      );
    }
  }
}

function validateMprDir(mprDir, requiredFiles = MPR_REQUIRED_FILES) {
  return requiredFiles.filter((rel) => !existsSync(join(mprDir, rel)));
}

export function publishStagedExtensionDir(stagedDir, targetDir, requiredFiles = MPR_REQUIRED_FILES) {
  const missing = validateMprDir(stagedDir, requiredFiles);
  if (missing.length > 0) {
    throw new Error(`Extracted extension is incomplete (missing: ${missing.join(', ')})`);
  }
  try {
    renameSync(stagedDir, targetDir);
  } catch (renameErr) {
    // If a concurrent sandbox:up already published a complete extension directory,
    // reuse it safely instead of deleting or corrupting the published cache.
    if (existsSync(targetDir) && validateMprDir(targetDir, requiredFiles).length === 0) {
      return 'reused';
    }
    throw renameErr;
  }
  return 'published';
}

function resolveFreshRssImage() {
  if (process.env.V3_FRESHRSS_IMAGE) {
    return process.env.V3_FRESHRSS_IMAGE;
  }
  // 1. Prefer an already-tagged local freshrss/freshrss:1.31.0 image
  const tagged = run('docker', ['image', 'inspect', `freshrss/freshrss:${TARGET_FRESHRSS_VERSION}`], {
    capture: true,
    allowFail: true,
  });
  if (tagged.status === 0) {
    return `freshrss/freshrss:${TARGET_FRESHRSS_VERSION}`;
  }
  // 2. Reuse any local freshrss/freshrss image whose OCI version label is 1.31.0 (offline-friendly)
  const list = run('docker', ['images', 'freshrss/freshrss', '--format', '{{.ID}}'], {
    capture: true,
    allowFail: true,
  });
  if (list.status === 0) {
    const ids = [...new Set(list.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
    for (const id of ids) {
      const ver = run(
        'docker',
        ['image', 'inspect', id, '--format', '{{index .Config.Labels "org.opencontainers.image.version"}}'],
        { capture: true, allowFail: true }
      );
      if (ver.status === 0 && ver.stdout.trim() === TARGET_FRESHRSS_VERSION) {
        console.log(`[sandbox] Reusing local FreshRSS ${TARGET_FRESHRSS_VERSION} image (${id})`);
        return id;
      }
    }
  }
  // 3. Fall back to pulling pinned FreshRSS 1.31.0
  return `freshrss/freshrss:${TARGET_FRESHRSS_VERSION}`;
}

export function ensureExtensionsDir({
  env = process.env,
  cacheRoot = join(SANDBOX_DIR, '.cache'),
} = {}) {
  if (env.V3_EXTENSIONS_DIR) {
    const customDir = resolve(env.V3_EXTENSIONS_DIR);
    const mprDir = join(customDir, 'xExtension-MarkPreviousAsRead');
    const missing = validateMprDir(mprDir);
    if (missing.length > 0) {
      throw new Error(
        `V3_EXTENSIONS_DIR (${customDir}) is missing required MarkPreviousAsRead files: ${missing.join(', ')}`
      );
    }
    assertContainerReadableExtensionTree([customDir], mprDir, MPR_REQUIRED_FILES, {
      remediationHint:
        'Prepare a dedicated readable copy containing only xExtension-MarkPreviousAsRead/ (0755 dirs, 0644 files) and point V3_EXTENSIONS_DIR to it.',
    });
    return customDir;
  }

  const cacheExtDir = join(cacheRoot, 'extensions');
  const mprDir = join(cacheExtDir, 'xExtension-MarkPreviousAsRead');
  if (existsSync(mprDir)) {
    const missing = validateMprDir(mprDir);
    if (missing.length === 0) {
      // Read-only verification on existing cache hits: never write/chmod an already-valid
      // cache (works on read-only/shared mounts and never traverses symlinks); fail closed
      // with a rebuild instruction if a legacy strict-umask cache lacks read permissions.
      assertContainerReadableExtensionTree([cacheExtDir], mprDir, MPR_REQUIRED_FILES, {
        remediationHint:
          `Remove the stale extension cache directory (${JSON.stringify(cacheExtDir)}) manually, then re-run "npm run sandbox:up" to rebuild it cleanly.`,
      });
      return cacheExtDir;
    }
    // Remove incomplete leftover cache before re-fetching
    rmSync(mprDir, { recursive: true, force: true });
  }

  mkdirSync(cacheExtDir, { recursive: true });
  chmodSync(cacheExtDir, 0o755);
  const stageDir = join(cacheRoot, `.stage-mpr-${process.pid}`);
  const tmpTar = join(cacheRoot, `mpr-${MPR_COMMIT.slice(0, 8)}-${process.pid}.tar.gz`);
  mkdirSync(stageDir, { recursive: true });

  console.log(`[sandbox] Fetching pinned xExtension-MarkPreviousAsRead (${MPR_COMMIT.slice(0, 8)})...`);
  try {
    run('curl', ['-fsSL', '--max-time', '120', '-o', tmpTar, MPR_TARBALL_URL]);
    run('tar', [
      '-xzf',
      tmpTar,
      '-C',
      stageDir,
      '--strip-components=1',
      `freshrss-mark-previous-as-read-${MPR_COMMIT}/xExtension-MarkPreviousAsRead`,
    ]);
    const stagedMpr = join(stageDir, 'xExtension-MarkPreviousAsRead');
    ensureWorldReadableTree(stagedMpr);
    publishStagedExtensionDir(stagedMpr, mprDir);
  } catch (err) {
    throw new Error(
      `Failed to prepare xExtension-MarkPreviousAsRead (${err.message}). ` +
      `Provide an offline copy via V3_EXTENSIONS_DIR=/path/to/extensions.`
    );
  } finally {
    rmSync(tmpTar, { force: true });
    rmSync(stageDir, { recursive: true, force: true });
  }

  return cacheExtDir;
}

function composeEnv() {
  return {
    ...process.env,
    V3_TEST_PORT: PORT,
    V3_TEST_URL: BASE_URL,
    V3_TEST_USER: USER,
    V3_TEST_PASS: PASS,
    V3_EXPECT_FRESHRSS_VERSION: TARGET_FRESHRSS_VERSION,
    V3_FRESHRSS_IMAGE: resolveFreshRssImage(),
    V3_EXTENSIONS_DIR: ensureExtensionsDir(),
  };
}

function compose(args, env, opts = {}) {
  return run('docker', ['compose', '--env-file', '/dev/null', '-p', PROJECT_NAME, '-f', COMPOSE_FILE, ...args], { ...opts, env: { ...env, AURORA_CHECKOUT: SANDBOX_DIR } });
}

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status >= 200 && res.status < 500) return res.status;
    } catch (_) {
      // Container Apache still starting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url} after ${timeoutMs}ms`);
}

async function up({ reset = false } = {}) {
  await checkPort(inspectProject());
  const env = composeEnv();
  if (reset) {
    console.log('[sandbox] Resetting isolated sandbox container & data volume...');
    // Fail closed if teardown itself fails so stale state is never mistaken for a clean reset
    down();
  }

  console.log(`[sandbox] Starting ${PROJECT_NAME} on ${BASE_URL} (image=${env.V3_FRESHRSS_IMAGE})...`);
  compose(['up', '-d'], env);

  assertRunningSandbox();
  await waitForHttp(`${BASE_URL}/i/`);

  console.log('[sandbox] Verifying FreshRSS version & seeding deterministic test corpus...');
  // Pass env var NAMES only (no values in CLI argv so secrets never appear in command logs)
  compose(
    [
      'exec',
      '-T',
      '-e', 'V3_TEST_URL',
      '-e', 'V3_TEST_USER',
      '-e', 'V3_TEST_PASS',
      '-e', 'V3_EXPECT_FRESHRSS_VERSION',
      'freshrss',
      'php',
      '/sandbox/seed.php',
    ],
    env
  );

  // Final smoke probe: login endpoint is up and ready
  const loginRes = await fetch(`${BASE_URL}/i/?c=auth&a=login`);
  const html = await loginRes.text();
  if (loginRes.status !== 200 || !html.includes('loginButton')) {
    throw new Error(`Sandbox smoke probe failed (status=${loginRes.status}, hasLoginButton=${html.includes('loginButton')})`);
  }
  console.log(`[sandbox] READY at ${BASE_URL} (FreshRSS ${TARGET_FRESHRSS_VERSION}, user=${USER}, theme=Aurora, MarkPreviousAsRead=enabled)`);
}

function down() {
  const env = { ...process.env, V3_TEST_PORT: PORT };
  console.log(`[sandbox] Stopping and removing ${PROJECT_NAME} (isolated volume only)...`);
  inspectProject();
  compose(['down', '-v'], env);
}

async function status() {
  const env = { ...process.env, V3_TEST_PORT: PORT };
  compose(['ps'], env);
  try {
    const res = await fetch(`${BASE_URL}/i/?c=auth&a=login`);
    const html = await res.text();
    console.log(`[sandbox] HTTP ${res.status} at ${BASE_URL} (loginReady=${html.includes('loginButton')}, theme_Aurora=${html.includes('theme_Aurora')})`);
  } catch (e) {
    console.log(`[sandbox] Not reachable at ${BASE_URL} (${e.message})`);
  }
}

const isMainModule = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMainModule) {
  const cmd = process.argv[2] || 'status';
  if (cmd === 'up') {
    await up({ reset: process.argv.includes('--reset') });
  } else if (cmd === 'reset') {
    await up({ reset: true });
  } else if (cmd === 'down') {
    down();
  } else if (cmd === 'status') {
    await status();
  } else {
    console.error('Usage: node tests/sandbox/sandbox.mjs <up|reset|down|status>');
    process.exit(1);
  }
}
