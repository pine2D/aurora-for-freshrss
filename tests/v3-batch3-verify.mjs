#!/usr/bin/env node
/**
 * Aurora v3 — Batch 3 Real-FreshRSS 1.31.0 Verification & Screenshot Suite.
 * Covers all 8 configure/* routes, user/profile, subscription/index, subscription/add,
 * category/update (div.post), feed/update (#slider), and 375px mobile settings drawer.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  chromium,
  createReporter,
  getOutDir,
  login,
} from './v3-test-helpers.mjs';
import { contrastRatio } from './v3-static-check.mjs';
import { checkSeededReading } from './v3-reading-actions.mjs';
import { checkGallery, checkGalleryTouch } from './v3-lightbox.mjs';
import {
  checkRowVerticalAlignment,
  checkSingleFocusRing,
} from './v3-ui-invariants.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..');

const OUT = getOutDir('tests/.shots/b3');
const { check, finish } = createReporter('BATCH 3');

async function main() {
  const browser = await chromium.launch();
  try {
    // =========================================================================
    // 1. Desktop 1440x900 — All 8 configure/* pages + user/profile
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await login(page);
    await page.emulateMedia({ colorScheme: 'light' });

    const configRoutes = [
      ['display', `${BASE}/i/?c=configure&a=display`],
      ['reading', `${BASE}/i/?c=configure&a=reading`],
      ['archiving', `${BASE}/i/?c=configure&a=archiving`],
      ['integration', `${BASE}/i/?c=configure&a=integration`],
      ['shortcut', `${BASE}/i/?c=configure&a=shortcut`],
      ['queries', `${BASE}/i/?c=configure&a=queries`],
      ['privacy', `${BASE}/i/?c=configure&a=privacy`],
      ['system', `${BASE}/i/?c=configure&a=system`],
    ];

    for (const [slug, url] of configRoutes) {
      await page.goto(url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(120);
      const ov = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        mobileNav: getComputedStyle(document.querySelector('nav.nav_menu.nav_mobile') || document.body).display,
        hasH1: !!document.querySelector('main.post h1, div.post h1'),
      }));
      check(`configure/${slug} desktop zero overflow & hidden nav_mobile`,
        ov.overflowX <= 0 && ov.mobileNav === 'none' && ov.hasH1,
        JSON.stringify(ov));

      if (slug === 'display') {
        const disp = await page.evaluate(() => {
          const picked = document.querySelector('.theme-preview-list .preview-container.picked');
          const thumb = picked?.querySelector('.preview img');
          const unpickedVis = [...document.querySelectorAll('.theme-preview-list .preview-container:not(.picked)')]
            .some((el) => getComputedStyle(el).display !== 'none');
          const tbl = document.querySelector('table.config-articleicons');
          const pickedText = picked?.textContent || '';
          return {
            pickedOk: !!(picked && picked.getBoundingClientRect().height > 60),
            thumbLoaded: !!(thumb && thumb.complete && thumb.naturalWidth === 480 && thumb.naturalHeight === 300),
            thumbSize: thumb ? `${thumb.naturalWidth}x${thumb.naturalHeight}` : 'missing',
            unpickedHidden: !unpickedVis,
            tableOk: !!(tbl && tbl.getBoundingClientRect().width > 200),
            authorClean: pickedText.includes('pine2D'),
          };
        });
        check('configure/display theme preview card (author pine2D), thumbnail & icons table clean',
          disp.pickedOk && disp.thumbLoaded && disp.unpickedHidden && disp.tableOk && disp.authorClean,
          JSON.stringify(disp));
        await page.screenshot({ path: join(OUT, 'configure-display-1440-light.png') });
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(100);
        await page.screenshot({ path: join(OUT, 'configure-display-1440-dark.png') });
        await page.emulateMedia({ colorScheme: 'light' });
      }

      if (slug === 'reading') {
        await page.screenshot({ path: join(OUT, 'configure-reading-1440-light.png') });
      }

      if (slug === 'integration') {
        const intRing = await checkSingleFocusRing(page, '.group-controls .stick select');
        check('configure/integration .stick select draws single outer focus ring', intRing.ok, JSON.stringify(intRing));
        // Verify modern CSS base-select progressive enhancement & capture open picker closeup
        const baseSelectInfo = await page.evaluate(() => {
          const sel = document.querySelector('.group-controls .stick select');
          return {
            supported: CSS.supports('appearance', 'base-select'),
            computed: sel ? getComputedStyle(sel).appearance : '',
          };
        });
        check('configure/integration single-select uses base-select when supported',
          !baseSelectInfo.supported || baseSelectInfo.computed === 'base-select',
          JSON.stringify(baseSelectInfo));
        const pickerNormal = await page.evaluate(() => {
          const sel = document.querySelector('.group-controls .stick select');
          if (!sel || !CSS.supports('appearance', 'base-select')) return { supported: false, raw: '', durations: [] };
          const raw = getComputedStyle(sel, '::picker-icon').transitionDuration || '';
          const durations = raw ? raw.split(',').map((s) => parseFloat(s.trim())) : [];
          return { supported: true, raw, durations };
        });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const pickerReduce = await page.evaluate(() => {
          const sel = document.querySelector('.group-controls .stick select');
          if (!sel || !CSS.supports('appearance', 'base-select')) return { supported: false, raw: '', durations: [] };
          const raw = getComputedStyle(sel, '::picker-icon').transitionDuration || '';
          const durations = raw ? raw.split(',').map((s) => parseFloat(s.trim())) : [];
          return { supported: true, raw, durations };
        });
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        check('prefers-reduced-motion zeroes ::picker-icon transition duration',
          !pickerReduce.supported || (
            pickerNormal.durations.length > 0 && pickerNormal.durations.some((d) => Number.isFinite(d) && d > 0.05) &&
            pickerReduce.durations.length > 0 && pickerReduce.durations.every((d) => Number.isFinite(d) && d <= 0.001)
          ),
          JSON.stringify({ pickerNormal, pickerReduce }));
        const selLoc = page.locator('.group-controls .stick select').first();
        await selLoc.scrollIntoViewIfNeeded();
        await selLoc.click();
        await page.waitForTimeout(180);
        const selBox = await selLoc.boundingBox();
        if (selBox) {
          await page.screenshot({
            path: join(OUT, 'closeup-select-open.png'),
            clip: {
              x: Math.max(0, selBox.x - 24),
              y: Math.max(0, selBox.y - 40),
              width: Math.min(600, selBox.width + 120),
              height: Math.min(460, 900 - Math.max(0, selBox.y - 40)),
            },
          });
        }
        await page.keyboard.press('Escape');
        await page.evaluate(() => document.activeElement?.blur());
        await page.screenshot({ path: join(OUT, 'configure-integration-1440-light.png') });
      }

      if (slug === 'shortcut') {
        const keyW = await page.locator('input[list="keys"]').first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
        check('configure/shortcut keycap input compact width (<=140px)', keyW > 60 && keyW <= 140, `w=${keyW}`);
        await page.screenshot({ path: join(OUT, 'configure-shortcut-1440-light.png') });
      }

      if (slug === 'queries') {
        const qBox = await page.evaluate(() => {
          const b = document.querySelector('form.draggableList .box');
          return b ? { w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) } : null;
        });
        check('configure/queries draggable query card un-squished (w>=260px)', !!(qBox && qBox.w >= 260), JSON.stringify(qBox));
        await page.screenshot({ path: join(OUT, 'configure-queries-1440-light.png') });
      }

      if (slug === 'system') {
        await page.screenshot({ path: join(OUT, 'configure-system-1440-light.png') });
      }
    }

    // 1B. user/profile + expand Change Password <details> + .stick single focus ring & alignment
    await page.goto(`${BASE}/i/?c=user&a=profile`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(120);
    const profOv = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('user/profile desktop zero horizontal overflow', profOv <= 0, `overflowX=${profOv}`);

    await page.locator('main.post details > summary').first().click();
    await page.waitForTimeout(150);
    const pwRing = await checkSingleFocusRing(page, 'main.post details[open] .group-controls .stick input[type="password"]');
    check('user/profile .stick password draws single outer focus ring', pwRing.ok, JSON.stringify(pwRing));
    const pwAlign = await checkRowVerticalAlignment(page, {
      rowSelector: 'main.post details[open] .group-controls .stick:has(input[type="password"])',
      childSelectors: ['input[type="password"]', 'button.toggle-password'],
      maxDeltaPx: 1.2,
    });
    check('user/profile .stick password & toggle button aligned (<=1.2px)', pwAlign.ok, JSON.stringify(pwAlign));
    const stickBox = await page.locator('main.post details[open] .group-controls .stick:has(input[type="password"])').first().boundingBox();
    if (stickBox) {
      await page.screenshot({
        path: join(OUT, 'closeup-stick-focus.png'),
        clip: { x: Math.max(0, stickBox.x - 16), y: Math.max(0, stickBox.y - 12), width: stickBox.width + 32, height: stickBox.height + 24 },
      });
    }
    await page.evaluate(() => document.activeElement?.blur());
    await page.screenshot({ path: join(OUT, 'user-profile-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'user-profile-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // Closing <details> MUST immediately remove inner password inputs from Tab order (zero focus loss)
    const pwSummary = page.locator('main.post details > summary').first();
    await pwSummary.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    const detailsTabOut = await page.evaluate(() => {
      const det = document.querySelector('main.post details');
      const ae = document.activeElement;
      return {
        open: !!det?.open,
        inClosedDetails: !!(det && ae && det.contains(ae) && ae.tagName !== 'SUMMARY'),
        activeTag: ae ? ae.tagName : null,
      };
    });
    check('Closing user/profile <details> immediately excludes inner inputs from Tab order',
      !detailsTabOut.open && !detailsTabOut.inClosedDetails && detailsTabOut.activeTag !== 'BODY',
      JSON.stringify(detailsTabOut));

    // =========================================================================
    // 2. Subscription Management, Feed Slider, Category Update, Subscription Add
    // =========================================================================
    await page.goto(`${BASE}/i/?c=subscription&a=index`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const subGrid = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('.drop-section .box')];
      const lefts = new Set(boxes.map((b) => Math.round(b.getBoundingClientRect().left)));
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        boxCount: boxes.length,
        cols: lefts.size,
      };
    });
    check('subscription/index multi-column board & zero overflow',
      subGrid.overflowX <= 0 && subGrid.boxCount >= 4 && subGrid.cols >= 2,
      JSON.stringify(subGrid));

    const subRowAlign = await checkRowVerticalAlignment(page, {
      rowSelector: '.drop-section li.item.feed[draggable="true"]',
      childSelectors: ['a.configure', 'img.favicon', '.item-title'],
      maxDeltaPx: 1.5,
    });
    check('subscription/index feed row gear/favicon/title aligned', subRowAlign.ok, JSON.stringify(subRowAlign));

    // Error feed title left edge MUST align strictly with sibling normal feed (dot sits at right edge, not before title)
    const errLeftAlign = await page.evaluate(() => {
      const errLi = document.querySelector('.drop-section li.item.feed.error');
      const okLi = errLi?.parentElement?.querySelector('li.item.feed[draggable="true"]:not(.error)');
      if (!errLi || !okLi) return null;
      const errTitle = errLi.querySelector('.item-title');
      const okTitle = okLi.querySelector('.item-title');
      const errRect = errTitle.getBoundingClientRect();
      const okRect = okTitle.getBoundingClientRect();
      const beforeContent = getComputedStyle(errTitle, '::before').content;
      const afterContent = getComputedStyle(errLi, '::after').content;
      return {
        deltaLeft: Number(Math.abs(errRect.left - okRect.left).toFixed(2)),
        beforeContent,
        afterContent,
      };
    });
    check('subscription/index error feed dot sits on right edge & title left-aligns with normal feeds',
      !!(errLeftAlign && errLeftAlign.deltaLeft <= 0.5 && errLeftAlign.beforeContent === 'none' && errLeftAlign.afterContent === '""'),
      JSON.stringify(errLeftAlign));

    await page.screenshot({ path: join(OUT, 'subscription-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'subscription-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // Open feed edit #slider
    await page.locator('.drop-section li.item.feed[draggable="true"] a.open-slider').first().click();
    await page.waitForSelector('#slider.active #feed_update', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(250);
    const feedSlider = await page.evaluate(() => {
      const s = document.getElementById('slider');
      const favInp = s.querySelector('input#favicon-upload');
      const helpLinks = s.querySelectorAll('p.help a').length;
      const imp = s.querySelector('button.btn-important');
      const att = s.querySelector('button.btn-attention');
      return {
        w: Math.round(s.getBoundingClientRect().width),
        overflowX: s.scrollWidth - s.clientWidth,
        transform: getComputedStyle(s).transform,
        favUploadDisplay: favInp ? getComputedStyle(favInp).display : 'missing',
        helpLinks,
        distinctDanger: !!(imp && att && getComputedStyle(imp).backgroundColor !== getComputedStyle(att).backgroundColor),
      };
    });
    check('feed/update #slider hidden file input, intact help links, distinct danger, zero overflow & steady transform:none',
      feedSlider.w >= 400 && feedSlider.overflowX <= 1 && feedSlider.transform === 'none' && feedSlider.favUploadDisplay === 'none' && feedSlider.helpLinks >= 1 && feedSlider.distinctDanger,
      JSON.stringify(feedSlider));

    const sliderStickRing = await checkSingleFocusRing(page, '#slider .group-controls .stick input');
    check('feed/update #slider .stick URL draws single outer focus ring', sliderStickRing.ok, JSON.stringify(sliderStickRing));

    // B3 regression on feed #slider: .archiving[hidden] must stay display:none while default is checked
    const sliderArch = await page.evaluate(() => {
      const hiddenRows = [...document.querySelectorAll('#slider .form-group.archiving[hidden]')];
      const visibleHidden = hiddenRows.filter((el) => el.getBoundingClientRect().height > 0).length;
      return { totalHidden: hiddenRows.length, visibleHidden };
    });
    check('feed/update #slider .archiving[hidden] rows truly collapsed (0 height)',
      sliderArch.totalHidden >= 4 && sliderArch.visibleHidden === 0,
      JSON.stringify(sliderArch));

    await page.evaluate(() => document.activeElement?.blur());
    await page.screenshot({ path: join(OUT, 'subscription-feed-slider-1440-light.png') });

    // B5 regression (incl. dirty archiving form discard where extra.js leaves inline visibility:visible):
    // Uncheck default archiving, discard via confirm dialog on #close-slider, Tab 10 times -> 0 hits inside #slider,
    // and verify #slider can still be re-opened cleanly!
    await page.locator('#slider input#use_default_purge_options').scrollIntoViewIfNeeded();
    await page.locator('#slider input#use_default_purge_options').click();
    await page.waitForTimeout(100);
    page.once('dialog', async (d) => { await d.accept(); });
    await page.locator('#close-slider').click({ force: true });
    const sliderClosedImmediate = await page.evaluate(() => getComputedStyle(document.getElementById('slider')).display);
    await page.waitForTimeout(100);
    await page.locator('.drop-section a.open-slider').last().focus();
    const enteredClosedSlider = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      const inSlider = await page.evaluate(() => {
        const s = document.getElementById('slider');
        return !!(s && document.activeElement && s.contains(document.activeElement));
      });
      if (inSlider) enteredClosedSlider.push(i);
    }
    await page.locator('.drop-section li.item.feed[draggable="true"] a.open-slider').first().click();
    await page.waitForSelector('#slider.active #feed_update', { state: 'visible', timeout: 5000 });
    const reopenedW = await page.evaluate(() => Math.round(document.getElementById('slider').getBoundingClientRect().width));
    check('Closed #slider hides immediately, blocks Tab even after dirty archiving discard & re-opens cleanly',
      sliderClosedImmediate === 'none' && enteredClosedSlider.length === 0 && reopenedW >= 400,
      JSON.stringify({ sliderClosedImmediate, enteredAtTabs: enteredClosedSlider, reopenedW }));

    // Standalone category/update (div.post) + B3 archiving toggle cycle (hidden -> visible -> hidden)
    await page.goto(`${BASE}/i/?c=category&a=update&id=1`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(120);
    const catOv = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      hasDivPost: !!document.querySelector('div.post'),
    }));
    check('category/update standalone div.post zero overflow', catOv.overflowX <= 0 && catOv.hasDivPost, JSON.stringify(catOv));

    const archBefore = await page.evaluate(() => ({
      hiddenCount: document.querySelectorAll('.form-group.archiving[hidden]').length,
      visCount: [...document.querySelectorAll('.form-group.archiving')].filter((el) => el.getBoundingClientRect().height > 0).length,
    }));
    await page.locator('input#use_default_purge_options').click();
    await page.waitForTimeout(100);
    const archUnchecked = await page.evaluate(() => ({
      hiddenCount: document.querySelectorAll('.form-group.archiving[hidden]').length,
      visCount: [...document.querySelectorAll('.form-group.archiving')].filter((el) => el.getBoundingClientRect().height > 0).length,
    }));
    await page.locator('input#use_default_purge_options').click();
    await page.waitForTimeout(100);
    const archRechecked = await page.evaluate(() => ({
      hiddenCount: document.querySelectorAll('.form-group.archiving[hidden]').length,
      visCount: [...document.querySelectorAll('.form-group.archiving')].filter((el) => el.getBoundingClientRect().height > 0).length,
    }));
    check('category/update .archiving[hidden] toggles cleanly (0 -> 6 -> 0 visible)',
      archBefore.hiddenCount >= 6 && archBefore.visCount === 0 && archUnchecked.visCount >= 6 && archRechecked.hiddenCount >= 6 && archRechecked.visCount === 0,
      JSON.stringify({ archBefore, archUnchecked, archRechecked }));
    await page.screenshot({ path: join(OUT, 'category-update-1440-light.png') });

    await page.goto(`${BASE}/i/?c=subscription&a=add`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(120);
    const addOv = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('subscription/add desktop zero horizontal overflow', addOv <= 0, `overflowX=${addOv}`);
    await page.screenshot({ path: join(OUT, 'subscription-add-1440-light.png') });

    // =========================================================================
    // 3. Mobile 375x812 (Fresh Cold Context!) — Settings Drawer 1st Click & Forms
    // =========================================================================
    const mCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
    const mPage = await mCtx.newPage();
    await login(mPage);
    await mPage.emulateMedia({ colorScheme: 'light' });

    await mPage.goto(`${BASE}/i/?c=configure&a=display`, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(150);
    const mDispOv = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const phoneDisplay = await mPage.evaluate(() => {
      const image = document.querySelector('.theme-preview-list .picked .preview img');
      const selects = [...document.querySelectorAll('main.post select')].filter(s => s.offsetHeight);
      return {
        gap: image.parentElement.offsetHeight - image.offsetHeight,
        width: image.offsetWidth,
        legible: selects.length > 0 && selects.every(s => parseFloat(getComputedStyle(s).fontSize) >= 16),
      };
    });
    check('Phone theme preview fits its image and visible selectors use at least 16px',
      phoneDisplay.gap >= 0 && phoneDisplay.gap <= 3 && phoneDisplay.width >= 160 && phoneDisplay.legible,
      JSON.stringify(phoneDisplay));
    check('Mobile 375px configure/display (with 10-col table) zero page overflow', mDispOv <= 0, `overflowX=${mDispOv}`);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-display-light.png') });

    // CRITICAL v2 regression fix: 1st click on settings mobile drawer MUST open aside_configure!
    await mPage.locator('nav.nav_menu.nav_mobile #nav_menu_toggle_aside button').click();
    await mPage.waitForTimeout(220);
    const mSettingsDrawer = await mPage.evaluate(() => {
      const a = document.getElementById('aside_feed');
      return {
        visible: a.classList.contains('visible'),
        w: Math.round(a.getBoundingClientRect().width),
        hasLogout: !!a.querySelector('button.signout'),
      };
    });
    check('Mobile 375px settings drawer opens on 1st click',
      mSettingsDrawer.visible && mSettingsDrawer.w >= 260 && mSettingsDrawer.hasLogout,
      JSON.stringify(mSettingsDrawer));
    await mPage.screenshot({ path: join(OUT, 'mobile-375-settings-drawer.png') });

    await mPage.goto(`${BASE}/i/?c=user&a=profile`, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(120);
    const mProfOv = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Mobile 375px user/profile zero horizontal overflow', mProfOv <= 0, `overflowX=${mProfOv}`);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-profile-light.png') });

    await mPage.goto(`${BASE}/i/?c=subscription&a=index`, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(150);
    const mSubOv = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Mobile 375px subscription/index zero horizontal overflow', mSubOv <= 0, `overflowX=${mSubOv}`);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-subscription-light.png') });

    await mPage.locator('.drop-section li.item.feed[draggable="true"] a.open-slider').first().click();
    await mPage.waitForSelector('#slider.active #feed_update', { state: 'visible', timeout: 5000 });
    await mPage.waitForTimeout(250);
    const mSliderOv = await mPage.evaluate(() => {
      const s = document.getElementById('slider');
      return { w: Math.round(s.getBoundingClientRect().width), ov: s.scrollWidth - s.clientWidth };
    });
    check('Mobile 375px feed/update #slider clean width & zero overflow', mSliderOv.w >= 300 && mSliderOv.ov <= 1, JSON.stringify(mSliderOv));
    await mPage.screenshot({ path: join(OUT, 'mobile-375-feed-slider.png') });
    await mPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await mPage.locator('#stream .flux .flux_header').first().click();
    await mPage.waitForSelector('.flux.current.active > article.flux_content .text figure img');
    await checkGalleryTouch(mPage, check);
    await mCtx.close();

    // =========================================================================
    // 4. Batch 3 P1-B: Composite .stick Focus + forced-colors + Code Copy +
    //    Image Lightbox + Global #panel Focus Loop / 3-Tier Esc + CustomCSS Contract
    // =========================================================================
    const b3Ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const b3Page = await b3Ctx.newPage();
    await login(b3Page);
    await b3Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });

    // 4A. Composite .stick keyboard Tab from input -> inner button + forced-colors: active outlines & switches
    await b3Page.locator('header.header .item.search input#search').focus();
    await b3Page.keyboard.press('Tab');
    const stickNormalBtnFocus = await b3Page.evaluate(() => {
      const stick = document.querySelector('header.header .item.search .stick');
      const btn = stick?.querySelector('button.btn');
      stick?.getAnimations().forEach((a) => a.finish());
      btn?.getAnimations().forEach((a) => a.finish());
      const stickSt = stick ? getComputedStyle(stick) : null;
      const btnSt = btn ? getComputedStyle(btn) : null;
      return {
        focusedIsBtn: document.activeElement === btn,
        stickHasOuterRing: !!(stickSt && stickSt.boxShadow !== 'none'),
        btnBg: btnSt ? btnSt.backgroundColor : '',
        btnBorderStart: btnSt ? parseFloat(btnSt.borderInlineStartWidth) : 0,
        btnNoDoubleOutline: !!(btnSt && btnSt.outlineStyle === 'none' && btnSt.boxShadow === 'none'),
      };
    });
    check('Batch 3: Composite .stick inner button shows distinct accent fill/divider on keyboard Tab without double ring',
      stickNormalBtnFocus.focusedIsBtn && stickNormalBtnFocus.stickHasOuterRing
      && stickNormalBtnFocus.btnBg !== 'rgba(0, 0, 0, 0)' && stickNormalBtnFocus.btnBorderStart >= 2
      && stickNormalBtnFocus.btnNoDoubleOutline,
      JSON.stringify(stickNormalBtnFocus));

    await b3Page.emulateMedia({ forcedColors: 'active' });
    await b3Page.locator('header.header .item.search input#search').focus();
    const fcInputOutline = await b3Page.evaluate(() => {
      const st = getComputedStyle(document.querySelector('header.header .item.search input#search'));
      return { style: st.outlineStyle, w: parseFloat(st.outlineWidth), offset: st.outlineOffset };
    });
    await b3Page.keyboard.press('Tab');
    const fcBtnOutline = await b3Page.evaluate(() => {
      const st = getComputedStyle(document.querySelector('header.header .item.search .stick > button.btn'));
      return { style: st.outlineStyle, w: parseFloat(st.outlineWidth), offset: st.outlineOffset };
    });
    await b3Page.locator('#aurora-splitter').focus();
    const fcSplitterOutline = await b3Page.evaluate(() => {
      const st = getComputedStyle(document.getElementById('aurora-splitter'));
      const star = document.querySelector('#stream .flux.not_read:not(.favorite):not(.current) a.bookmark img.icon');
      star?.getAnimations().forEach((a) => a.finish());
      return {
        style: st.outlineStyle,
        w: parseFloat(st.outlineWidth),
        starOp: star ? Number(parseFloat(getComputedStyle(star).opacity).toFixed(2)) : -1,
      };
    });
    await b3Page.goto(`${BASE}/i/?c=extension&a=index`, { waitUntil: 'networkidle' });
    const fcSwitchAudit = await b3Page.evaluate(() => {
      const activeSw = document.querySelector('ul.manage-list button.switch.active');
      const inactiveSw = document.querySelector('ul.manage-list button.switch:not(.active)');
      const aSt = activeSw ? getComputedStyle(activeSw) : null;
      const iSt = inactiveSw ? getComputedStyle(inactiveSw) : null;
      return {
        hasBoth: !!(aSt && iSt),
        borderW: aSt ? parseFloat(aSt.borderTopWidth) : 0,
        distinctBg: !!(aSt && iSt && aSt.backgroundColor !== iSt.backgroundColor),
      };
    });
    await b3Page.emulateMedia({ forcedColors: 'none' });
    check('Batch 3: forced-colors:active restores system outlines on .stick input/button, splitter, bookmark star opacity=1, and distinct switch borders/fills',
      fcInputOutline.style === 'solid' && fcInputOutline.w >= 2 && fcInputOutline.offset === '-2px'
      && fcBtnOutline.style === 'solid' && fcBtnOutline.w >= 2 && fcBtnOutline.offset === '-2px'
      && fcSplitterOutline.style === 'solid' && fcSplitterOutline.w >= 2 && fcSplitterOutline.starOp === 1
      && fcSwitchAudit.hasBoth && fcSwitchAudit.borderW >= 2 && fcSwitchAudit.distinctBg,
      JSON.stringify({ fcInputOutline, fcBtnOutline, fcSplitterOutline, fcSwitchAudit }));

    // 4B. Code-block copy button: pinned on horizontal scroll, copies pure code without button label,
    //     works via fallback when Clipboard API rejects, and hides in @media print
    await b3Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await b3Page.locator('#stream .flux', { hasText: '深入打磨 CSS 单引擎主题' }).first().locator('.flux_header').click();
    await b3Page.waitForSelector('.flux.current.active > article.flux_content .aurora-code-block', { state: 'visible', timeout: 5000 });

    const codeBlockLayout = await b3Page.evaluate(() => {
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const block = art.querySelector('.text .aurora-code-block');
      const pre = block?.querySelector('pre');
      const btn = block?.querySelector('button.aurora-copy-btn');
      const rBefore = btn ? btn.getBoundingClientRect().right : -1;
      if (pre) pre.scrollLeft = 180;
      const scrolledX = pre ? pre.scrollLeft : 0;
      const rAfter = btn ? btn.getBoundingClientRect().right : -999;
      if (pre) pre.scrollLeft = 0;
      return {
        wrappedOnce: !!(block && !block.parentElement?.classList.contains('aurora-code-block')),
        btnIdle: btn?.textContent?.trim() || '',
        prePureCode: !!(pre && pre.textContent.includes('END_OF_LONG_CODE_LINE_MARKER') && !pre.textContent.includes('复制')),
        scrolledX,
        pinnedDelta: Math.abs(rAfter - rBefore),
      };
    });
    await b3Page.locator('.flux.current.active .aurora-code-block > button.aurora-copy-btn').first().click({ force: true });
    await b3Page.waitForFunction(() =>
      document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn')?.dataset.state === 'copied'
    );
    const copiedClip = await b3Page.evaluate(async () => {
      const btn = document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn');
      const clipText = await navigator.clipboard.readText();
      return { state: btn.dataset.state, label: btn.textContent.trim(), clipText };
    });

    // Also test <br>-based multi-line indented code (B3), legacy execCommand fallback, & accessible status (A7)
    const brAndFallbackAudit = await b3Page.evaluate(async () => {
      const block = document.querySelector('.flux.current.active .aurora-code-block');
      const pre = block.querySelector('pre');
      const btn = block.querySelector('button.aurora-copy-btn');
      const origHtml = pre.innerHTML;
      let capturedBrText = '';
      const origWrite = navigator.clipboard.writeText;
      try {
        pre.innerHTML = '<code>const a = 1;<br>  const b = 2;<br>return a + b;</code>';
        navigator.clipboard.writeText = (txt) => {
          capturedBrText = txt;
          return Promise.resolve();
        };
        btn.click();
        await new Promise((r) => setTimeout(r, 40));
        const ariaCopied = btn.getAttribute('aria-label');
        const liveCopied = document.getElementById('aurora-copy-status')?.textContent || '';

        // Simulate LAN HTTP fallback + failure announcement
        delete btn.dataset.state;
        navigator.clipboard.writeText = () => Promise.reject(new Error('insecure context simulated'));
        btn.click();
        await new Promise((r) => setTimeout(r, 40));
        const fallbackState = btn.dataset.state;

        const origExec = document.execCommand;
        document.execCommand = () => false;
        try {
          btn.click();
          await new Promise((r) => setTimeout(r, 40));
        } finally {
          document.execCommand = origExec;
        }
        const errState = btn.dataset.state;
        const ariaError = btn.getAttribute('aria-label');
        const liveError = document.getElementById('aurora-copy-status')?.textContent || '';
        return { capturedBrText, ariaCopied, liveCopied, fallbackState, errState, ariaError, liveError };
      } finally {
        navigator.clipboard.writeText = origWrite;
        pre.innerHTML = origHtml;
      }
    });

    // Keyboard Space on .aurora-copy-btn copies code WITHOUT triggering FreshRSS SPACE -> go_website window.open!
    await b3Page.evaluate(() => {
      window.__auroraOpenCalls = [];
      window.__origWinOpen = window.open;
      window.open = (...args) => { window.__auroraOpenCalls.push(args[0]); return null; };
      const btn = document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn');
      if (btn) delete btn.dataset.state;
    });
    const copyBtnLoc = b3Page.locator('.flux.current.active .aurora-code-block > button.aurora-copy-btn').first();
    // The forced click above leaves the pointer on the tinted hover state.
    await b3Page.mouse.move(1, 1);
    const copyColors = await copyBtnLoc.evaluate(btn => {
      const block = btn.parentElement;
      const old = block.getAttribute('style');
      const transition = btn.style.transition;
      try {
        btn.style.transition = 'none';
        block.style.setProperty('--fg-pre', '#111');
        block.style.setProperty('--bg-pre', '#fff');
        const style = getComputedStyle(btn);
        const selection = getComputedStyle(block.querySelector('pre'), '::selection');
        return [style.color, style.backgroundColor, selection.color, selection.backgroundColor];
      } finally {
        if (old === null) block.removeAttribute('style');
        else block.setAttribute('style', old);
        btn.style.transition = transition;
      }
    });
    check('Copy button follows a light code palette and selected code has a solid contrasting background',
      copyColors[0] === 'rgb(17, 17, 17)' && copyColors[1] === 'rgb(255, 255, 255)'
      && copyColors[2] === 'rgb(255, 255, 255)' && copyColors[3] === 'rgb(34, 104, 79)', JSON.stringify(copyColors));
    await copyBtnLoc.focus();
    await b3Page.keyboard.press('Space');
    await b3Page.waitForFunction(() =>
      document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn')?.dataset.state === 'copied'
    );
    const spaceCopyBtn = await b3Page.evaluate(() => {
      const openCalls = window.__auroraOpenCalls.length;
      window.open = window.__origWinOpen;
      delete window.__origWinOpen;
      delete window.__auroraOpenCalls;
      return { openCalls };
    });

    await b3Page.emulateMedia({ media: 'print' });
    const copyBtnPrintDisplay = await b3Page.evaluate(() =>
      getComputedStyle(document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn')).display
    );
    await b3Page.emulateMedia({ media: 'screen' });
    check('Batch 3: Code copy button stays pinned on scroll, preserves <br> newlines/indent, supports Space without host go_website, announces status & hides in print',
      codeBlockLayout.wrappedOnce && codeBlockLayout.btnIdle === '复制' && codeBlockLayout.prePureCode
      && codeBlockLayout.scrolledX >= 100 && codeBlockLayout.pinnedDelta <= 1
      && copiedClip.state === 'copied' && copiedClip.label === '已复制'
      && copiedClip.clipText.includes('END_OF_LONG_CODE_LINE_MARKER') && !copiedClip.clipText.includes('复制')
      && brAndFallbackAudit.capturedBrText === 'const a = 1;\n  const b = 2;\nreturn a + b;'
      && brAndFallbackAudit.ariaCopied === '已复制' && brAndFallbackAudit.liveCopied === '已复制'
      && brAndFallbackAudit.fallbackState === 'copied'
      && brAndFallbackAudit.errState === 'error' && brAndFallbackAudit.ariaError === '复制失败' && brAndFallbackAudit.liveError === '复制失败'
      && spaceCopyBtn.openCalls === 0
      && copyBtnPrintDisplay === 'none',
      JSON.stringify({ codeBlockLayout, brAndFallbackAudit, spaceCopyBtn, copyBtnPrintDisplay }));

    // 4C. Standalone keyboard/pointer image lightbox + Space close (B2 / A2) vs broken & un-prevented linked images (A6)
    const imgGuards = await b3Page.evaluate(() => {
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const figImg = art.querySelector('.text figure img');
      const brokenImg = [...art.querySelectorAll('.text img')].find((i) => i.complete && i.naturalWidth === 0);
      if (brokenImg) brokenImg.click();
      const brokenOpened = !!(document.getElementById('aurora-lightbox') && !document.getElementById('aurora-lightbox').hidden);

      const probeLink = document.createElement('a');
      probeLink.href = '#aurora-linked-img-ok';
      const linkedImg = figImg.cloneNode(true);
      delete linkedImg.dataset.auroraZoomable;
      linkedImg.removeAttribute('tabindex');
      linkedImg.removeAttribute('role');
      probeLink.appendChild(linkedImg);
      art.querySelector('.text').appendChild(probeLink);
      let linkedCursor = '';
      let linkedOpened = false;
      let linkReachedWindowUnblocked = false;
      // Listen at `window` bubble phase (AFTER document bubble where aurora.js & FreshRSS main.js run)
      // so the click passes through aurora.js with defaultPrevented=false, then suppress main.js's target="_blank" popup
      const onWinBubble = (e) => {
        if (e.target === linkedImg) {
          linkReachedWindowUnblocked = !e.defaultPrevented;
          e.preventDefault();
        }
      };
      window.addEventListener('click', onWinBubble);
      try {
        art.closest('.flux').dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
        linkedCursor = getComputedStyle(linkedImg).cursor;
        linkedImg.click();
        linkedOpened = !!(document.getElementById('aurora-lightbox') && !document.getElementById('aurora-lightbox').hidden);
      } finally {
        window.removeEventListener('click', onWinBubble);
        probeLink.remove();
      }
      return {
        standaloneCursor: figImg ? getComputedStyle(figImg).cursor : '',
        standaloneTabIndex: figImg ? figImg.tabIndex : -1,
        standaloneRole: figImg ? figImg.getAttribute('role') : '',
        hasBrokenProbe: !!brokenImg,
        brokenCursor: brokenImg ? getComputedStyle(brokenImg).cursor : '',
        brokenOpened,
        linkedCursor,
        linkNavigated: linkReachedWindowUnblocked,
        linkedOpened,
      };
    });

    // Keyboard open via Space (RG1: must NOT trigger host SPACE -> go_website window.open!) AND Enter,
    // and close via Space on .aurora-lightbox-close -> returns focus to img!
    await b3Page.evaluate(() => {
      window.__auroraOpenCalls = [];
      window.__origWinOpen = window.open;
      window.open = (...args) => { window.__auroraOpenCalls.push(args[0]); return null; };
    });
    const firstFigImg = b3Page.locator('.flux.current.active > article.flux_content .text figure img').first();
    await firstFigImg.focus();
    await b3Page.keyboard.press('Space');
    await b3Page.waitForSelector('#aurora-lightbox:not([hidden])', { state: 'visible', timeout: 5000 });
    await b3Page.keyboard.press('Space');
    const kbImgRoundTrip = await b3Page.evaluate(() => {
      const openCalls = window.__auroraOpenCalls.length;
      window.open = window.__origWinOpen;
      delete window.__origWinOpen;
      delete window.__auroraOpenCalls;
      return {
        openCalls,
        closedBySpace: !!document.getElementById('aurora-lightbox')?.hidden,
        scrollLockCleared: !document.documentElement.classList.contains('aurora-lightbox-open'),
        returnedToImg: document.activeElement === document.querySelector('.flux.current.active > article.flux_content .text figure img'),
      };
    });
    check('Batch 3: Standalone images expose keyboard button focus (Space open without host go_website / Space close -> focus return) while skipping broken & linked images',
      imgGuards.standaloneCursor === 'zoom-in' && imgGuards.standaloneTabIndex === 0 && imgGuards.standaloneRole === 'button'
      && imgGuards.hasBrokenProbe && imgGuards.brokenCursor !== 'zoom-in' && !imgGuards.brokenOpened
      && imgGuards.linkedCursor !== 'zoom-in' && imgGuards.linkNavigated && !imgGuards.linkedOpened
      && kbImgRoundTrip.openCalls === 0
      && kbImgRoundTrip.closedBySpace && kbImgRoundTrip.scrollLockCleared && kbImgRoundTrip.returnedToImg,
      JSON.stringify({ imgGuards, kbImgRoundTrip }));

    await checkGallery(b3Page, check, 'Chromium');
    await checkSeededReading(b3Page, check);

    // Reader view background wheel scroll lock while lightbox is open (B4)
    await b3Page.goto(`${BASE}/i/?a=reader&state=3`, { waitUntil: 'networkidle' });
    check('Native Reader keeps the host footer', await b3Page.locator('.aurora-focus-toggle, .aurora-actions').count() === 0);
    const readerFigImg = b3Page.locator('article.flux_content .text figure img').first();
    await readerFigImg.scrollIntoViewIfNeeded();
    await b3Page.evaluate(() => window.scrollBy(0, 120));
    await b3Page.waitForTimeout(80);
    await readerFigImg.click();
    await b3Page.waitForSelector('#aurora-lightbox:not([hidden])', { state: 'visible', timeout: 3000 });
    const readerCount = await b3Page.locator('.aurora-lightbox-count').textContent();
    const readerScrollAtOpen = await b3Page.evaluate(() => Math.round(window.scrollY));
    await b3Page.mouse.move(720, 450);
    await b3Page.mouse.wheel(0, 525);
    await b3Page.waitForTimeout(100);
    const readerScrollDuring = await b3Page.evaluate(() => Math.round(window.scrollY));
    await b3Page.keyboard.press('Escape');
    const readerScrollAfter = await b3Page.evaluate(() => Math.round(window.scrollY));
    check('Batch 3: Reader limits images to one article and locks background scroll against wheel events',
      readerCount === '1 / 2' && readerScrollAtOpen >= 100 && readerScrollDuring === readerScrollAtOpen && readerScrollAfter === readerScrollAtOpen,
      JSON.stringify({ readerCount, readerScrollAtOpen, readerScrollDuring, readerScrollAfter }));

    // Reader can use nearly the whole viewport with the sidebar folded.
    await readerFigImg.evaluate(async (img) => {
      document.getElementById('aside_feed').classList.add('is-hidden');
      const article = img.closest('article');
      article.classList.remove('content_thin', 'content_medium', 'content_large');
      article.classList.add('content_no_limit');
      img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2100" height="4600"/>');
      await img.decode();
    });
    for (const width of [841, 1920]) {
      await b3Page.setViewportSize({ width, height: 900 });
      const widths = await readerFigImg.evaluate(async (img) => {
        const inline = img.getBoundingClientRect().width;
        img.click();
        const preview = document.querySelector('#aurora-lightbox img');
        await preview.decode();
        const rect = preview.getBoundingClientRect();
        return {
          inline, preview: rect.width,
          clear: rect.x >= document.querySelector('.aurora-lightbox-prev').getBoundingClientRect().right
            && rect.right <= document.querySelector('.aurora-lightbox-next').getBoundingClientRect().x,
        };
      });
      await b3Page.keyboard.press('Escape');
      check(`Reader ${width}px: unlimited-width tall image stays at least as wide as inline and clears both controls`,
        widths.inline > width * 0.84 && widths.preview >= widths.inline && widths.clear, JSON.stringify(widths));
    }

    // 4D. Global #panel keyboard focus loop + Enter article expand (A1) + off-screen scroll-into-view (B1) +
    //     pointer lightbox focus return inside #panel (B2) + 3-tier Escape cascade + below-fold card restore (B1)
    await b3Page.setViewportSize({ width: 1440, height: 650 });
    await b3Page.goto(`${BASE}/i/?a=global&state=3`, { waitUntil: 'networkidle' });
    const catOpener = b3Page.locator('main#stream.global .box.category', { hasText: '少数派精选' }).first().locator('.box-title a.open-panel');
    await catOpener.focus();
    await b3Page.keyboard.press('Enter');
    await b3Page.waitForSelector('#overlay.visible #panel.visible .flux', { state: 'visible', timeout: 5000 });
    await b3Page.waitForTimeout(120);

    const globalOpenFocus = await b3Page.evaluate(() => {
      const overlay = document.getElementById('overlay');
      const hdr = document.querySelector('header.header');
      const nav = document.querySelector('#global > nav.nav_menu');
      const mainGlobal = document.querySelector('main#stream.global');
      const ae = document.activeElement;
      return {
        role: overlay.getAttribute('role'),
        ariaModal: overlay.getAttribute('aria-modal'),
        ariaLabel: overlay.getAttribute('aria-label') || '',
        bgInert: !!(hdr?.inert && nav?.inert && mainGlobal?.inert),
        landedOnFirstTitle: !!(ae && ae.matches('#panel .flux a.item-element.title')),
      };
    });

    const tabEdges = await b3Page.evaluate(() => {
      const panel = document.getElementById('panel');
      const close = document.querySelector('#overlay > a.close');
      const original = document.activeElement;
      const top = panel.scrollTop;
      const fixture = document.createElement('div');
      let reads = 0;
      for (let i = 0; i < 100; i++) {
        const middle = document.createElement('button');
        middle.getClientRects = () => { reads++; return Element.prototype.getClientRects.call(middle); };
        fixture.append(middle);
      }
      const tail = document.createElement('button');
      fixture.append(tail);
      fixture.insertAdjacentHTML('beforeend', '<button hidden></button><button tabindex="0" disabled></button><div inert><button></button></div>');
      const invisible = document.createElement('button');
      invisible.style.visibility = 'hidden';
      fixture.append(invisible);
      panel.append(fixture);
      const tab = (shiftKey) => document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
      try {
        close.focus();
        tab(true);
        const foundTail = document.activeElement === tail;
        tab(false);
        return { foundTail, back: document.activeElement === close, reads, hasBox: !!invisible.getClientRects().length };
      } finally {
        fixture.remove();
        panel.scrollTop = top;
        original.focus({ preventScroll: true });
      }
    });
    check('Global Tab honors dynamic, hidden, disabled and inert edges without measuring intermediate controls',
      tabEdges.foundTail && tabEdges.back && tabEdges.hasBox && tabEdges.reads === 0, JSON.stringify(tabEdges));

    // Pressing Enter right on the focused first article title expands the long-form article inline (A1)!
    await b3Page.keyboard.press('Enter');
    await b3Page.waitForSelector('#panel .flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });

    // Shift+Tab back to #overlay > a.close, then Shift+Tab wraps to tail (#bigMarkAsRead ~3500px down) AND scrolls it into #panel viewport (B1)!
    for (let step = 0; step < 8; step++) {
      const onClose = await b3Page.evaluate(() => document.activeElement?.matches('#overlay > a.close'));
      if (onClose) break;
      await b3Page.keyboard.press('Shift+Tab');
    }
    const closePillFocus = await b3Page.evaluate(() => {
      const closeEl = document.querySelector('#overlay > a.close');
      const beforeSt = closeEl ? getComputedStyle(closeEl, '::before') : null;
      return {
        onClose: document.activeElement === closeEl,
        ariaLabel: closeEl?.getAttribute('aria-label') || '',
        pillRing: beforeSt ? beforeSt.boxShadow : 'none',
      };
    });
    await b3Page.keyboard.press('Shift+Tab');
    const wrappedTailScroll = await b3Page.evaluate(() => {
      const panel = document.getElementById('panel');
      const ae = document.activeElement;
      const pr = panel.getBoundingClientRect();
      const ar = ae.getBoundingClientRect();
      return {
        insidePanel: panel.contains(ae),
        panelScrollTop: Math.round(panel.scrollTop),
        visibleInPanel: ar.top >= pr.top - 2 && ar.bottom <= pr.bottom + 2,
      };
    });
    await b3Page.keyboard.press('Tab');
    const wrappedBackToClose = await b3Page.evaluate(() =>
      document.activeElement?.matches('#overlay > a.close') || false
    );
    check('Batch 3: Global #panel Enter isolates background, expands article on Enter, & scrolls off-screen Shift+Tab wrap target into view',
      globalOpenFocus.role === 'dialog' && globalOpenFocus.ariaModal === 'true'
      && globalOpenFocus.ariaLabel.length > 0
      && globalOpenFocus.bgInert && globalOpenFocus.landedOnFirstTitle
      && closePillFocus.onClose && closePillFocus.ariaLabel.length > 0 && closePillFocus.pillRing !== 'none'
      && wrappedTailScroll.insidePanel && wrappedTailScroll.panelScrollTop > 1000 && wrappedTailScroll.visibleInPanel
      && wrappedBackToClose,
      JSON.stringify({ globalOpenFocus, closePillFocus, wrappedTailScroll, wrappedBackToClose }));

    // Real pointer mouse click on image inside Global #panel -> Escape returns focus inside #panel (never BODY.global, B2)!
    await b3Page.setViewportSize({ width: 1440, height: 900 });
    const panelFigImg = b3Page.locator('#panel .flux.current.active > article.flux_content .text figure img').first();
    await panelFigImg.scrollIntoViewIfNeeded();
    await panelFigImg.click();
    await b3Page.waitForSelector('#aurora-lightbox:not([hidden])', { state: 'visible', timeout: 3000 });
    await b3Page.keyboard.press('Escape');
    const pointerGlobalReturn = await b3Page.evaluate(() => {
      const overlay = document.getElementById('overlay');
      return {
        lbClosed: !!document.getElementById('aurora-lightbox')?.hidden,
        focusInsideOverlay: overlay.contains(document.activeElement),
        activeTag: document.activeElement?.tagName || '',
      };
    });

    // Now open footer Labels dropdown + open Lightbox -> test 3-step Escape cascade (Lightbox -> Dropdown -> #panel -> opener)
    await b3Page.locator('#panel .flux.current.active > article.flux_content > footer li.item.labels a.dropdown-toggle').scrollIntoViewIfNeeded();
    await b3Page.locator('#panel .flux.current.active > article.flux_content > footer li.item.labels a.dropdown-toggle').click();
    await b3Page.waitForSelector('#panel .flux.current.active > article.flux_content > footer li.item.labels .dropdown-menu', { state: 'visible', timeout: 5000 });
    await b3Page.evaluate(() => {
      document.querySelector('#panel .flux.current.active > article.flux_content .text figure img')?.click();
    });
    await b3Page.waitForSelector('#aurora-lightbox:not([hidden])', { state: 'visible', timeout: 3000 });

    const activeFluxIdBeforeJ = await b3Page.evaluate(() => document.querySelector('#panel .flux.current.active')?.id || '');
    await b3Page.keyboard.press('j');
    await b3Page.keyboard.press('Tab');
    const tabToNext = await b3Page.locator('.aurora-lightbox-next').evaluate(btn => document.activeElement === btn && !btn.disabled);
    await b3Page.keyboard.press('Tab');
    // Measure Tab focus trap BEFORE switching to `media: 'print'` (print hides
    // `#aurora-lightbox` with `display: none !important`, which can blur focused
    // descendants on slower runners before returning to screen media).
    const lbStateWhileOpen = await b3Page.evaluate(() => {
      const lb = document.getElementById('aurora-lightbox');
      const closeBtn = lb.querySelector('button.aurora-lightbox-close');
      return {
        open: !lb.hidden,
        ariaLabel: lb.getAttribute('aria-label') || '',
        trappedOnClose: document.activeElement === closeBtn,
        activeIdAfterJ: document.querySelector('#panel .flux.current.active')?.id || '',
        caption: lb.querySelector('.aurora-lightbox-caption')?.textContent?.trim() || '',
      };
    });
    await b3Page.emulateMedia({ colorScheme: 'dark' });
    await b3Page.waitForTimeout(60);
    const lbDarkBg = await b3Page.evaluate(() =>
      getComputedStyle(document.querySelector('#aurora-lightbox img.aurora-lightbox-img')).backgroundColor
    );
    await b3Page.emulateMedia({ media: 'print', colorScheme: 'light' });
    const lbPrintDisplay = await b3Page.evaluate(() =>
      getComputedStyle(document.getElementById('aurora-lightbox')).display
    );
    await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });

    await b3Page.keyboard.press('Escape');
    const afterCascadeEsc1 = await b3Page.evaluate(() => ({
      lbHidden: document.getElementById('aurora-lightbox').hidden,
      dropdownStillOpen: location.hash.startsWith('#dropdown-labels'),
      panelStillOpen: document.getElementById('panel').classList.contains('visible'),
    }));

    await b3Page.keyboard.press('Escape');
    const afterCascadeEsc2 = await b3Page.evaluate(() => ({
      hash: location.hash,
      panelStillOpen: document.getElementById('panel').classList.contains('visible'),
    }));

    await b3Page.keyboard.press('Escape');
    await b3Page.waitForTimeout(100);
    const afterCascadeEsc3 = await b3Page.evaluate(() => {
      const mainGlobal = document.querySelector('main#stream.global');
      const hdr = document.querySelector('header.header');
      const ae = document.activeElement;
      return {
        panelClosed: !document.getElementById('overlay').classList.contains('visible'),
        bgInertCleared: !mainGlobal?.inert && !hdr?.inert,
        focusBackOnOpener: !!(ae && ae.classList.contains('open-panel') && ae.closest('.box.category')?.textContent.includes('少数派精选')),
      };
    });

    // Below-the-fold 375x560 Global card Enter -> Escape scrolls opener back into visible viewport (B1)
    await b3Page.setViewportSize({ width: 375, height: 560 });
    await b3Page.goto(`${BASE}/i/?a=global&state=3`, { waitUntil: 'networkidle' });
    const lastCatOpener = b3Page.locator('main#stream.global .box.category .box-title a.open-panel').last();
    await lastCatOpener.scrollIntoViewIfNeeded();
    await lastCatOpener.focus();
    await b3Page.keyboard.press('Enter');
    await b3Page.waitForSelector('#overlay.visible #panel.visible', { state: 'visible', timeout: 5000 });
    await b3Page.waitForTimeout(100);
    await b3Page.keyboard.press('Escape');
    await b3Page.waitForTimeout(100);
    const belowFoldRestore = await b3Page.evaluate(() => {
      const ae = document.activeElement;
      const r = ae?.getBoundingClientRect();
      return {
        isOpener: !!ae?.classList.contains('open-panel'),
        inViewport: !!(r && r.top >= 46 && r.bottom <= window.innerHeight + 2),
      };
    });
    await b3Page.setViewportSize({ width: 1440, height: 900 });
    check('Batch 3: Lightbox pointer return stays in #panel, honors 3-step Escape cascade, and scrolls below-fold 375x560 opener back into view',
      pointerGlobalReturn.lbClosed && pointerGlobalReturn.focusInsideOverlay && pointerGlobalReturn.activeTag === 'IMG'
      && lbDarkBg === 'rgb(216, 209, 197)' && lbPrintDisplay === 'none'
      && lbStateWhileOpen.open && lbStateWhileOpen.ariaLabel.length > 0 && tabToNext && lbStateWhileOpen.trappedOnClose
      && lbStateWhileOpen.activeIdAfterJ === activeFluxIdBeforeJ && lbStateWhileOpen.caption.length > 0
      && afterCascadeEsc1.lbHidden && afterCascadeEsc1.dropdownStillOpen && afterCascadeEsc1.panelStillOpen
      && afterCascadeEsc2.hash === '#close' && afterCascadeEsc2.panelStillOpen
      && afterCascadeEsc3.panelClosed && afterCascadeEsc3.bgInertCleared && afterCascadeEsc3.focusBackOnOpener
      && belowFoldRestore.isOpener && belowFoldRestore.inViewport,
      JSON.stringify({ pointerGlobalReturn, tabToNext, lbStateWhileOpen, afterCascadeEsc1, afterCascadeEsc2, afterCascadeEsc3, belowFoldRestore }));

    // 4E. Verify FreshRSS built-in "User CSS" extension name (B5) AND execute all published CSS code blocks
    //     directly parsed from docs/CUSTOM_CSS.md (B6) + programmatic WCAG AA >= 4.5:1 checks!
    await b3Page.goto(`${BASE}/i/?c=extension&a=index`, { waitUntil: 'networkidle' });
    const hasUserCssExt = await b3Page.evaluate(() =>
      [...document.querySelectorAll('.ext_name')].some((el) => el.textContent.trim() === 'User CSS')
    );

    const customCssDoc = readFileSync(join(ROOT_DIR, 'docs/CUSTOM_CSS.md'), 'utf8');
    const cssBlocks = [...customCssDoc.matchAll(/```css\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
    await b3Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await b3Page.locator('#stream .flux .flux_header').first().click();
    await b3Page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });

    const withRecipe = async (cssText, fn) => {
      await b3Page.evaluate((css) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        window.__auroraCustomCssProbe = sheet;
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }, cssText);
      try {
        return await fn();
      } finally {
        await b3Page.evaluate(() => {
          document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== window.__auroraCustomCssProbe);
          delete window.__auroraCustomCssProbe;
        });
      }
    };

    const r1SerifTokens = await withRecipe(cssBlocks[0], () =>
      b3Page.evaluate(() => ({
        bodyTokens: getComputedStyle(document.querySelector('.flux.current.active .text')).fontFamily
          .split(',').map((s) => s.trim().replace(/^["']|["']$/g, '').toLowerCase()),
        h1Tokens: getComputedStyle(document.querySelector('.flux.current.active header h1.title')).fontFamily
          .split(',').map((s) => s.trim().replace(/^["']|["']$/g, '').toLowerCase()),
      }))
    );
    const r2aRoot = await withRecipe(cssBlocks[1], () =>
      b3Page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
    );
    const r2bBody = await withRecipe(cssBlocks[2], async () => {
      const initial = b3Page.viewportSize();
      const sizes = [];
      try {
        for (const width of [initial.width, 841, 840, 375]) {
          await b3Page.setViewportSize({ width, height: initial.height });
          sizes.push(await b3Page.evaluate(() => ({
            width: innerWidth,
            body: getComputedStyle(document.querySelector('.flux.current.active .text')).fontSize,
            title: getComputedStyle(document.querySelector('.flux.current.active header h1.title')).fontSize,
          })));
        }
        return sizes;
      } finally {
        await b3Page.setViewportSize(initial);
      }
    });
    const r3Widths = await withRecipe(cssBlocks[3], () =>
      b3Page.evaluate(() => ({
        asideW: Math.round(document.getElementById('aside_feed').getBoundingClientRect().width),
        streamW: Math.round(document.getElementById('stream').getBoundingClientRect().width),
      }))
    );
    const r4Slate = await withRecipe(cssBlocks[4], async () => {
      const readTokens = () => b3Page.evaluate(() => {
        const st = getComputedStyle(document.documentElement);
        const g = (k) => st.getPropertyValue(k).trim();
        return {
          solid: g('--accent-solid'),
          hover: g('--accent-solid-hover'),
          text: g('--accent-text'),
          onAccent: g('--on-accent'),
          canvas: g('--bg-canvas'),
          active: g('--bg-active'),
        };
      });
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      const light = await readTokens();
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
      const dark = await readTokens();
      await b3Page.emulateMedia({ media: 'print', colorScheme: 'dark' });
      const darkPrint = await readTokens();
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      return {
        light,
        dark,
        darkPrintSolid: darkPrint.solid.toUpperCase(),
        minContrast: Math.min(
          contrastRatio(light.onAccent, light.solid),
          contrastRatio(light.onAccent, light.hover),
          contrastRatio(light.text, light.canvas),
          contrastRatio(light.text, light.active),
          contrastRatio(dark.onAccent, dark.solid),
          contrastRatio(dark.onAccent, dark.hover),
          contrastRatio(dark.text, dark.canvas),
          contrastRatio(dark.text, dark.active)
        ),
      };
    });
    const r5Surfaces = await withRecipe(cssBlocks[5], async () => {
      const readPairs = () => b3Page.evaluate(() => {
        const st = getComputedStyle(document.documentElement);
        const g = (k) => st.getPropertyValue(k).trim();
        return {
          p: g('--text-primary'),
          s: g('--text-secondary'),
          m: g('--text-muted'),
          r: g('--text-read'),
          c: g('--bg-canvas'),
          l: g('--bg-list'),
          h: g('--bg-hover'),
        };
      });
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      const light = await readPairs();
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
      const dark = await readPairs();
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      return {
        lightCanvas: light.c.toUpperCase(),
        darkCanvas: dark.c.toUpperCase(),
        minContrast: Math.min(
          contrastRatio(light.p, light.c),
          contrastRatio(light.s, light.c),
          contrastRatio(light.m, light.l),
          contrastRatio(light.r, light.h),
          contrastRatio(dark.p, dark.c),
          contrastRatio(dark.s, dark.c),
          contrastRatio(dark.m, dark.l),
          contrastRatio(dark.r, dark.h)
        ),
      };
    });
    const r6Icons = await withRecipe(cssBlocks[6], async () => {
      const readRenderedIconOpacity = () => b3Page.evaluate(() => {
        const icon = document.querySelector('#stream .flux.not_read:not(.current):not(.favorite) a.bookmark img.icon');
        icon?.getAnimations().forEach((a) => a.finish());
        return icon ? Number(parseFloat(getComputedStyle(icon).opacity).toFixed(2)) : -1;
      });
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      const lightOp = await readRenderedIconOpacity();
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
      const darkOp = await readRenderedIconOpacity();
      await b3Page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      return { lightOp, darkOp };
    });
    const r7Restore = await withRecipe(cssBlocks[7], () =>
      b3Page.evaluate(() => {
        const row = document.querySelector('#stream .flux.not_read > ul.flux_header');
        const readLi = row?.querySelector('li.item.manage:has(> a.item-element.read)');
        const webLi = row?.querySelector('li.item.website');
        const linkLi = row?.querySelector('li.item.link:has(> a)');
        const tr = document.querySelector('#stream > .transition');
        return {
          readVis: !!(readLi && getComputedStyle(readLi).display === 'flex' && readLi.getBoundingClientRect().width > 0),
          webVis: !!(webLi && getComputedStyle(webLi).display === 'flex' && webLi.getBoundingClientRect().width > 0),
          linkVis: !!(linkLi && getComputedStyle(linkLi).display === 'flex' && linkLi.getBoundingClientRect().width > 0),
          trVis: !!(tr && getComputedStyle(tr).display === 'flex' && tr.getBoundingClientRect().height > 0),
        };
      })
    );
    const separateLinks = await withRecipe(cssBlocks[7], () => b3Page.evaluate(() => {
      const style = document.documentElement.style;
      const original = style.getPropertyValue('--list-w-pref');
      style.setProperty('--list-w-pref', '640px');
      try {
        const row = document.querySelector('#stream .flux_header');
        const link = row.querySelector('li.link > a');
        link.focus();
        const hit = el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        };
        return row.offsetWidth >= 600 && hit(link) && hit(row.querySelector('a.bookmark'));
      } finally {
        style.setProperty('--list-w-pref', original);
      }
    }));
    check('Restored row link and bookmark remain separate on a wide single-line entry', separateLinks);
    const counts = await withRecipe(cssBlocks[8], () => b3Page.evaluate(() => {
      const feed = document.querySelector('#aside_feed li.feed:not(.error) > a.item-title:has(.title)');
      const name = feed.querySelector('.title');
      const saved = { title: name.textContent, unread: feed.dataset.unread, hide: feed.dataset.unreadHide };
      const indicator = () => getComputedStyle(feed, '::after');
      try {
        name.textContent = 'Long feed name '.repeat(6);
        feed.dataset.unread = '123456789';
        delete feed.dataset.unreadHide;
        const shows = indicator().content === '"123456789"' && feed.scrollWidth <= feed.clientWidth + 1;
        feed.dataset.unread = '12 345';
        const nowrap = indicator().whiteSpace === 'nowrap';
        feed.dataset.unread = '1';
        feed.focus();
        const gear = indicator().opacity === '0'
          && name.getBoundingClientRect().right <= feed.parentElement.querySelector('.dropdown-toggle').getBoundingClientRect().left;
        feed.blur();
        feed.dataset.unreadHide = '1';
        const hidden = indicator().content === 'none';
        delete feed.dataset.unreadHide;
        feed.dataset.unread = '0';
        const zero = indicator().content === 'none';
        feed.parentElement.classList.add('error');
        return { shows, gear, nowrap, hidden, zero, error: indicator().backgroundColor === 'rgb(198, 40, 40)' };
      } finally {
        name.textContent = saved.title;
        feed.parentElement.classList.remove('error');
        for (const [key, value] of [['unread', saved.unread], ['unreadHide', saved.hide]]) {
          if (value === undefined) delete feed.dataset[key];
          else feed.dataset[key] = value;
        }
      }
    }));
    const favicon = await withRecipe(cssBlocks[9], () => b3Page.evaluate(() => {
      const source = document.querySelector('#stream .flux_header li.website');
      return source.offsetWidth === 20 && source.querySelector('img').offsetWidth > 0
        && !source.querySelector('.websiteName').offsetWidth;
    }));
    await b3Page.setViewportSize({ width: 1024, height: 740 });
    const headline = () => b3Page.locator('#stream .flux_header a.title').first().evaluate(el => getComputedStyle(el).whiteSpace);
    const wraps = await headline();
    const compact = await withRecipe(cssBlocks[10], headline);
    await b3Page.locator('#stream .flux_header').first().evaluate(el => el.classList.add('has-summary'));
    const withSummary = await withRecipe(cssBlocks[10], headline);
    await b3Page.setViewportSize({ width: 375, height: 812 });
    const phone = await withRecipe(cssBlocks[7], () => b3Page.evaluate(() =>
      [...document.querySelectorAll('#stream .flux_header li.item.link:has(> a)')].some(el => el.offsetWidth > 0)));
    check('List recipes preserve counter privacy, error and gear states and restore compact sources and titles',
      Object.values(counts).every(Boolean) && favicon && wraps === 'normal' && compact === 'nowrap'
      && withSummary === 'nowrap' && !phone,
      JSON.stringify({ counts, favicon, wraps, compact, withSummary, phone }));
    await b3Ctx.close();
    check('Batch 3: FreshRSS "User CSS" extension verified, all 11 snippets exercised and palette contrast >= 4.5:1',
      hasUserCssExt && cssBlocks.length === 11
      && r1SerifTokens.bodyTokens.includes('georgia') && r1SerifTokens.bodyTokens.includes('serif') && !r1SerifTokens.bodyTokens.includes('sans-serif')
      && r1SerifTokens.h1Tokens.includes('georgia') && r1SerifTokens.h1Tokens.includes('serif')
      && r2aRoot === 17 && r2bBody.every(s => s.body === '17px' && s.title === '26px')
      && r3Widths.asideW === 260 && r3Widths.streamW === 420
      && r4Slate.light.solid.toUpperCase() === '#1E4E79'
      && r4Slate.dark.solid.toUpperCase() === '#2B6CB0'
      && r4Slate.darkPrintSolid === '#1E4E79'
      && r4Slate.minContrast >= 4.5
      && r5Surfaces.lightCanvas === '#FFFFFF' && r5Surfaces.darkCanvas === '#0D0E10'
      && r5Surfaces.minContrast >= 4.5
      && r6Icons.lightOp === 0.65 && r6Icons.darkOp === 0.58
      && r7Restore.readVis && r7Restore.webVis && r7Restore.linkVis && r7Restore.trVis,
      JSON.stringify({
        hasUserCssExt,
        blockCount: cssBlocks.length,
        r1BodyTail: r1SerifTokens.bodyTokens.slice(-2),
        r2aRoot,
        r2bBody,
        r3Widths,
        r4MinAA: Number(r4Slate.minContrast.toFixed(2)),
        r5MinAA: Number(r5Surfaces.minContrast.toFixed(2)),
        r6Icons,
        r7Restore,
      }));

    finish();
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
