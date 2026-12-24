#!/usr/bin/env node
/**
 * Aurora v3 — Batch 2 Real-FreshRSS 1.31.0 Verification & Screenshot Suite.
 * Covers:
 *  - All shared dropdown menus (dynamic AJAX Labels + addItem, Article Tags,
 *    Share, Mark-read, Saved Queries, Sort, Configure, Mobile Search)
 *  - Live xExtension-MarkPreviousAsRead (native confirm + same-feed filter in zero-clone right pane)
 *  - Global view (desktop grid + mobile stack) + #overlay/#panel + 2-step Escape hierarchy
 *  - Advanced Search form, Search results, Tag management + #slider edit drawer
 *  - Desktop (1440x900) + Mobile (375x812) light/dark + interactive invariants
 */
import { checkActionAlignment, checkReadingEdges, checkReadingNavigation, waitForStream } from './v3-reading-navigation.mjs';
import { checkReadingActions, checkReadingFallbacks } from './v3-reading-actions.mjs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import {
  BASE,
  chromium,
  createReporter,
  getOutDir,
  login,
} from './v3-test-helpers.mjs';
import {
  checkRowVerticalAlignment,
  checkSingleFocusRing,
  checkNoControlOverlap,
} from './v3-ui-invariants.mjs';

const OUT = getOutDir('tests/.shots/b2');
const { check, finish } = createReporter('BATCH 2');

async function main() {
  const browser = await chromium.launch();
  try {
    // =========================================================================
    // 1. Desktop 1440x900 — Shared Dropdowns & MarkPreviousAsRead
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await page.emulateMedia({ colorScheme: 'light' });

    // Open 1st article (has tags, labels, share, MarkPreviousAsRead)
    await page.locator('#stream .flux .flux_header').first().click();
    await page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });
    await page.waitForSelector('.flux.current.active footer .mark-previous-as-read a', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(150);

    await checkReadingActions(page, check, 'Chromium');

    // 1A. Footer bar alignment, single-line fit & non-overlap (with MarkPreviousAsRead injected)
    const footerOverlap = await checkNoControlOverlap(
      page,
      '.flux.current.active > article.flux_content > footer > ul.horizontal-list.bottom',
      ':scope > li.item > a, :scope > li.item > .dropdown > .dropdown-toggle',
      {
        minCount: 3,
        requiredSelectors: ['.mark-previous-as-read a', 'li.item.labels a.dropdown-toggle', 'li.item.share a.dropdown-toggle'],
      }
    );
    const footerH = await page.locator('.flux.current.active > article.flux_content > footer').evaluate((el) => Math.round(el.getBoundingClientRect().height));
    check('Article footer bar (incl. MarkPreviousAsRead) single-line & zero overlap',
      footerOverlap.ok && footerH <= 46,
      JSON.stringify({ ...footerOverlap, footerH }));

    // 1B. Dynamic AJAX "My labels" dropdown (regression for stray checkbox, 2-col wrap, datalist arrow)
    const labelsToggle = page.locator('.flux.current.active > article.flux_content > footer li.item.labels a.dropdown-toggle');
    await labelsToggle.click();
    await page.waitForSelector('.flux.current.active > article.flux_content > footer li.item.labels .dropdown-menu-scrollable li.item.addItem', {
      state: 'visible',
      timeout: 5000,
    });
    await page.waitForTimeout(150);

    const labelsAudit = await page.evaluate(() => {
      const menu = document.querySelector('.flux.current.active > article.flux_content > footer li.item.labels .dropdown-menu');
      const hiddenHook = menu.querySelector('.checkboxNewTag');
      const hookDisplay = hiddenHook ? getComputedStyle(hiddenHook).display : 'missing';
      const labelRows = [...menu.querySelectorAll('.dropdown-menu-scrollable > li.item:not(.addItem)')];
      const tops = labelRows.map((li) => Math.round(li.getBoundingClientRect().top));
      let strictlyStacked = labelRows.length >= 2;
      for (let i = 1; i < tops.length; i++) {
        if (tops[i] <= tops[i - 1] + 15) strictlyStacked = false;
      }
      const r = menu.getBoundingClientRect();
      return {
        hookDisplay,
        rowCount: labelRows.length,
        tops,
        strictlyStacked,
        inViewport: r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth,
      };
    });
    check('Dynamic Labels menu: .checkboxNewTag hidden, single-column rows, unclipped',
      labelsAudit.hookDisplay === 'none' && labelsAudit.strictlyStacked && labelsAudit.inViewport,
      JSON.stringify(labelsAudit));

    const labelFocusRing = await checkSingleFocusRing(
      page,
      '.flux.current.active > article.flux_content > footer li.item.labels input.newTag'
    );
    check('Dynamic Labels addItem input draws single outer focus ring', labelFocusRing.ok, JSON.stringify(labelFocusRing));

    const addAlign = await checkRowVerticalAlignment(page, {
      rowSelector: '.flux.current.active > article.flux_content > footer li.item.labels li.item.addItem .stick',
      childSelectors: ['input.newTag', 'button.btn'],
      maxDeltaPx: 1.2,
    });
    check('Dynamic Labels addItem input & + button vertically aligned', addAlign.ok, JSON.stringify(addAlign));

    const lmBox = await page.locator('.flux.current.active > article.flux_content > footer li.item.labels .dropdown-menu').boundingBox();
    if (lmBox) {
      await page.screenshot({
        path: join(OUT, 'closeup-labels-menu.png'),
        clip: {
          x: Math.max(0, lmBox.x - 16),
          y: Math.max(0, lmBox.y - 16),
          width: Math.min(1440, lmBox.width + 32),
          height: lmBox.height + 32,
        },
      });
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);

    // 1C. Share dropdown
    await page.locator('.flux.current.active > article.flux_content > footer li.item.share a.dropdown-toggle').click();
    await page.waitForTimeout(150);
    const shareCheck = await page.evaluate(() => {
      const m = document.querySelector('.flux.current.active > article.flux_content > footer li.item.share .dropdown-menu');
      if (!m) return { ok: false };
      const r = m.getBoundingClientRect();
      const items = [...m.querySelectorAll('li.item.share')];
      const tops = items.map((li) => Math.round(li.getBoundingClientRect().top));
      const stacked = items.length >= 2 && tops.every((t, i) => i === 0 || t > tops[i - 1] + 15);
      return { ok: r.height > 60 && stacked && r.top >= 0 && r.right <= window.innerWidth, count: items.length, tops };
    });
    check('Share dropdown renders single-column targets unclipped', shareCheck.ok, JSON.stringify(shareCheck));
    const smBox = await page.locator('.flux.current.active > article.flux_content > footer li.item.share .dropdown-menu').boundingBox();
    if (smBox) {
      await page.screenshot({
        path: join(OUT, 'closeup-share-menu.png'),
        clip: { x: Math.max(0, smBox.x - 16), y: Math.max(0, smBox.y - 16), width: smBox.width + 32, height: smBox.height + 32 },
      });
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);

    // 1D. Top bar dropdowns: Mark-read, Queries, Sort, Configure
    for (const [name, toggleSel, menuSel] of [
      ['Mark-read dropdown', '#nav_menu_read a.dropdown-toggle', '#nav_menu_read .dropdown-menu'],
      ['Saved Queries dropdown', '#toggle-userqueries', '#nav_menu_queries .dropdown-menu'],
      ['Sort dropdown', '#toggle-order', '#nav_menu_sort .dropdown-menu'],
      ['Configure gear dropdown', 'header.header .item.configure a.dropdown-toggle', 'header.header .item.configure .dropdown-menu'],
    ]) {
      await page.locator(toggleSel).click();
      await page.waitForTimeout(150);
      const res = await page.evaluate((sel) => {
        const m = document.querySelector(sel);
        if (!m) return { ok: false };
        const r = m.getBoundingClientRect();
        return {
          ok: r.width > 120 && r.height > 40 && r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        };
      }, menuSel);
      check(`${name} visible & unclipped`, res.ok, JSON.stringify(res));
      if (name === 'Configure gear dropdown') {
        await page.screenshot({ path: join(OUT, 'desktop-1440-configure-menu.png') });
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
    }

    // 1E. Live xExtension-MarkPreviousAsRead test in zero-clone right pane!
    // The third story in feed 1 (少数派精选) has preceding unread stories
    // in that feed and in other feeds. Opening either can consume the fixture.
    // First click: DISMISS native confirm -> nothing marked read.
    // Second click: ACCEPT native confirm -> ONLY preceding feed-1 articles marked read, other feeds stay unread!
    const targetFlux = page.locator('#stream .flux[data-feed="1"]').nth(2);
    await targetFlux.locator('.flux_header').click();
    await page.waitForTimeout(250);
    const beforeMpr = await page.evaluate(() => {
      const target = document.querySelector('#stream .flux.current.active');
      const feedId = target.dataset.feed;
      let prevSameUnread = 0;
      let prevOtherUnread = 0;
      let p = target.previousElementSibling;
      while (p) {
        if (p.classList.contains('flux') && p.classList.contains('not_read')) {
          if (p.dataset.feed === feedId) prevSameUnread++;
          else prevOtherUnread++;
        }
        p = p.previousElementSibling;
      }
      return { feedId, prevSameUnread, prevOtherUnread };
    });

    check('MarkPreviousAsRead precondition: both same-feed and other-feed preceding unreads exist',
      beforeMpr.prevSameUnread >= 1 && beforeMpr.prevOtherUnread >= 1,
      JSON.stringify(beforeMpr));

    let dismissedMsg = '';
    page.once('dialog', async (d) => {
      dismissedMsg = d.message();
      await d.dismiss();
    });
    await page.locator('.flux.current.active footer .mark-previous-as-read a').click();
    await page.waitForTimeout(250);

    const afterDismiss = await page.evaluate(() => {
      const target = document.querySelector('#stream .flux.current.active');
      const feedId = target.dataset.feed;
      let prevSameUnread = 0;
      let p = target.previousElementSibling;
      while (p) {
        if (p.classList.contains('flux') && p.classList.contains('not_read') && p.dataset.feed === feedId) prevSameUnread++;
        p = p.previousElementSibling;
      }
      return prevSameUnread;
    });
    check('MarkPreviousAsRead: dismiss confirm leaves preceding articles unread',
      dismissedMsg.length > 0 && afterDismiss === beforeMpr.prevSameUnread,
      `msg="${dismissedMsg.slice(0, 40)}" before=${beforeMpr.prevSameUnread} afterDismiss=${afterDismiss}`);

    let acceptedMsg = '';
    page.once('dialog', async (d) => {
      acceptedMsg = d.message();
      await d.accept();
    });
    await page.locator('.flux.current.active footer .mark-previous-as-read a').click();
    await page.waitForTimeout(450);

    const markFeedback = await page.locator('.flux.current.active footer .mark-previous-as-read a').evaluate(el =>
      /\d/.test(el.title) && el.title === el.textContent.trim() && el.title === el.getAttribute('aria-label'));
    check('MarkPreviousAsRead exposes the updated count to keyboard and screen reader users', markFeedback);
    const afterAccept = await page.evaluate(() => {
      const target = document.querySelector('#stream .flux.current.active');
      const feedId = target.dataset.feed;
      let prevSameUnread = 0;
      let prevOtherUnread = 0;
      let p = target.previousElementSibling;
      while (p) {
        if (p.classList.contains('flux') && p.classList.contains('not_read')) {
          if (p.dataset.feed === feedId) prevSameUnread++;
          else prevOtherUnread++;
        }
        p = p.previousElementSibling;
      }
      return { prevSameUnread, prevOtherUnread };
    });
    check('MarkPreviousAsRead: accept marks ONLY same-feed preceding unread & preserves other feeds',
      acceptedMsg.length > 0 && beforeMpr.prevSameUnread > 0 && beforeMpr.prevOtherUnread > 0 && afterAccept.prevSameUnread === 0 && afterAccept.prevOtherUnread === beforeMpr.prevOtherUnread,
      JSON.stringify({ beforeMpr, afterAccept }));

    // 1F. Share menu clipboard button .ok / .error visual feedback (FreshRSS main.js:1534)
    await page.locator('.flux.current.active footer .item.share > .dropdown > a.dropdown-toggle').click();
    await page.waitForTimeout(150);
    const clipFeedback = await page.evaluate(() => {
      const btn = document.querySelector('.flux.current.active footer .item.share .dropdown-menu li.item.share > button');
      if (!btn) return null;
      btn.classList.add('ok');
      const okAfter = getComputedStyle(btn, '::after').content;
      const okColor = getComputedStyle(btn).color;
      // Real FreshRSS keeps .ok when a later write fails and adds .error -> .ok.error must show ! (not ✓)
      btn.classList.add('error');
      const bothAfter = getComputedStyle(btn, '::after').content;
      const bothColor = getComputedStyle(btn).color;
      btn.classList.remove('ok');
      const errAfter = getComputedStyle(btn, '::after').content;
      const errColor = getComputedStyle(btn).color;
      btn.classList.remove('error');
      return { okAfter, bothAfter, errAfter, distinctColor: okColor !== errColor && bothColor === errColor };
    });
    check('Share menu clipboard button .ok / .ok.error / .error feedback renders visible status badge',
      !!(clipFeedback && clipFeedback.okAfter.includes('✓') && clipFeedback.bothAfter.includes('!') && clipFeedback.errAfter.includes('!') && clipFeedback.distinctColor),
      JSON.stringify(clipFeedback));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);

    await checkReadingFallbacks(page, check);
    await checkActionAlignment(page, check);
    await checkReadingNavigation(page, check, 'Chromium');
    await checkReadingEdges(page, check);

    const hd = await browser.newContext({ viewport: { width: 1680, height: 900 }, deviceScaleFactor: 2 });
    try {
      const hdPage = await hd.newPage();
      await login(hdPage);
      await checkActionAlignment(hdPage, check);
    } finally {
      await hd.close();
    }

    // =========================================================================
    // 2. Global View (1440x900) + #overlay/#panel + 2-Step Escape Hierarchy
    // =========================================================================
    await page.goto(`${BASE}/i/?a=global&state=3`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);

    const globalGrid = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('main#stream.global .box.category')];
      const lefts = new Set(boxes.map((b) => Math.round(b.getBoundingClientRect().left)));
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        boxCount: boxes.length,
        cols: lefts.size,
      };
    });
    check('Global view 1440px multi-column grid & zero overflow',
      globalGrid.overflowX <= 0 && globalGrid.boxCount >= 3 && globalGrid.cols >= 2,
      JSON.stringify(globalGrid));

    const globalRowAlign = await checkRowVerticalAlignment(page, {
      rowSelector: 'main#stream.global li.item.feed',
      childSelectors: ['img.favicon', 'a.item-title'],
      maxDeltaPx: 1.5,
    });
    check('Global view feed row favicon & title vertically aligned', globalRowAlign.ok, JSON.stringify(globalRowAlign));

    const globalErrAlign = await page.evaluate(() => {
      const errLi = document.querySelector('main#stream.global li.item.feed.error');
      const okLi = errLi?.parentElement?.querySelector('li.item.feed:not(.error)');
      if (!errLi || !okLi) return null;
      const errA = errLi.querySelector('a.item-title');
      const okA = okLi.querySelector('a.item-title');
      return {
        deltaLeft: Number(Math.abs(errA.getBoundingClientRect().left - okA.getBoundingClientRect().left).toFixed(2)),
        beforeContent: getComputedStyle(errA, '::before').content,
        afterContent: getComputedStyle(errLi, '::after').content,
      };
    });
    check('Global view error feed dot sits on right edge & title left-aligns with normal feeds',
      !!(globalErrAlign && globalErrAlign.deltaLeft <= 0.5 && globalErrAlign.beforeContent === 'none' && globalErrAlign.afterContent === '""'),
      JSON.stringify(globalErrAlign));

    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'global-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'global-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // Open category modal #panel containing Feed #1 "少数派精选" (holds long-form stress Article #1 with <pre> & END_OF_LONG_ARTICLE_MARKER)
    const longCatBox = page.locator('main#stream.global .box.category', { hasText: '少数派精选' }).first();
    await longCatBox.locator('.box-title a.open-panel').click();
    await page.waitForSelector('#panel.visible .flux', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(200);

    // Advisory A3: opening folded Global #panel.hide_posts must NOT eagerly wrap tables in unopened hidden articles
    const foldedPanelTableWrappers = await page.evaluate(() => ({
      panelHidePosts: document.getElementById('panel')?.classList.contains('hide_posts') || false,
      wrappedCountBeforeOpen: document.querySelectorAll('#panel .table-wrapper').length,
    }));
    check('Global #panel.hide_posts defers .table-wrapper creation until an article is actually opened',
      foldedPanelTableWrappers.panelHidePosts && foldedPanelTableWrappers.wrappedCountBeforeOpen === 0,
      JSON.stringify(foldedPanelTableWrappers));

    // Print regression: Global #panel open with NO active article prints the category list (never a blank page!)
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    let listPrintText = '';
    try {
      const listPdfBuf = await page.pdf({ format: 'A4', printBackground: true });
      listPrintText = execFileSync('pdftotext', ['-', '-'], { input: listPdfBuf, encoding: 'utf8' });
    } finally {
      await page.emulateMedia({ media: 'screen', colorScheme: 'light' });
    }
    check('Global #panel print without active article outputs category list (non-blank PDF)',
      listPrintText.includes('深入打磨 CSS 单引擎主题') && listPrintText.trim().length > 100,
      JSON.stringify({ textLen: listPrintText.trim().length }));

    // Click long-form Article #1 inside #panel -> verify inline expansion & compact relative time
    await page.locator('#panel .flux', { hasText: '深入打磨 CSS 单引擎主题' }).first().locator('.flux_header').click();
    await page.waitForSelector('#panel .flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(150);

    const panelCheck = await page.evaluate(() => {
      const panel = document.getElementById('panel');
      const art = panel.querySelector('.flux.current.active > article.flux_content');
      const timeEl = panel.querySelector('ul.flux_header span.item-element.date > time');
      return {
        panelVisible: panel.classList.contains('visible'),
        artPos: art ? getComputedStyle(art).position : null,
        artH: art ? Math.round(art.getBoundingClientRect().height) : 0,
        timeW: timeEl ? Math.round(timeEl.getBoundingClientRect().width) : 999,
        timeTxt: timeEl?.textContent?.trim() || '',
      };
    });
    check('Global #panel renders inline article & compact relative time',
      panelCheck.panelVisible && panelCheck.artPos === 'static' && panelCheck.artH > 120 && panelCheck.timeW < 60,
      JSON.stringify(panelCheck));

    // Print regression inside Global #panel under dark OS: inherits light tokens across h1/h2/th/text,
    // restyles <pre> to ink-friendly light paper, wraps 8-column phrase-header tables onto A4 without
    // truncating right columns (B2), and streams PDF via stdin to pdftotext to verify all markers.
    await page.evaluate(() => {
      const flux = document.querySelector('#panel .flux.current.active');
      const text = flux.querySelector('article.flux_content .text');
      const holder = document.createElement('div');
      holder.id = 'aurora-print-8col-probe';
      const ths = Array.from({ length: 8 }, (_, i) => `<th>Quarterly operating results for region ${i + 1}</th>`).join('');
      const tds = Array.from({ length: 8 }, (_, i) => `<td>Z${i + 1}Q</td>`).join('');
      holder.innerHTML = `<table><thead><tr>${ths}</tr></thead><tbody><tr>${tds}</tr></tbody></table>`;
      text.appendChild(holder);
      flux.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
    });
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    const globalPrintStyle = await page.evaluate(() => {
      const ov = document.getElementById('overlay');
      const panel = document.getElementById('panel');
      const stream = document.querySelector('main#stream.global');
      const art = panel.querySelector('.flux.current.active > article.flux_content');
      const h1 = art?.querySelector('header h1.title');
      const h2 = art?.querySelector('.text h2');
      const th = art?.querySelector('.text th');
      const pre = art?.querySelector('.text pre');
      const text = art?.querySelector('.text');
      return {
        ovPos: getComputedStyle(ov).position,
        panelPos: getComputedStyle(panel).position,
        panelOverflow: getComputedStyle(panel).overflowY,
        panelH: Math.round(panel.getBoundingClientRect().height),
        streamDisplay: getComputedStyle(stream).display,
        h1Color: h1 ? getComputedStyle(h1).color : null,
        h2Color: h2 ? getComputedStyle(h2).color : null,
        thColor: th ? getComputedStyle(th).color : null,
        thBg: th ? getComputedStyle(th).backgroundColor : null,
        preBg: pre ? getComputedStyle(pre).backgroundColor : null,
        preColor: pre ? getComputedStyle(pre).color : null,
        textColor: text ? getComputedStyle(text).color : null,
      };
    });
    let pdfPages = 0;
    let pdfMarkerOk = false;
    let pdfColsDetail = {};
    try {
      const pdfBuf = await page.pdf({ format: 'A4', printBackground: true });
      pdfPages = (pdfBuf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
      const pdfText = execFileSync('pdftotext', ['-', '-'], { input: pdfBuf, encoding: 'utf8' });
      const compactPdfText = pdfText.replace(/\s+/g, '');
      pdfMarkerOk = compactPdfText.includes('END_OF_LONG_ARTICLE_MARKER');
      pdfColsDetail = {
        z1: pdfText.includes('Z1Q'),
        z8: pdfText.includes('Z8Q'),
        lastCol: compactPdfText.includes('LAST_COL_OK_1'),
      };
    } finally {
      await page.emulateMedia({ media: 'screen', colorScheme: 'light' });
      await page.evaluate(() => document.getElementById('aurora-print-8col-probe')?.remove());
    }
    check('Global #panel dark-OS @media print uses light ink on h1/h2/th/text, prints all 8 table columns on A4 & paginates full article',
      globalPrintStyle.ovPos === 'static' && globalPrintStyle.panelPos === 'static'
      && globalPrintStyle.panelOverflow === 'visible' && globalPrintStyle.streamDisplay === 'none'
      && globalPrintStyle.h1Color === 'rgb(31, 29, 26)' && globalPrintStyle.h2Color === 'rgb(31, 29, 26)'
      && globalPrintStyle.thColor === 'rgb(75, 70, 61)' && globalPrintStyle.thBg === 'rgb(242, 238, 229)'
      && globalPrintStyle.textColor === 'rgb(31, 29, 26)'
      && globalPrintStyle.preBg === 'rgb(246, 246, 246)' && globalPrintStyle.preColor === 'rgb(17, 17, 17)'
      && pdfPages >= 2 && pdfMarkerOk && pdfColsDetail.z1 && pdfColsDetail.z8 && pdfColsDetail.lastCol,
      JSON.stringify({ globalPrintStyle, pdfPages, pdfMarkerOk, pdfColsDetail }));

    await page.screenshot({ path: join(OUT, 'global-panel-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'global-panel-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // 2-Step Escape test inside #panel: open inner Labels dropdown -> Esc #1 closes dropdown ONLY -> Esc #2 closes #panel
    await page.locator('#panel .flux.current.active > article.flux_content > footer li.item.labels a.dropdown-toggle').click();
    await page.waitForSelector('#panel .flux.current.active > article.flux_content > footer li.item.labels .dropdown-menu', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(180);
    const afterEsc1 = await page.evaluate(() => ({
      hash: location.hash,
      panelStillOpen: document.getElementById('panel').classList.contains('visible'),
    }));
    check('Global #panel Esc #1 closes inner dropdown without closing #panel',
      afterEsc1.hash === '#close' && afterEsc1.panelStillOpen,
      JSON.stringify(afterEsc1));

    await page.keyboard.press('Escape');
    const afterEsc2 = await page.evaluate(() => {
      const panel = document.getElementById('panel');
      const overlay = document.getElementById('overlay');
      const pst = getComputedStyle(panel);
      const ost = getComputedStyle(overlay);
      const centerHit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      const blockedByShell = !!(centerHit && (panel.contains(centerHit) || overlay.contains(centerHit)));
      return {
        panelClosed: !panel.classList.contains('visible'),
        panelVis: pst.visibility,
        panelOpacity: pst.opacity,
        overlayVis: ost.visibility,
        exitAnims: panel.getAnimations().length + overlay.getAnimations().length,
        blockedByShell,
      };
    });
    check('Global #panel Esc #2 closes immediately without blank shell intercepting clicks',
      afterEsc2.panelClosed && afterEsc2.panelVis === 'hidden' && parseFloat(afterEsc2.panelOpacity) === 0 && afterEsc2.overlayVis === 'hidden' && afterEsc2.exitAnims === 0 && !afterEsc2.blockedByShell,
      JSON.stringify(afterEsc2));

    // The Global panel scrolls independently inside its own bounds.
    await page.setViewportSize({ width: 1024, height: 420 });
    const books = page.locator('main#stream.global .box.category', { hasText: 'Paper & Ink' }).first();
    await books.locator('.box-title a.open-panel').click();
    const tagRow = page.locator('#panel.visible .flux').filter({ hasText: '13 标签' }).first();
    await tagRow.locator('.flux_header a.title').click();
    const tagsFooter = tagRow.locator(':scope > article > footer .tags');
    const tagButton = tagsFooter.locator('.dropdown-toggle');
    await tagButton.evaluate(a => a.scrollIntoView({ block: 'center' }));
    await tagButton.click();
    const tagMenu = tagsFooter.locator('.dropdown-menu');
    await tagMenu.waitFor();
    await page.waitForTimeout(200);
    const reach = await tagMenu.evaluate(el => {
      const panel = el.closest('#panel');
      const rect = el.getBoundingClientRect();
      const tags = el.querySelectorAll('a');
      const hit = link => {
        const r = link.getBoundingClientRect();
        return link.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      };
      el.scrollTop = 0;
      const first = hit(tags[0]);
      el.scrollTop = el.scrollHeight;
      return { count: tags.length, first, last: hit(tags[tags.length - 1]), scroll: el.scrollTop,
        inside: rect.top >= panel.getBoundingClientRect().top &&
          rect.bottom <= panel.getBoundingClientRect().bottom };
    });
    check('Global panel keeps all 13 footer tags reachable within its own bounds',
      reach.count === 13 && reach.first && reach.last && reach.scroll > 0 && reach.inside, JSON.stringify(reach));
    await page.setViewportSize({ width: 1440, height: 900 });

    // =========================================================================
    // 3. Search Page, Search Results, Tag Management + #slider (1440x900)
    // =========================================================================
    await page.goto(`${BASE}/i/?c=search&a=index`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const searchFormCheck = await page.evaluate(() => {
      const mobileNav = document.querySelector('nav.nav_menu.nav_mobile');
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        mobileNavDisplay: mobileNav ? getComputedStyle(mobileNav).display : 'none',
        hasMainPost: !!document.querySelector('main.post'),
      };
    });
    check('Search page desktop hides .nav_mobile & zero overflow',
      searchFormCheck.overflowX <= 0 && searchFormCheck.mobileNavDisplay === 'none' && searchFormCheck.hasMainPost,
      JSON.stringify(searchFormCheck));
    await page.screenshot({ path: join(OUT, 'search-form-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'search-form-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // Search results stream
    await page.goto(`${BASE}/i/?state=3&search=CSS`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const searchResCount = await page.locator('#stream .flux').count();
    check('Search results stream renders matching articles cleanly', searchResCount >= 1, `matches=${searchResCount}`);
    await page.locator('#stream .flux .flux_header').first().click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(OUT, 'search-results-1440-light.png') });

    // Tag management page + #slider edit drawer
    await page.goto(`${BASE}/i/?c=tag&a=index`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const tagPageCheck = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      tagCount: document.querySelectorAll('#tagsList > li').length,
      mobileNavDisplay: getComputedStyle(document.querySelector('nav.nav_menu.nav_mobile')).display,
    }));
    check('Tag management page desktop renders #tagsList cleanly',
      tagPageCheck.overflowX <= 0 && tagPageCheck.tagCount >= 4 && tagPageCheck.mobileNavDisplay === 'none',
      JSON.stringify(tagPageCheck));
    await page.screenshot({ path: join(OUT, 'tag-1440-light.png') });

    // Click first tag gear -> open #slider
    await page.locator('#tagsList a.open-slider').first().click();
    await page.waitForSelector('#slider.active form', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(250);
    const sliderCheck = await page.evaluate(() => {
      const s = document.getElementById('slider');
      const imp = s.querySelector('button.btn-important');
      const att = s.querySelector('button.btn-attention');
      return {
        w: Math.round(s.getBoundingClientRect().width),
        impBg: imp ? getComputedStyle(imp).backgroundColor : '',
        attBg: att ? getComputedStyle(att).backgroundColor : '',
        overflowX: s.scrollWidth - s.clientWidth,
      };
    });
    check('Tag #slider edit form opens with distinct Submit vs Danger colors & zero overflow',
      sliderCheck.w >= 400 && sliderCheck.impBg !== sliderCheck.attBg && sliderCheck.overflowX <= 1,
      JSON.stringify(sliderCheck));
    await page.screenshot({ path: join(OUT, 'tag-slider-1440-light.png') });

    // =========================================================================
    // 4. Mobile First-Class Checks (375x812 cold context)
    // =========================================================================
    const mCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const mPage = await mCtx.newPage();
    await login(mPage);
    await mPage.emulateMedia({ colorScheme: 'light' });

    // 4A. Mobile Global view + #panel
    await mPage.goto(`${BASE}/i/?a=global&state=3`, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(150);
    const mGlobalOv = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Mobile 375px Global view zero horizontal overflow', mGlobalOv <= 0, `overflowX=${mGlobalOv}`);
    await mPage.screenshot({ path: join(OUT, 'global-375-light.png') });

    await mPage.locator('main#stream.global .box.category .box-title a.open-panel').first().click();
    await mPage.waitForSelector('#panel.visible .flux', { state: 'visible', timeout: 5000 });
    await mPage.waitForTimeout(200);
    const mPanelOv = await mPage.evaluate(() => {
      const p = document.getElementById('panel');
      return { panelOv: p.scrollWidth - p.clientWidth, closeVis: getComputedStyle(document.querySelector('#overlay > a.close img.icon')).display !== 'none' };
    });
    check('Mobile 375px Global #panel zero overflow & visible close icon', mPanelOv.panelOv <= 1 && mPanelOv.closeVis, JSON.stringify(mPanelOv));
    await mPage.screenshot({ path: join(OUT, 'global-panel-375-light.png') });
    await mPage.locator('#overlay > a.close').click({ position: { x: 358, y: 20 } });
    await mPage.waitForTimeout(200);

    // 4B. Mobile article footer Labels bottom sheet + single focus ring
    await mPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await mPage.locator('#stream .flux .flux_header').first().click();
    await mPage.waitForSelector('#stream .flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });
    await mPage.locator('#stream .flux.current.active > article.flux_content > footer li.item.labels a.dropdown-toggle').scrollIntoViewIfNeeded();
    await mPage.locator('#stream .flux.current.active > article.flux_content > footer li.item.labels a.dropdown-toggle').click();
    await mPage.waitForSelector('#stream .flux.current.active > article.flux_content > footer li.item.labels li.item.addItem', { state: 'visible', timeout: 5000 });
    await mPage.waitForTimeout(150);
    const mLabelFocus = await checkSingleFocusRing(
      mPage,
      '#stream .flux.current.active > article.flux_content > footer li.item.labels input.newTag'
    );
    check('Mobile 375px Labels sheet single focus ring & unclipped', mLabelFocus.ok, JSON.stringify(mLabelFocus));
    await mPage.screenshot({ path: join(OUT, 'mobile-375-labels-sheet.png') });

    // 4C. Mobile Search & Tag pages + 1st-click nav_mobile settings drawer!
    await mPage.goto(`${BASE}/i/?c=search&a=index`, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(150);
    const mSearchOv = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Mobile 375px Search form zero horizontal overflow', mSearchOv <= 0, `overflowX=${mSearchOv}`);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-search-light.png') });

    // 1st click on nav_mobile drawer button MUST open nav.nav-list.aside immediately!
    await mPage.locator('nav.nav_menu.nav_mobile #nav_menu_toggle_aside button').click();
    await mPage.waitForTimeout(220);
    const mNavDrawer = await mPage.evaluate(() => {
      const a = document.getElementById('aside_feed');
      return { visible: a.classList.contains('visible'), w: Math.round(a.getBoundingClientRect().width) };
    });
    check('Mobile 375px management nav_mobile drawer opens on 1st click', mNavDrawer.visible && mNavDrawer.w >= 260, JSON.stringify(mNavDrawer));
    await mPage.screenshot({ path: join(OUT, 'mobile-375-nav-drawer.png') });

    // =========================================================================
    // 5. Real FreshRSS Display Settings Round-Trip: topline_read toggle,
    //    topline_thumbnail ratios, websitename narrow floor & crowded row wrap (B1 / A4 / A5)
    // =========================================================================
    const readDisplayPrefsSnapshot = async () => {
      const resp = await page.goto(`${BASE}/i/?c=configure&a=display`, { waitUntil: 'networkidle' });
      if (!resp || !resp.ok()) {
        throw new Error(`Display preferences GET failed with HTTP ${resp ? resp.status() : 'no-response'}`);
      }
      return page.evaluate(() => {
        const thumbEl = document.querySelector('#topline_thumbnail');
        const webEl = document.querySelector('#topline_website');
        const readEl = document.querySelector('input[name="topline_read"]');
        const sumEl = document.querySelector('input[name="topline_summary"]');
        const lblEl = document.querySelector('input[name="topline_myLabels"]');
        const shrEl = document.querySelector('input[name="topline_sharing"]');
        if (!thumbEl || !webEl || !readEl || !sumEl || !lblEl || !shrEl) {
          throw new Error('Missing required display preference form controls on ?c=configure&a=display');
        }
        return {
          thumb: thumbEl.value,
          website: webEl.value,
          read: readEl.checked,
          summary: sumEl.checked,
          myLabels: lblEl.checked,
          sharing: shrEl.checked,
        };
      });
    };

    const setDisplayPrefs = async ({
      thumb = 'none',
      website = 'full',
      read = true,
      summary = false,
      myLabels = false,
      sharing = false,
    }) => {
      await page.goto(`${BASE}/i/?c=configure&a=display`, { waitUntil: 'networkidle' });
      await page.locator('#topline_thumbnail').selectOption(thumb);
      await page.locator('#topline_website').selectOption(website);
      for (const [name, wanted] of [
        ['topline_read', read],
        ['topline_summary', summary],
        ['topline_myLabels', myLabels],
        ['topline_sharing', sharing],
      ]) {
        const cb = page.locator(`input[name="${name}"]`);
        if ((await cb.count()) > 0 && (await cb.isChecked()) !== wanted) {
          await cb.click();
        }
      }
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle' }),
        page.locator('main.post form button[type="submit"]').first().click(),
      ]);
      await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    };

    const initialDisplayPrefs = await readDisplayPrefsSnapshot();
    try {
      // 5A. Disabling topline_read removes a.item-element.read across non-empty stream; re-enabling restores every row (A5)
      await setDisplayPrefs({ ...initialDisplayPrefs, thumb: 'none', website: 'full', read: false, summary: false });
      const fluxCountOff = await page.locator('#stream .flux ul.flux_header').count();
      const readOffCount = await page.locator('#stream .flux ul.flux_header a.item-element.read').count();

      // 5B. Portrait thumbnails (compact) + topline_read=true restoration + empty collapse on text-only article ("无图纯文本条目")
      await setDisplayPrefs({ ...initialDisplayPrefs, thumb: 'portrait', website: 'full', read: true, summary: false });
      const fluxCountOn = await page.locator('#stream .flux ul.flux_header').count();
      const readOnCount = await page.locator('#stream .flux ul.flux_header a.item-element.read').count();
      const portraitAudit = await page.evaluate(() => {
        const withImg = document.querySelector('#stream .flux ul.flux_header li.item.thumbnail.portrait:has(img)');
        const noImgFlux = [...document.querySelectorAll('#stream .flux')].find((el) => el.textContent.includes('无图纯文本条目'));
        const emptyLi = noImgFlux?.querySelector('li.item.thumbnail');
        const noImgRow = noImgFlux?.querySelector('ul.flux_header');
        const r = withImg?.getBoundingClientRect();
        return {
          w: r ? Math.round(r.width) : 0,
          h: r ? Math.round(r.height) : 0,
          emptyDisplay: emptyLi ? getComputedStyle(emptyLi).display : 'missing',
          noImgRowH: noImgRow ? Math.round(noImgRow.getBoundingClientRect().height) : 0,
        };
      });

      // 5C. Square & Landscape thumbnails (compact)
      await setDisplayPrefs({ ...initialDisplayPrefs, thumb: 'square', website: 'full', read: true, summary: false });
      const squareRect = await page.evaluate(() => {
        const r = document.querySelector('#stream .flux ul.flux_header li.item.thumbnail.square:has(img)')?.getBoundingClientRect();
        return r ? { w: Math.round(r.width), h: Math.round(r.height) } : { w: 0, h: 0 };
      });

      await setDisplayPrefs({ ...initialDisplayPrefs, thumb: 'landscape', website: 'full', read: true, summary: false });
      const landscapeCompact = await page.evaluate(() => {
        const r = document.querySelector('#stream .flux ul.flux_header li.item.thumbnail.landscape:has(img)')?.getBoundingClientRect();
        return r ? { w: Math.round(r.width), h: Math.round(r.height) } : { w: 0, h: 0 };
      });

      // 5D. Text-only website name mode (`topline_website = 'name'`, no favicon) on 260px narrow desktop list:
      //     hidden by default, and keeps >=52px floor when restored via unlayered User CSS (B1)
      await setDisplayPrefs({ ...initialDisplayPrefs, thumb: 'none', website: 'name', read: true, summary: false });
      const websiteNameNarrow = await page.evaluate(() => {
        document.documentElement.style.setProperty('--list-w-pref', '260px');
        const restoreSheet = new CSSStyleSheet();
        restoreSheet.replaceSync('ul.flux_header > li.item.website { display: inline-flex; }');
        try {
          const row = document.querySelector('#stream .flux ul.flux_header.websitename');
          const web = row?.querySelector('li.item.website');
          const defaultHidden = !!(web && getComputedStyle(web).display === 'none');
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, restoreSheet];
          const titleCell = row?.querySelector('li.item.titleAuthorSummaryDate');
          return {
            defaultHidden,
            hasFavicon: !!web?.querySelector('img.favicon'),
            webW: web ? Math.round(web.getBoundingClientRect().width) : 0,
            titleCellW: titleCell ? Math.round(titleCell.getBoundingClientRect().width) : 0,
          };
        } finally {
          document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== restoreSheet);
          document.documentElement.style.removeProperty('--list-w-pref');
        }
      });

      // 5E. Crowded kitchen-sink configuration (`landscape + summary + read + myLabels + sharing`) across:
      //     narrow 260px desktop, 375x812 mobile (with .has-summary first-line alignment <=1.0px, A4), and 320x812 mobile (B1)
      await setDisplayPrefs({
        thumb: 'landscape',
        website: 'full',
        read: true,
        summary: true,
        myLabels: true,
        sharing: true,
      });

      const auditCrowdedRow = (targetPage) => targetPage.evaluate(() => {
        const row = document.querySelector('#stream .flux.not_read:not(.favorite) > ul.flux_header.has-summary:has(li.item.thumbnail img)')
          || document.querySelector('#stream .flux > ul.flux_header.has-summary:has(li.item.thumbnail img)');
        const thumbR = row?.querySelector('li.item.thumbnail.landscape')?.getBoundingClientRect();
        const cellR = row?.querySelector('li.item.titleAuthorSummaryDate')?.getBoundingClientRect();
        const titleEl = row?.querySelector('a.item-element.title');
        const titleR = titleEl?.getBoundingClientRect();
        const sumR = row?.querySelector('.summary')?.getBoundingClientRect();
        const dateR = row?.querySelector('span.item-element.date')?.getBoundingClientRect();
        const actions = [...(row?.querySelectorAll('li.item.labels, li.item.share, li.item.link, li.manage:has(> .bookmark)') || [])]
          .filter((el) => parseFloat(getComputedStyle(el).opacity) > 0)
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        const overlapsDate = !!(dateR && actions.some((a) =>
          Math.min(dateR.right, a.right) - Math.max(dateR.left, a.left) > 1
          && Math.min(dateR.bottom, a.bottom) - Math.max(dateR.top, a.top) > 1
        ));
        let line1Delta = 99;
        if (row && dateR) {
          const rTop = row.getBoundingClientRect().top;
          const cy = (el) => {
            const r = el.getBoundingClientRect();
            return Number((r.top + r.height / 2 - rTop).toFixed(2));
          };
          const starImg = row.querySelector('a.bookmark img.icon');
          const dateEl = row.querySelector('span.item-element.date');
          line1Delta = Number(Math.abs(cy(starImg) - cy(dateEl)).toFixed(2));
        }
        return {
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          thumbW: thumbR ? Math.round(thumbR.width) : 0,
          thumbH: thumbR ? Math.round(thumbR.height) : 0,
          cellW: cellR ? Math.round(cellR.width) : 0,
          titleW: titleR ? Math.round(titleR.width) : 0,
          sumH: sumR ? Math.round(sumR.height) : 0,
          actionCount: actions.length,
          overlapsDate,
          line1Delta,
        };
      });

      await page.evaluate(() => document.documentElement.style.setProperty('--list-w-pref', '260px'));
      await page.waitForTimeout(80);
      const crowdedDesktop260 = await auditCrowdedRow(page);
      await page.evaluate(() => document.documentElement.style.removeProperty('--list-w-pref'));

      await waitForStream(page);
      const firstRow = page.locator('#stream .flux_header').first();
      await firstRow.locator('a.title').click();
      await page.locator('#stream .flux.current.active > article').waitFor();
      const secondRow = page.locator('#stream .flux_header').nth(1);
      await secondRow.hover();
      const deskShare = secondRow.locator(':scope > li.share');
      await deskShare.locator('.dropdown-toggle').click();
      await deskShare.locator('.dropdown-menu').waitFor();
      await secondRow.locator(':scope > li.share.aurora-dropdown-open').waitFor();
      const coversReading = await deskShare.evaluate(li => {
        const close = li.querySelector('.dropdown-close');
        const split = document.querySelector('#aurora-splitter').getBoundingClientRect();
        const reader = document.querySelector('#stream .flux.current.active > article').getBoundingClientRect();
        return split.width > 0 && reader.width > 0 && [
          [reader.right - 80, reader.top + 120], [split.left + split.width / 2, split.bottom - 80], [12, 12],
        ].every(([x, y]) => close.contains(document.elementFromPoint(x, y)));
      });
      check('A desktop share backdrop intercepts clicks over the reading pane, splitter and toolbar', coversReading);
      await page.keyboard.press('Escape');
      await deskShare.locator('.dropdown-menu').waitFor({ state: 'hidden' });
      await firstRow.locator('a.title').click();

      await mPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
      await mPage.waitForTimeout(100);
      const crowdedMob375 = await auditCrowdedRow(mPage);
      const share = mPage.locator('#stream .flux_header .share').first();
      await share.locator('.dropdown-toggle').click();
      const sheet = share.locator('.dropdown-menu');
      await sheet.waitFor();
      await mPage.waitForTimeout(200);
      const hitSheet = await sheet.evaluate(menu => {
        const r = menu.getBoundingClientRect();
        const actions = [...document.querySelectorAll('#stream .flux_header .share .dropdown-toggle')]
          .map(el => el.getBoundingClientRect()).filter(b => b.top >= r.top && b.bottom <= r.bottom);
        const owner = menu.parentElement.querySelector('.dropdown-close');
        return {
          samples: actions.length,
          coversRows: actions.every(b => menu.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))),
          coversBars: [[12, 12], [80, innerHeight - 18]].every(([x, y]) => owner.contains(document.elementFromPoint(x, y))),
        };
      });
      check('A phone sharing sheet and its backdrop block later row actions and both bars',
        hitSheet.samples > 0 && hitSheet.coversRows && hitSheet.coversBars, JSON.stringify(hitSheet));
      await mPage.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });

      await mPage.setViewportSize({ width: 320, height: 812 });
      await mPage.waitForTimeout(100);
      const crowdedMob320 = await auditCrowdedRow(mPage);
      const thumbRow = mPage.locator('#stream .flux_header:has(li.thumbnail img)').first();
      await thumbRow.evaluate(el => el.scrollIntoView({ block: 'center' }));
      const stamp = await thumbRow.evaluate(row => {
        const star = row.querySelector('a.bookmark');
        const box = star.getBoundingClientRect();
        const time = row.querySelector('span.date time');
        const text = time.textContent;
        try {
          // Reproduce the full, unshortened timestamp before script enhancement.
          time.textContent = 'Wednesday, December 23, 2026 18:30:45';
          return {
            hit: star.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
            clipped: time.scrollWidth > time.clientWidth && getComputedStyle(time).textOverflow === 'ellipsis',
            gap: box.left - time.getBoundingClientRect().right,
          };
        } finally {
          time.textContent = text;
        }
      });
      check('At 320px the full timestamp clears a reachable thumbnail-row star',
        stamp.hit && stamp.clipped && stamp.gap >= 0, JSON.stringify(stamp));
      await mPage.setViewportSize({ width: 375, height: 812 });

      // 5F. Wide desktop rows with thumbnails: li.item.website stays hidden by default across
      //     expanded stream, RTL, and Global #panel, and keeps full >=48px website name when
      //     restored via unlayered User CSS (REG2); expanded Global #panel wraps initial AJAX tables (REG1)
      const wideDesktopThumbWebsite = await page.evaluate(() => {
        const stream = document.getElementById('stream');
        const restoreSheet = new CSSStyleSheet();
        restoreSheet.replaceSync('ul.flux_header > li.item.website { display: inline-flex; }');
        stream.classList.remove('hide_posts');
        const expandedHidden = getComputedStyle(
          document.querySelector('#stream .flux ul.flux_header:has(> li.item.thumbnail img) > li.item.website')
        ).display === 'none';
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, restoreSheet];
        try {
          const expandedNameW = Math.round(
            document.querySelector('#stream .flux ul.flux_header:has(> li.item.thumbnail img) .websiteName')
              ?.getBoundingClientRect().width || 0
          );
          stream.classList.add('hide_posts');
          document.documentElement.setAttribute('dir', 'rtl');
          const rtlNameW = Math.round(
            document.querySelector('#stream .flux ul.flux_header:has(> li.item.thumbnail img) .websiteName')
              ?.getBoundingClientRect().width || 0
          );
          document.documentElement.removeAttribute('dir');
          return { expandedHidden, expandedNameW, rtlNameW };
        } finally {
          stream.classList.add('hide_posts');
          document.documentElement.removeAttribute('dir');
          document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== restoreSheet);
        }
      });

      await page.goto(`${BASE}/i/?a=global&state=3`, { waitUntil: 'networkidle' });
      // Simulate host `display_posts = true` (`global.phtml:129` omits `.hide_posts` on `#panel` before AJAX open)
      await page.locator('#panel').evaluate(async panel => {
        panel.classList.remove('hide_posts');
        // Supply an already decoded photo at the real AJAX event, before
        // FreshRSS reveals the panel. No later load will repair its Tab stop.
        const img = new Image(300, 200);
        img.id = 'cached-photo';
        img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>');
        await img.decode();
        document.addEventListener('freshrss:load-more', () => {
          img.dataset.atLoad = getComputedStyle(panel).visibility;
          panel.querySelector('article.flux_content .text').append(img);
        }, { once: true, capture: true });
      });
      await page.locator('main#stream.global .box.category', { hasText: '少数派精选' })
        .first().locator('.box-title a.open-panel').click();
      await page.waitForSelector('#panel.visible .flux', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(150);
      const cached = await page.locator('#panel #cached-photo').evaluate(img =>
        img.dataset.atLoad === 'hidden' && img.matches('[data-aurora-zoomable][tabindex="0"][role="button"]'));
      check('Global prepares keyboard preview for a cached photo before the expanded panel becomes visible', cached);
      const globalExpandedPanelAudit = await page.evaluate(() => {
        const panel = document.getElementById('panel');
        const wrappers = [...panel.querySelectorAll('.table-wrapper')];
        const twoColTbl = wrappers[1]?.querySelector('table');
        const twoColTr = twoColTbl?.querySelector('tr');
        const fillDelta = (wrappers[1] && twoColTr)
          ? Math.abs(twoColTr.getBoundingClientRect().width - wrappers[1].clientWidth)
          : 999;
        const webEl = panel.querySelector('.flux ul.flux_header:has(> li.item.thumbnail img) > li.item.website');
        const defaultHidden = !!(webEl && getComputedStyle(webEl).display === 'none');
        const restoreSheet = new CSSStyleSheet();
        restoreSheet.replaceSync('ul.flux_header > li.item.website { display: inline-flex; }');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, restoreSheet];
        let thumbRowNameW = 0;
        try {
          thumbRowNameW = Math.round(
            panel.querySelector('.flux ul.flux_header:has(> li.item.thumbnail img) .websiteName')
              ?.getBoundingClientRect().width || 0
          );
        } finally {
          document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== restoreSheet);
        }
        return {
          wrapperCount: wrappers.length,
          twoColDisplay: twoColTbl ? getComputedStyle(twoColTbl).display : '',
          twoColW: twoColTr ? Math.round(twoColTr.getBoundingClientRect().width) : 0,
          fillDelta,
          defaultHidden,
          thumbRowNameW,
        };
      });

      check('Batch 2: Host topline_read off/on round-trip & portrait/square/landscape thumbnails render distinct ratios while collapsing empty slots',
        fluxCountOff >= 20 && readOffCount === 0
        && fluxCountOn >= 20 && readOnCount === fluxCountOn
        && portraitAudit.w === 36 && portraitAudit.h === 48
        && portraitAudit.emptyDisplay === 'none' && portraitAudit.noImgRowH === 38
        && squareRect.w === 40 && squareRect.h === 40
        && landscapeCompact.w === 64 && landscapeCompact.h === 40
        && crowdedDesktop260.thumbW === 88 && crowdedDesktop260.thumbH === 56 && crowdedDesktop260.sumH > 14,
        JSON.stringify({ fluxCountOff, readOffCount, fluxCountOn, readOnCount, portraitAudit, squareRect, landscapeCompact }));

      check('Batch 2: Crowded thumbnail+summary+labels+share rows keep readable title width & <=1.0px mobile alignment across 260px/375px/320px, and restored websitename keeps >=52px floor',
        websiteNameNarrow.defaultHidden && !websiteNameNarrow.hasFavicon
        && websiteNameNarrow.webW >= 52 && websiteNameNarrow.titleCellW >= 104
        && crowdedDesktop260.overflowX <= 0 && crowdedDesktop260.cellW >= 104 && crowdedDesktop260.titleW >= 100 && !crowdedDesktop260.overlapsDate
        && crowdedMob375.overflowX <= 0 && crowdedMob375.cellW >= 112 && crowdedMob375.titleW >= 112
        && crowdedMob375.actionCount === 3 && !crowdedMob375.overlapsDate && crowdedMob375.line1Delta <= 1.0
        && crowdedMob320.overflowX <= 0 && crowdedMob320.cellW >= 112 && crowdedMob320.titleW >= 112 && !crowdedMob320.overlapsDate,
        JSON.stringify({ websiteNameNarrow, crowdedDesktop260, crowdedMob375, crowdedMob320 }));

      check('Batch 2: Expanded Global #panel wraps initial AJAX tables (2-col full width), hides website by default & keeps >=48px name when User CSS restores it',
        wideDesktopThumbWebsite.expandedHidden && wideDesktopThumbWebsite.expandedNameW >= 48
        && wideDesktopThumbWebsite.rtlNameW >= 48
        && globalExpandedPanelAudit.defaultHidden && globalExpandedPanelAudit.thumbRowNameW >= 48
        && globalExpandedPanelAudit.wrapperCount >= 2
        && globalExpandedPanelAudit.twoColDisplay === 'table'
        && globalExpandedPanelAudit.twoColW >= 500
        && globalExpandedPanelAudit.fillDelta <= 2,
        JSON.stringify({ wideDesktopThumbWebsite, globalExpandedPanelAudit }));
    } finally {
      await setDisplayPrefs(initialDisplayPrefs);
    }

    await mCtx.close();

    finish();
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
