#!/usr/bin/env node
/**
 * Aurora v3 — Cross-Engine Core Smoke Suite (Firefox + WebKit)
 * Sequentially verifies core 3-pane geometry, continuous reader measure,
 * article tables / code-copy / image lightbox, keyboard splitter, :target
 * dropdowns, Global #panel modal focus loop, native <select> fallback, and
 * mobile 375x812 drawer + scroll-away toolbar across non-Chromium engines.
 *
 * Usage:
 *   npm run verify:engines
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BASE, createReporter, getOutDir, login } from './v3-test-helpers.mjs';
import {
  checkFootnoteRoundTrip, checkGlobalPanelTags, checkReaderContinuity, checkReaderFootnotes, checkRowShareBackdrop,
} from './v3-ui-invariants.mjs';
import { checkReadingNavigation, waitForStream } from './v3-reading-navigation.mjs';
import { checkReadingActions } from './v3-reading-actions.mjs';
import { checkGallery } from './v3-lightbox.mjs';
import { checkPhoneList } from './v3-phone.mjs';

const require = createRequire(import.meta.url);
const { firefox, webkit } = require('@playwright/test');

const OUT = getOutDir('tests/.shots/engines');
const { check, finish } = createReporter('CROSS-ENGINE (Firefox + WebKit)');

async function runEngineSmoke(engineName, browserType) {
  const slug = engineName.toLowerCase();
  console.log(`\n--- [${engineName}] Launching headless smoke against ${BASE} ---`);
  const browser = await browserType.launch();
  let activePage = null;
  try {
    // 1. Desktop 1440x900 3-pane workspace, continuous measure, splitter, enhancements & Global focus loop
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    activePage = page;
    await login(page);
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });

    const shell = await page.evaluate(() => {
      const sheets = [...document.styleSheets].map((s) => s.href || '');
      const hdr = document.querySelector('header.header')?.getBoundingClientRect();
      const nav = document.querySelector('#global > nav.nav_menu')?.getBoundingClientRect();
      const aside = document.getElementById('aside_feed')?.getBoundingClientRect();
      const stream = document.getElementById('stream')?.getBoundingClientRect();
      return {
        noFrss: !sheets.some((h) => h.includes('_frss.css')),
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        rootOffsetH: document.scrollingElement.offsetHeight,
        innerH: window.innerHeight,
        chromeH: hdr && nav ? Math.round(hdr.height) === 46 && Math.round(nav.height) === 46 : false,
        asideW: aside ? Math.round(aside.width) : 0,
        streamLeft: stream ? Math.round(stream.left) : -1,
      };
    });

    // Isolate keyboard affordances from the delayed pointer activation.
    const keyboardRow = await page.evaluate(async () => {
      const header = document.querySelector('#stream .flux:not(.favorite) > ul.flux_header');
      const title = header.querySelector('a.item-element.title');
      const date = header.querySelector('.item-element.date');
      const star = header.querySelector('a.bookmark');
      const icon = star.querySelector('img.icon');
      const opacity = () => Number(getComputedStyle(icon).opacity);
      // Inline icons animate in Firefox. Floating icons can change display
      // immediately, with no transition to await.
      const settle = () => Promise.all(icon.getAnimations().map((animation) => animation.finished));
      const resting = opacity();
      const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
      title.focus({ preventScroll: true });
      await settle();
      const result = {
        focused: document.activeElement === title && !header.matches('.aurora-row-actions'),
        fine,
        starVisible: !!star.getClientRects().length,
        date: getComputedStyle(date).visibility,
        emphasized: opacity() > resting,
      };
      title.blur();
      await settle();
      result.restored = getComputedStyle(date).visibility === 'visible' && opacity() === resting;
      // Labels/share are optional in FreshRSS. Exercise the menu selector
      // separately without changing the account's display preferences.
      const extra = document.createElement('li');
      extra.className = 'item labels';
      extra.innerHTML = '<div class="dropdown"><a class="dropdown-toggle" href="#"></a></div>';
      header.append(extra);
      title.focus({ preventScroll: true });
      result.menu = !!extra.getClientRects().length && getComputedStyle(extra.firstElementChild).position === 'relative';
      title.blur();
      extra.remove();
      return result;
    });
    check(`${engineName}: Keyboard focus emphasizes ${keyboardRow.fine ? 'floating' : 'inline'} actions and restores the row on blur`,
      keyboardRow.focused && keyboardRow.starVisible && keyboardRow.menu && keyboardRow.emphasized &&
      keyboardRow.date === (keyboardRow.fine ? 'hidden' : 'visible') && keyboardRow.restored, JSON.stringify(keyboardRow));

    await waitForStream(page);
    await page.locator('#stream .flux .flux_header').first().click();
    await page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(120);
    await page.screenshot({ path: join(OUT, `${slug}-1440-light.png`) });

    const readerFlush = await page.evaluate(() => {
      const stream = document.getElementById('stream').getBoundingClientRect();
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const artR = art.getBoundingClientRect();
      return {
        pos: getComputedStyle(art).position,
        focused: art === document.activeElement,
        gap: Math.abs(artR.left - stream.right),
        w: Math.round(artR.width),
      };
    });
    check(`${engineName}: Desktop 1440px 3-pane zero _frss.css, 46px chrome, viewport root height & flush fixed right reader`,
      shell.noFrss && shell.overflowX <= 0 && Math.abs(shell.rootOffsetH - shell.innerH) <= 1
      && shell.chromeH && shell.asideW === 240
      && readerFlush.focused && readerFlush.pos === 'fixed' && readerFlush.gap <= 1.5 && readerFlush.w >= 360,
      JSON.stringify({ shell, readerFlush }));

    // 1B. Real 1440x430 auto_load_more pagination guard (A2): 0 premature loads at top, real 20->26 at bottom with all timestamps formatted
    const almCtx = await browser.newContext({ viewport: { width: 1440, height: 430 } });
    const almPage = await almCtx.newPage();
    await login(almPage);
    await almPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await almPage.waitForTimeout(220);
    const almTop = await almPage.evaluate(() => ({
      count: document.querySelectorAll('#stream .flux').length,
      hasLoadMore: !!document.getElementById('load_more'),
      offsetH: document.scrollingElement.offsetHeight,
      innerH: window.innerHeight,
    }));
    await almPage.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
    await almPage.waitForFunction(() => document.querySelectorAll('#stream .flux').length >= 26, null, { timeout: 8000 });
    await almPage.waitForTimeout(120);
    const almBottom = await almPage.evaluate(() => {
      const times = [...document.querySelectorAll('#stream ul.flux_header span.item-element.date > time[datetime]')];
      return {
        count: document.querySelectorAll('#stream .flux').length,
        formatted: times.filter((t) => !!t.dataset.auroraTs).length,
      };
    });
    await almCtx.close();
    check(`${engineName}: 1440x430 real auto_load_more stays 20 at top & loads 20->26 at bottom with formatted timestamps`,
      almTop.count === 20 && almTop.hasLoadMore && Math.abs(almTop.offsetH - almTop.innerH) <= 1
      && almBottom.count === 26 && almBottom.formatted === 26,
      JSON.stringify({ almTop, almBottom }));

    // 2. Continuous 1080 -> 1081px 3-pane prose measure (no -57px step drop)
    await page.evaluate(() => document.documentElement.style.setProperty('--list-w-pref', '640px'));
    await page.setViewportSize({ width: 1080, height: 900 });
    await page.waitForTimeout(80);
    const w1080 = await page.evaluate(() =>
      Math.round(document.querySelector('.flux.current.active > article.flux_content .text p').getBoundingClientRect().width)
    );
    await page.setViewportSize({ width: 1081, height: 900 });
    await page.waitForTimeout(80);
    const w1081 = await page.evaluate(() =>
      Math.round(document.querySelector('.flux.current.active > article.flux_content .text p').getBoundingClientRect().width)
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => document.documentElement.style.removeProperty('--list-w-pref'));
    await page.waitForTimeout(80);
    check(`${engineName}: Continuous 1080->1081px 3-pane prose width without drop`,
      w1080 >= 310 && w1081 >= w1080 - 2,
      JSON.stringify({ w1080, w1081 }));

    const continuous = await checkReaderContinuity(page);
    check(`${engineName}: Default reader grows smoothly across 1140–1240px`,
      continuous.ok, JSON.stringify(continuous.samples));

    // 3. Article enhancements: .table-wrapper 2-col 100% width, pinned .aurora-copy-btn + <br> newline copy,
    //    & keyboard Enter open / Escape close -> focus return on standalone zoomable image
    const enhancements = await page.evaluate(async () => {
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const tables = [...art.querySelectorAll('.text .table-wrapper > table')];
      const twoColWrap = tables[1]?.parentElement;
      const twoColTr = tables[1]?.querySelector('tr');
      const fillDelta = (twoColWrap && twoColTr)
        ? Math.abs(twoColTr.getBoundingClientRect().width - twoColWrap.clientWidth)
        : 999;
      const codeBlock = art.querySelector('.text .aurora-code-block');
      const pre = codeBlock?.querySelector('pre');
      const copyBtn = codeBlock?.querySelector('button.aurora-copy-btn');
      const rBefore = copyBtn ? copyBtn.getBoundingClientRect().right : -1;
      if (pre) pre.scrollLeft = 140;
      const rAfter = copyBtn ? copyBtn.getBoundingClientRect().right : -999;
      if (pre) pre.scrollLeft = 0;

      // Capture exact argument sent to writeText on <br>-separated code across Firefox & WebKit (B3)
      let capturedBrCopy = '';
      if (pre && copyBtn) {
        const origHtml = pre.innerHTML;
        const origClip = navigator.clipboard;
        const origWrite = origClip && origClip.writeText;
        try {
          pre.innerHTML = '<code>one<br>  two<br>three</code>';
          if (origClip) {
            origClip.writeText = (txt) => {
              capturedBrCopy = txt;
              return Promise.resolve();
            };
          }
          copyBtn.click();
          await new Promise((r) => setTimeout(r, 30));
        } finally {
          if (origClip && origWrite) origClip.writeText = origWrite;
          pre.innerHTML = origHtml;
        }
      }
      return {
        tableCount: tables.length,
        fillDelta,
        hasCopyBtn: !!copyBtn,
        copyBtnPinnedDelta: Math.abs(rAfter - rBefore),
        capturedBrCopy,
      };
    });

    // Test Space key on BOTH .aurora-copy-btn AND standalone figure img across Firefox & WebKit:
    // must NOT trigger FreshRSS SPACE -> go_website window.open (RG1)!
    await page.evaluate(() => {
      window.__auroraOpenCalls = [];
      window.__origWinOpen = window.open;
      window.open = (...args) => { window.__auroraOpenCalls.push(args[0]); return null; };
      const btn = document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn');
      if (btn) delete btn.dataset.state;
    });
    const copyBtnLoc = page.locator('.flux.current.active .aurora-code-block > button.aurora-copy-btn').first();
    await copyBtnLoc.focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() =>
      document.querySelector('.flux.current.active .aurora-code-block > button.aurora-copy-btn')?.dataset.state === 'copied'
    );

    const figImgLoc = page.locator('.flux.current.active > article.flux_content .text figure img').first();
    await figImgLoc.focus();
    await page.keyboard.press('Space');
    await page.waitForSelector('#aurora-lightbox:not([hidden])', { state: 'visible', timeout: 10000 });
    const lbOpen = await page.evaluate(() => {
      const lb = document.getElementById('aurora-lightbox');
      const cap = lb?.querySelector('.aurora-lightbox-caption')?.textContent?.trim() || '';
      return { open: !!(lb && !lb.hidden), hasCap: cap.length > 0 };
    });
    await page.keyboard.press('Escape');
    const lbClosed = await page.evaluate(() => {
      const openCalls = window.__auroraOpenCalls.length;
      window.open = window.__origWinOpen;
      delete window.__origWinOpen;
      delete window.__auroraOpenCalls;
      const lb = document.getElementById('aurora-lightbox');
      const figImg = document.querySelector('.flux.current.active > article.flux_content .text figure img');
      const stillActive = !!document.querySelector('.flux.current.active > article.flux_content');
      return { openCalls, closed: !!(lb && lb.hidden), stillActive, focusReturnedToImg: document.activeElement === figImg };
    });
    check(`${engineName}: .table-wrapper, Space .aurora-copy-btn (<br> newlines intact) & Space #aurora-lightbox open/return (0 window.open)`,
      enhancements.tableCount >= 2 && enhancements.fillDelta <= 2
      && enhancements.hasCopyBtn && enhancements.copyBtnPinnedDelta <= 1
      && enhancements.capturedBrCopy === 'one\n  two\nthree'
      && lbOpen.open && lbOpen.hasCap && lbClosed.openCalls === 0
      && lbClosed.closed && lbClosed.stillActive && lbClosed.focusReturnedToImg,
      JSON.stringify({ enhancements, lbOpen, lbClosed }));

    await checkGallery(page, check, engineName);
    await checkReadingActions(page, check, engineName);
    await checkReadingNavigation(page, check, engineName);

    // 4. Keyboard splitter resize (ArrowRight +24px & Home reset)
    await page.locator('#aurora-splitter').focus();
    const beforeSplit = await page.evaluate(() => Math.round(document.getElementById('stream').getBoundingClientRect().width));
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(80);
    const afterRight = await page.evaluate(() => ({
      w: Math.round(document.getElementById('stream').getBoundingClientRect().width),
      aria: Number(document.getElementById('aurora-splitter').getAttribute('aria-valuenow')),
    }));
    await page.keyboard.press('Home');
    await page.waitForTimeout(80);
    const afterHome = await page.evaluate(() => Math.round(document.getElementById('stream').getBoundingClientRect().width));
    check(`${engineName}: Keyboard splitter ArrowRight (+24px) & Home reset sync width and ARIA`,
      afterRight.w === beforeSplit + 24 && afterRight.aria === afterRight.w && afterHome === beforeSplit,
      JSON.stringify({ beforeSplit, afterRight, afterHome }));

    // 5. :target Configure dropdown open & Escape close
    await page.locator('header.header .item.configure a.dropdown-toggle').click();
    await page.waitForSelector('header.header .item.configure .dropdown-menu', { state: 'visible', timeout: 10000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
    const cfgHash = await page.evaluate(() => location.hash);
    check(`${engineName}: Header Configure :target dropdown opens & closes on Escape`, cfgHash === '#close', `hash=${cfgHash}`);

    // Keep account preferences unchanged. Use a real FreshRSS share menu
    // from a folded article as the optional row action until navigation.
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await waitForStream(page);
    await page.locator('#stream .flux_header').first().click();
    await page.locator('#stream .flux.current.active > article').waitFor();
    await page.locator('#stream .flux_header').nth(1).evaluate(header => {
      if (!header.querySelector(':scope > li.share')) {
        header.append(header.parentElement.querySelector(':scope > article > footer > ul > li.share'));
      }
    });
    await checkRowShareBackdrop(page, check, engineName);

    await page.goto(`${BASE}/i/?a=reader&state=3`, { waitUntil: 'networkidle' });
    await checkReaderFootnotes(page, check, engineName);

    // 6. Global view #panel keyboard Enter open -> Enter expand article -> Shift+Tab wrap scrolls tail into view (B1) -> Escape restore
    await page.setViewportSize({ width: 1440, height: 650 });
    await page.goto(`${BASE}/i/?a=global&state=3`, { waitUntil: 'networkidle' });
    const openerLoc = page.locator('main#stream.global .box.category', { hasText: '少数派精选' }).first().locator('.box-title a.open-panel');
    await openerLoc.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#overlay.visible #panel.visible .flux', { state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => document.activeElement?.matches('#panel .flux a.item-element.title'));
    await page.keyboard.press('Enter');
    await page.waitForSelector('#panel .flux.current.active > article.flux_content', { state: 'visible', timeout: 10000 });
    await page.locator('#overlay > a.close').focus();
    await page.keyboard.press('Shift+Tab');
    const globalModalOpen = await page.evaluate(() => {
      const overlay = document.getElementById('overlay');
      const panel = document.getElementById('panel');
      const mainGlobal = document.querySelector('main#stream.global');
      const hdr = document.querySelector('header.header');
      const ae = document.activeElement;
      const pr = panel.getBoundingClientRect();
      const ar = ae.getBoundingClientRect();
      return {
        bgInert: !!(mainGlobal?.inert && hdr?.inert),
        focusInsideOverlay: overlay.contains(ae),
        panelScrolled: panel.scrollTop > 1000,
        tailVisibleInPanel: ar.top >= pr.top - 2 && ar.bottom <= pr.bottom + 2,
      };
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    const globalModalClosed = await page.evaluate(() => {
      const overlay = document.getElementById('overlay');
      const mainGlobal = document.querySelector('main#stream.global');
      const ae = document.activeElement;
      return {
        closed: !overlay.classList.contains('visible'),
        bgRestored: !mainGlobal?.inert,
        focusRestoredToOpener: !!(ae && ae.classList.contains('open-panel')),
      };
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    check(`${engineName}: Global #panel Enter isolates background, expands article, scrolls Shift+Tab wrap target into view & restores opener`,
      globalModalOpen.bgInert && globalModalOpen.focusInsideOverlay
      && globalModalOpen.panelScrolled && globalModalOpen.tailVisibleInPanel
      && globalModalClosed.closed && globalModalClosed.bgRestored && globalModalClosed.focusRestoredToOpener,
      JSON.stringify({ globalModalOpen, globalModalClosed }));
    await checkGlobalPanelTags(page, check, engineName);

    // 7. Native <select> fallback on ?c=configure&a=display (non-base-select engines)
    await page.goto(`${BASE}/i/?c=configure&a=display`, { waitUntil: 'networkidle' });
    const selectFallback = await page.evaluate(() => {
      const sel = document.getElementById('topline_thumbnail');
      const r = sel?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        visible: !!(r && r.width >= 100 && r.height >= 30),
        optionCount: sel ? sel.options.length : 0,
      };
    });
    check(`${engineName}: Configure display native <select> fallback renders cleanly with zero overflow`,
      selectFallback.overflowX <= 0 && selectFallback.visible && selectFallback.optionCount >= 4,
      JSON.stringify(selectFallback));
    await ctx.close();
    activePage = null;

    // 8. Mobile 375x812 drawer, inline reading & single-frame secondary toolbar scroll-away
    const mCtx = await browser.newContext({ viewport: { width: 375, height: 812 },
      deviceScaleFactor: engineName === 'WebKit' ? 3 : 2 });
    const mPage = await mCtx.newPage();
    activePage = mPage;
    await login(mPage);
    await mPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });

    const source = mPage.locator('#stream .flux_header li.website a').first();
    const expected = await source.evaluate(a => new URL(a.href).searchParams.get('get'));
    await source.click();
    await mPage.waitForURL(url => url.searchParams.get('get') === expected);
    check(`${engineName}: Phone source opens the selected feed without expanding an article`,
      /^f_\d+$/.test(expected) && await mPage.locator('#stream .flux.current.active').count() === 0);
    await mPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });

    await mPage.locator('#global > nav.nav_menu .toggle_aside, #global > nav.nav_menu a[href*="#aside_feed"], #nav_menu_toggle_aside').first().click();
    await mPage.waitForTimeout(180);
    const drawerOpen = await mPage.evaluate(() => {
      const a = document.getElementById('aside_feed');
      return { visible: a.classList.contains('visible'), w: Math.round(a.getBoundingClientRect().width) };
    });
    await mPage.evaluate(() => document.getElementById('aside_feed')?.classList.remove('visible'));

    await waitForStream(mPage);
    await mPage.locator('#stream .flux .flux_header').first().click();
    await mPage.waitForSelector('#stream .flux.current.active > article.flux_content', { state: 'visible', timeout: 10000 });
    // Give the scroll handler and its animation frame separate turns so a
    // busy renderer cannot merge the downward and upward moves.
    const scrollFrame = y => mPage.evaluate(top => new Promise(resolve => {
      window.scrollTo(0, top);
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }), y);
    await scrollFrame(80);
    await scrollFrame(170);
    const hiddenDown = await mPage.evaluate(() => document.documentElement.classList.contains('aurora-mobile-nav-hidden'));
    await scrollFrame(150);
    const revealedUp = await mPage.evaluate(() => {
      const nav = document.querySelector('#global > nav.nav_menu');
      nav?.getAnimations().forEach((a) => a.finish());
      const art = document.querySelector('#stream .flux.current.active > article.flux_content');
      return {
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        inlinePos: getComputedStyle(art).position,
        font: getComputedStyle(art.querySelector('.text')).fontSize,
        revealed: !document.documentElement.classList.contains('aurora-mobile-nav-hidden'),
        pe: nav ? getComputedStyle(nav).pointerEvents : 'none',
      };
    });
    await mPage.screenshot({ path: join(OUT, `${slug}-375-reading-light.png`) });
    const trip = await checkFootnoteRoundTrip(mPage);
    check(`${engineName}: In-article footnotes preserve focus and return without a new tab`,
      trip.ok, JSON.stringify(trip));
    await checkPhoneList(mPage, check, engineName);
    await mCtx.close();
    activePage = null;
    check(`${engineName}: Mobile 375px drawer opens, inline article zero overflow & single-frame scroll-away toolbar reveals`,
      drawerOpen.visible && drawerOpen.w >= 260
      && hiddenDown && revealedUp.revealed && revealedUp.pe !== 'none'
      && revealedUp.inlinePos === 'static' && revealedUp.font === '16px' && revealedUp.overflowX <= 0,
      JSON.stringify({ drawerOpen, hiddenDown, revealedUp }));
  } catch (err) {
    if (activePage) {
      await activePage.screenshot({ path: join(OUT, `${slug}-failure.png`) }).catch(() => {});
    }
    throw err;
  } finally {
    await browser.close();
  }
}

async function main() {
  await runEngineSmoke('Firefox', firefox);
  await runEngineSmoke('WebKit', webkit);
  finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
