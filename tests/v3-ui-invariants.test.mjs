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
