#!/usr/bin/env node
// Optional same-machine comparison. Keep the host, browser, CSS and fixtures
// fixed. Replace only aurora.js from a reviewed local commit in A samples.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { BASE, chromium, login } from './v3-test-helpers.mjs';
import { waitForStream } from './v3-reading-navigation.mjs';

const [ref] = process.argv.slice(2);
assert.match(ref || '', /^[0-9a-f]{7,40}$/, 'Pass a reviewed local commit hash as the baseline');
const scripts = {
  A: execFileSync('git', ['show', ref + ':theme/aurora.js'], { encoding: 'utf8' }),
  B: readFileSync(new URL('../theme/aurora.js', import.meta.url), 'utf8'),
};

async function sample(context, variant) {
  const page = await context.newPage();
  const errors = [];
  let served = 0;
  try {
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== BASE) return route.abort();
      if (!url.pathname.endsWith('/themes/Aurora/aurora.js')) return route.continue();
      served++;
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: scripts[variant] });
    });
    await page.goto(BASE + '/i/?state=3', { waitUntil: 'networkidle' });
    await waitForStream(page);
    assert.equal(served, 1, 'Expected exactly one Aurora script');
    await page.locator('#stream .flux_header').first().click();
    const art = page.locator('#stream .flux.current.active > article.flux_content');
    await art.locator('.aurora-toc-toggle').waitFor();
    // Exclude the first marking-as-read and the host favicon timer.
    await page.waitForFunction(() => performance.now() >= 1350 &&
      !!document.querySelector('#stream .flux.current.active:not(.not_read)'));
    const readings = await art.evaluate(async article => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const row = article.closest('.flux');
      const repeat = () => row.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
      const result = {};
      for (const count of [4, 400]) {
        const old = article.querySelector('.text');
        const text = old.cloneNode(false);
        text.innerHTML = '<h2 hidden>Hidden</h2><h2> </h2><details><h2>Folded</h2></details>' +
          '<div aria-hidden="true"><h2>Ignored</h2></div><h2 class="invisible-section">Invisible</h2>' +
          '<h2><span hidden>Empty</span></h2>' +
          Array.from({ length: count }, (_, i) => '<h2>Section ' + i + '</h2><p>Paragraph</p>').join('');
        // FreshRSS can reject inline styles parsed from markup.
        text.querySelector('.invisible-section').style.visibility = 'hidden';
        // The first enhancement must see a fresh node, before the observer runs.
        old.replaceWith(text);
        const startUpdate = performance.now();
        repeat();
        result['firstUpdate' + count + 'Ms'] = performance.now() - startUpdate;
        await frame();
        await frame();
        // Open the new article's outline before warming the refresh path.
        // Dozens of synthetic updates can preheat a full heading scan.
        const toggle = article.querySelector('.aurora-toc-toggle');
        const openings = [];
        for (let i = 0; i < 6; i++) {
          await frame();
          const start = performance.now();
          toggle.click();
          const elapsed = performance.now() - start;
          if (i === 0) result['firstOpen' + count + 'Ms'] = elapsed;
          else openings.push(elapsed);
          const buttons = article.querySelectorAll('#aurora-toc button');
          const selected = article.querySelector('#aurora-toc button[aria-current="location"]');
          if (toggle.getAttribute('aria-expanded') !== 'true' || buttons.length !== count ||
              !selected || selected !== document.activeElement || !selected.offsetHeight ||
              [...buttons].some((b, n) => b.textContent !== 'Section ' + n)) {
            throw new Error('Incomplete contents list');
          }
          toggle.click();
        }
        result['open' + count + 'Ms'] = openings.sort((a, b) => a - b)[2];
        await frame();
        await frame();
        for (let i = 0; i < 3; i++) repeat();
        const times = [];
        for (let i = 0; i < 9; i++) {
          const t = performance.now();
          for (let j = 0; j < 10; j++) repeat();
          times.push((performance.now() - t) / 10);
        }
        result['update' + count + 'Ms'] = times.sort((a, b) => a - b)[4];
      }
      // Count actual point queries without altering the timed heading runs.
      let calls = 0;
      const original = document.elementFromPoint;
      document.elementFromPoint = function (...args) {
        calls++;
        return original.apply(this, args);
      };
      try {
        for (let i = 1; i <= 30; i++) {
          article.scrollTop = 121 * i;
          await frame();
        }
        await frame();
        result.scrollHits = calls;
        if (article.querySelector('#aurora-toc')?.hidden !== true) throw new Error('Contents remained open');
        if (article.scrollTop < 3500) throw new Error('Scroll fixture is not long enough');
      } finally {
        delete document.elementFromPoint;
      }
      article.querySelector('.aurora-toc-toggle').click();
      const current = article.querySelector('#aurora-toc button[aria-current="location"]');
      if (!current || current !== document.activeElement || !current.previousElementSibling) {
        throw new Error('Contents failed to focus the current section after scrolling');
      }
      return result;
    });
    assert.deepEqual(errors, []);
    console.log(variant, JSON.stringify(readings, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v));
    return readings;
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.route('**/*', r => new URL(r.request().url()).origin === BASE ? r.continue() : r.abort());
  await login(page);
  await page.close();
  console.log('Chromium', browser.version(), 'A', ref, 'B working tree');
  if (scripts.A === scripts.B) console.log('Identical scripts (A/A stability check)');
  const results = { A: [], B: [] };
  for (const variant of 'ABBABAAB') results[variant].push(await sample(context, variant));
  for (const key of Object.keys(results.A[0])) {
    const median = samples => {
      const v = samples.map(s => s[key]).sort((a, b) => a - b);
      return (v[1] + v[2]) / 2;
    };
    console.log(key, 'median A', median(results.A).toFixed(3), 'B', median(results.B).toFixed(3));
  }
} finally {
  await browser.close();
}
