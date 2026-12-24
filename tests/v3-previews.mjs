#!/usr/bin/env node
// Recreate the public previews in a separate, disposable English sandbox.
// Keep the Chinese regression data, installed theme and tracked images intact.
import { resolveSandboxTarget } from './v3-test-helpers.mjs';
import { ensureExtensionsDir } from './sandbox/sandbox.mjs';
import { cpSync, mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const { port, baseUrl } = resolveSandboxTarget({ V3_TEST_PORT: process.env.V3_PREVIEW_PORT || '18083' });
process.env.V3_TEST_PORT = port;
process.env.V3_TEST_URL = baseUrl;
process.env.V3_EXTENSIONS_DIR = ensureExtensionsDir();
const out = join(root, 'tests/_artifacts');
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(out, 'preview-sandbox-'));
const shots = mkdtempSync(join(tmp, 'previews-'));
const data = join(tmp, 'tests/sandbox');
// Finish the current step and run teardown on an ordinary interruption.
// A hard stop can leave this one project behind. Print its exact path up front.
console.log('Temporary preview project:', tmp);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { process.exitCode = signal === 'SIGINT' ? 130 : 143; });
}

const sandbox = cmd => execFileSync(process.execPath, [join(data, 'sandbox.mjs'), cmd], { cwd: tmp });
async function capture() {
  const { BASE, chromium, login } = await import(pathToFileURL(join(tmp, 'tests/v3-test-helpers.mjs')));
  const browser = await chromium.launch({ headless: true, handleSIGINT: false, handleSIGTERM: false });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'light' });
    await page.route('**/*', r => new URL(r.request().url()).origin === BASE ? r.continue() : r.abort());
    await login(page);
    const go = async () => {
      await page.goto(BASE + '/i/?state=3', { waitUntil: 'networkidle' });
      await page.waitForFunction(() => typeof document.getElementById('stream')?.onmouseup === 'function');
      assert.match(await page.locator('html').getAttribute('lang'), /^en/);
    };
    const open = async () => {
      await page.locator('#stream .flux_header').first().click();
      await page.locator('.flux.current.active article h1.title').first().waitFor();
      await page.waitForFunction(() => document.querySelector('.flux.current.active:not(.not_read) .text'));
    };
    const shoot = async name => {
      if (process.exitCode) throw new Error('Preview interrupted');
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
      return page.screenshot({ path: join(shots, 'v3-' + name + '.png'), animations: 'disabled' });
    };
    await go();
    await open();
    const light = await shoot('desktop-light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shoot('desktop-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 375, height: 812 });
    await go();
    await shoot('mobile-375');
    await open();
    await page.locator('.aurora-back-list').waitFor();
    await shoot('mobile-article');
    const preview = await page.evaluate(async bytes => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + bytes;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 300;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, 480, 300);
      return canvas.toDataURL().split(',')[1];
    }, light.toString('base64'));
    writeFileSync(join(shots, 'original.png'), Buffer.from(preview, 'base64'));
  } finally {
    await browser.close();
  }
}

let keepSandbox = false;
try {
  for (const rel of ['theme', 'tests/v3-test-helpers.mjs', 'tests/sandbox/fixtures', 'tests/sandbox/docker-compose.yml',
    'tests/sandbox/seed.php', 'tests/sandbox/sandbox.mjs']) {
    cpSync(join(root, rel), join(tmp, rel), { recursive: true });
  }
  cpSync(join(root, 'tests/preview.json'), join(data, 'fixtures/preview.json'));
  let failure;
  try {
    sandbox('up');
    if (process.exitCode) throw new Error('Preview interrupted');
    await capture();
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      sandbox('down');
    } catch (error) {
      keepSandbox = true;
      console.error('Could not remove the preview sandbox. Retained its Compose files in', tmp);
      if (failure) throw new AggregateError([failure, error], 'Preview and teardown both failed');
      throw error;
    }
  }
  // Only complete runs leave a directory of publishable screenshots.
  if (process.exitCode) throw new Error('Preview interrupted');
  const complete = join(out, basename(shots));
  renameSync(shots, complete);
  console.log(complete);
} finally {
  if (!keepSandbox) rmSync(tmp, { recursive: true, force: true });
}
