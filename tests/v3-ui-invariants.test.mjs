import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './v3-test-helpers.mjs';
import {
  checkNoControlOverlap,
  checkSingleFocusRing,
} from './v3-ui-invariants.mjs';

test('UI invariants catch zero-match, escaped required controls, real overlaps, and double focus rings', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });

    // 1. Zero matching elements MUST fail (previously false-green!)
    await page.setContent('<div id="bar"></div>');
    const emptyRes = await checkNoControlOverlap(page, '#bar', '.btn');
    assert.equal(emptyRes.ok, false);
    assert.equal(emptyRes.checked, 0);

    // 2. Non-overlapping visible controls pass, but missing requiredSelector fails
    await page.setContent(`
      <div id="bar" style="display:flex;gap:8px;">
        <button class="btn a" style="width:40px;height:30px;">A</button>
        <button class="btn b" style="width:40px;height:30px;">B</button>
      </div>
    `);
    const okRes = await checkNoControlOverlap(page, '#bar', '.btn', {
      minCount: 2,
      requiredSelectors: ['.btn.a', '.btn.b'],
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.checked, 2);

    const missingReq = await checkNoControlOverlap(page, '#bar', '.btn', {
      minCount: 2,
      requiredSelectors: ['.btn.a', '.btn.missing'],
    });
    assert.equal(missingReq.ok, false);
    assert.deepEqual(missingReq.missingRequired, ['.btn.missing']);

    const tooFew = await checkNoControlOverlap(page, '#bar', '.btn', { minCount: 3 });
    assert.equal(tooFew.ok, false);

    // 3. Regression: required control wrapped in an extra <span> (escaping :scope > li > a)
    // overlapping a sibling MUST fail missingRequired instead of silently passing!
    await page.setContent(`
      <ul id="footer" style="position:relative;height:36px;list-style:none;margin:0;padding:0;">
        <li class="item mark-previous-as-read" style="position:absolute;left:0;top:0;">
          <span><a style="display:inline-block;width:42px;height:28px;">MPR</a></span>
        </li>
        <li class="item labels" style="position:absolute;left:0;top:0;">
          <div class="dropdown"><a class="dropdown-toggle" style="display:inline-block;width:42px;height:28px;">L</a></div>
        </li>
        <li class="item share" style="position:absolute;left:60px;top:0;">
          <div class="dropdown"><a class="dropdown-toggle" style="display:inline-block;width:42px;height:28px;">S</a></div>
        </li>
        <li class="item read" style="position:absolute;left:120px;top:0;">
          <a style="display:inline-block;width:42px;height:28px;">R</a>
        </li>
      </ul>
    `);
    const escapedRes = await checkNoControlOverlap(
      page,
      '#footer',
      ':scope > li.item > a, :scope > li.item > .dropdown > .dropdown-toggle',
      {
        minCount: 3,
        requiredSelectors: ['.mark-previous-as-read a', 'li.item.labels a.dropdown-toggle', 'li.item.share a.dropdown-toggle'],
      }
    );
    assert.equal(escapedRes.ok, false);
    assert.deepEqual(escapedRes.missingRequired, ['.mark-previous-as-read a']);

    // 4. Real overlapping controls MUST fail
    await page.setContent(`
      <div id="bar" style="position:relative;height:40px;">
        <button class="btn" style="position:absolute;left:0;top:0;width:50px;height:30px;">A</button>
        <button class="btn" style="position:absolute;left:20px;top:0;width:50px;height:30px;">B</button>
      </div>
    `);
    const overlapRes = await checkNoControlOverlap(page, '#bar', '.btn');
    assert.equal(overlapRes.ok, false);
    assert.equal(overlapRes.overlaps.length, 1);

    // 5. Single vs double focus ring
    await page.setContent(`
      <style>
        .stick-good:focus-within { box-shadow: 0 0 0 3px green; }
        .stick-good input:focus { outline: none; box-shadow: none; }
        .stick-bad:focus-within { box-shadow: 0 0 0 3px green; }
        .stick-bad input:focus { outline: none; box-shadow: 0 0 0 2px blue; }
      </style>
      <div class="stick-good"><input id="good" type="text"></div>
      <div class="stick-bad"><input id="bad" type="text"></div>
    `);
    const goodRing = await checkSingleFocusRing(page, '#good');
    assert.equal(goodRing.ok, true);
    assert.equal(goodRing.count, 1);

    const badRing = await checkSingleFocusRing(page, '#bad');
    assert.equal(badRing.ok, false);
    assert.equal(badRing.count, 2);
  } finally {
    await browser.close();
  }
});

test('Desktop #aurora-splitter hides on runtime folded->expanded switch and mounts on expanded->folded switch', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const css = ['00-layers.css', '01-mechanics.css', '02-tokens.css', '03-base-layout.css']
    .map((f) => readFileSync(resolve(root, 'theme', f), 'utf8'))
    .join('\n');
  const js = readFileSync(resolve(root, 'theme', 'aurora.js'), 'utf8');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

    // Case A: boot folded (3-pane) -> switch to expanded -> switch back to folded
    await page.setContent(`
      <!DOCTYPE html>
      <html class="theme_Aurora" lang="zh-CN">
      <head><style>${css}</style></head>
      <body class="normal">
        <div id="global">
          <nav id="aside_feed" class="aside aside_feed"><ul id="sidebar"></ul></nav>
          <nav class="nav_menu"></nav>
          <header class="header"></header>
          <main id="stream" class="hide_posts"><div class="flux"><article class="flux_content">body</article></div></main>
        </div>
      </body>
      </html>
    `);
    await page.addScriptTag({ content: js });

    const foldedState = await page.evaluate(() => {
      const s = document.getElementById('aurora-splitter');
      return {
        is3Pane: document.documentElement.classList.contains('aurora-3pane'),
        display: s ? getComputedStyle(s).display : 'missing',
      };
    });
    assert.equal(foldedState.is3Pane, true);
    assert.equal(foldedState.display, 'block');

    const expandedState = await page.evaluate(async () => {
      document.getElementById('stream').classList.remove('hide_posts');
      await Promise.resolve();
      const s = document.getElementById('aurora-splitter');
      const hit = document.elementFromPoint(560, 300);
      return {
        is3Pane: document.documentElement.classList.contains('aurora-3pane'),
        display: s ? getComputedStyle(s).display : 'missing',
        hitSplitter: hit ? hit.id === 'aurora-splitter' : false,
      };
    });
    assert.equal(expandedState.is3Pane, false);
    assert.equal(expandedState.display, 'none');
    assert.equal(expandedState.hitSplitter, false);

    // Case B: boot expanded (no .hide_posts) -> dynamically enable .hide_posts (e.g. QuickCollapse)
    await page.setContent(`
      <!DOCTYPE html>
      <html class="theme_Aurora" lang="en">
      <head><style>${css}</style></head>
      <body class="normal">
        <div id="global">
          <nav id="aside_feed" class="aside aside_feed"><ul id="sidebar"></ul></nav>
          <nav class="nav_menu"></nav>
          <header class="header"></header>
          <main id="stream"><div class="flux"><article class="flux_content">body</article></div></main>
        </div>
      </body>
      </html>
    `);
    await page.addScriptTag({ content: js });
    assert.equal(await page.evaluate(() => document.getElementById('aurora-splitter')), null);

    const dynamicFolded = await page.evaluate(async () => {
      document.getElementById('stream').classList.add('hide_posts');
      await Promise.resolve();
      const s = document.getElementById('aurora-splitter');
      return {
        is3Pane: document.documentElement.classList.contains('aurora-3pane'),
        display: s ? getComputedStyle(s).display : 'missing',
      };
    });
    assert.equal(dynamicFolded.is3Pane, true);
    assert.equal(dynamicFolded.display, 'block');
  } finally {
    await browser.close();
  }
});
