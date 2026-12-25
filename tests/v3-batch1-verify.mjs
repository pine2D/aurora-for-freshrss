#!/usr/bin/env node
/**
 * Aurora v3 — Batch 1 Real-FreshRSS 1.31.0 Verification & Screenshot Suite.
 * Runs exclusively against the isolated test container (default http://127.0.0.1:18082).
 * Never touches production :8082 or production credentials.
 */
import { join } from 'node:path';
import {
  BASE,
  chromium,
  createReporter,
  getOutDir,
  login,
} from './v3-test-helpers.mjs';
import {
  checkFootnoteRoundTrip,
  checkReaderFootnotes,
  checkReaderContinuity,
  checkPseudoOverlayMutualExclusion,
  checkRowVerticalAlignment,
  checkSingleFocusRing,
  checkNoControlOverlap,
} from './v3-ui-invariants.mjs';
import { checkPhoneList } from './v3-phone.mjs';

const OUT = getOutDir('tests/.shots/b1');
const { check, finish } = createReporter('BATCH 1');

async function main() {
  const browser = await chromium.launch();
  try {
    // =========================================================================
    // 1. Desktop 1440x900 — Light & Dark, 3-Pane, Splitter, Tree, Gear, Collapse
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });

    // Confirm zero _frss.css
    const hasFrss = await page.evaluate(() =>
      [...document.styleSheets].some((s) => (s.href || '').includes('frss.css'))
    );
    check('No _frss.css loaded', !hasFrss);

    // Click first article -> verify zero-clone right pane opens without layout shift
    await page.locator('#stream .flux .flux_header').first().click();
    await page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('.flux.current.active footer .spinner'), { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(200);

    const g1440 = await page.evaluate(() => {
      const aside = document.getElementById('aside_feed').getBoundingClientRect();
      const subBar = document.querySelector('#aside_feed > .configure-feeds').getBoundingClientRect();
      const nav = document.querySelector('nav.nav_menu').getBoundingClientRect();
      const hdr = document.querySelector('header.header').getBoundingClientRect();
      const stream = document.getElementById('stream').getBoundingClientRect();
      const reader = document.querySelector('.flux.current.active > article.flux_content').getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        chromeAligned: Math.abs(subBar.bottom - nav.bottom) <= 1 && Math.abs(nav.bottom - hdr.bottom) <= 1,
        chromeH: nav.height,
        asideW: aside.width,
        streamW: stream.width,
        readerW: reader.width,
        readerLeftGap: Math.abs(reader.left - stream.right),
      };
    });
    check('1440px zero horizontal overflow', g1440.overflowX <= 0, `overflowX=${g1440.overflowX}`);
    check('1440px single-row chrome aligned at 46px', g1440.chromeAligned && Math.abs(g1440.chromeH - 46) <= 1, `h=${g1440.chromeH}`);
    check('1440px right pane flush with stream', g1440.readerLeftGap <= 1 && g1440.readerW >= 700, `gap=${g1440.readerLeftGap} w=${g1440.readerW}`);

    // Root viewport height contract (html { height: 100% } on screen):
    // keeps document.scrollingElement.offsetHeight pinned to window.innerHeight even on long streams
    // so FreshRSS main.js auto_load_more never triggers prematurely at scrollY=0, AND verifies
    // #stream MutationObserver stays shallow (subtree:false) while still formatting direct .flux inserts.
    const rootAndMoGuard = await page.evaluate(async () => {
      const stream = document.getElementById('stream');
      const footer = stream?.querySelector('.stream-footer');
      const firstFlux = stream?.querySelector('.flux');
      const spacer = document.createElement('div');
      spacer.id = 'aurora-height-probe';
      spacer.style.height = '2400px';
      const deepProbe = document.createElement('div');
      deepProbe.id = 'aurora-mo-deep-probe';
      deepProbe.innerHTML = '<ul class="flux_header"><li class="item date"><span class="item-element date"><time datetime="2020-05-15T12:00:00Z">RAW_DEEP</time></span></li></ul>';
      const directProbe = document.createElement('div');
      directProbe.id = 'aurora-mo-direct-probe';
      directProbe.className = 'flux';
      directProbe.innerHTML = '<ul class="flux_header"><li class="item date"><span class="item-element date"><time datetime="2020-05-15T12:00:00Z">RAW_DIRECT</time></span></li></ul>';
      if (footer) stream.insertBefore(spacer, footer);
      else stream.appendChild(spacer);
      firstFlux.appendChild(deepProbe);
      stream.appendChild(directProbe);
      await new Promise((r) => setTimeout(r, 20));
      try {
        const se = document.scrollingElement;
        const offsetH = se.offsetHeight;
        const scrollH = se.scrollHeight;
        const innerH = window.innerHeight;
        const footerTop = footer ? footer.offsetTop : -1;
        const deepTime = deepProbe.querySelector('time');
        const directTime = directProbe.querySelector('time');
        return {
          offsetH,
          scrollH,
          innerH,
          footerTop,
          heightMatchesViewport: Math.abs(offsetH - innerH) <= 1 && scrollH > innerH + 1500,
          autoLoadSuppressedAtTop: footerTop > 0 && (window.scrollY + offsetH + innerH / 2 < footerTop),
          deepIgnored: !deepTime?.dataset.auroraTs && deepTime?.textContent === 'RAW_DEEP',
          directFormatted: !!directTime?.dataset.auroraTs && directTime?.textContent !== 'RAW_DIRECT',
        };
      } finally {
        spacer.remove();
        deepProbe.remove();
        directProbe.remove();
      }
    });
    check('Root html viewport height suppresses premature auto_load_more & #stream MO stays shallow (subtree:false)',
      rootAndMoGuard.heightMatchesViewport && rootAndMoGuard.autoLoadSuppressedAtTop
      && rootAndMoGuard.deepIgnored && rootAndMoGuard.directFormatted,
      JSON.stringify(rootAndMoGuard));

    // Light & Dark 1440x900 captures (park pointer off row 1 so hero shows clean resting state)
    await page.mouse.move(10, 10);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(140);
    await page.screenshot({ path: join(OUT, 'desktop-1440-light.png') });

    // Compact relative list timestamp checks (reader pane retains full exact date)
    const timeCheck = await page.evaluate(() => {
      const listTimes = [...document.querySelectorAll('#stream ul.flux_header span.item-element.date > time')];
      const labels = listTimes.map((t) => ({
        text: t.textContent.trim(),
        full: t.dataset.fullDate || '',
        w: Math.round(t.getBoundingClientRect().width),
      }));
      const readerTime = document.querySelector('.flux.current.active > article.flux_content header .date, .flux.current.active > article.flux_content footer li.item.date time');
      const maxW = Math.max(...labels.map((x) => x.w));
      return {
        count: labels.length,
        samples: [labels[0]?.text, labels[4]?.text, labels[labels.length - 3]?.text, labels[labels.length - 2]?.text, labels[labels.length - 1]?.text],
        maxW,
        readerFull: readerTime ? readerTime.textContent.trim() : '',
      };
    });
    check('List timestamps compact (<60px) while reader keeps full date',
      timeCheck.count >= 15 && timeCheck.maxW > 0 && timeCheck.maxW < 60 && /\d{4}/.test(timeCheck.readerFull),
      JSON.stringify(timeCheck));

    // Verify zero-gutter flush-left title rail, starred gold indicator beside date, and right-edge hover action pill swap
    const rowIdle = await page.evaluate(() => {
      const nonFavRow = document.querySelector('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header');
      const favRow = document.querySelector('#stream .flux.favorite > ul.flux_header');
      const nfR = nonFavRow.getBoundingClientRect();
      const nfTitleR = nonFavRow.querySelector('a.item-element.title').getBoundingClientRect();
      const favTitleR = favRow.querySelector('a.item-element.title').getBoundingClientRect();
      const nfStarLi = nonFavRow.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const nfDate = nonFavRow.querySelector('span.item-element.date');
      const favDateBefore = getComputedStyle(favRow.querySelector('span.item-element.date'), '::before');
      nfStarLi?.getAnimations().forEach((a) => a.finish());
      return {
        leftInset: Math.round(nfTitleR.left - nfR.left),
        favTitleDeltaLeft: Number(Math.abs(favTitleR.left - nfTitleR.left).toFixed(2)),
        idleActionDisplay: getComputedStyle(nfStarLi).display,
        idleDateVis: getComputedStyle(nfDate).visibility,
        favHasGoldStarBefore: favDateBefore.backgroundImage.includes('starred.svg'),
        titleLeftBefore: Number(nfTitleR.left.toFixed(2)),
      };
    });
    const fourthHeader = page.locator('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header').first();
    await fourthHeader.hover();
    await page.waitForTimeout(160);
    await page.screenshot({ path: join(OUT, 'desktop-1440-date-hover-light.png') });
    const rowHovered = await page.evaluate(() => {
      const row = document.querySelector('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header');
      const starLi = row.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const starLink = starLi.querySelector('a.item-element.bookmark');
      const dateEl = row.querySelector('span.item-element.date');
      const titleR = row.querySelector('a.item-element.title').getBoundingClientRect();
      const sr = starLink.getBoundingClientRect();
      const hit = document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2);
      return {
        hoverActionDisplay: getComputedStyle(starLi).display,
        hoverActionPe: getComputedStyle(starLi).pointerEvents,
        hoverDateVis: getComputedStyle(dateEl).visibility,
        starHitOk: !!(hit && (hit === starLink || starLink.contains(hit))),
        titleLeftAfter: Number(titleR.left.toFixed(2)),
      };
    });
    await page.mouse.move(10, 10);
    await page.waitForTimeout(160);
    const rowAfterLeave = await page.evaluate(() => {
      const row = document.querySelector('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header');
      const starLi = row.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const dateEl = row.querySelector('span.item-element.date');
      return {
        actionDisplay: getComputedStyle(starLi).display,
        dateVis: getComputedStyle(dateEl).visibility,
      };
    });
    check('Desktop list aligns all titles flush-left (starred gold star beside date) with zero idle gutter & zero idle action layers',
      rowIdle.leftInset <= 14 && rowIdle.favTitleDeltaLeft <= 0.5
      && rowIdle.idleActionDisplay === 'none'
      && rowIdle.idleDateVis === 'visible' && rowIdle.favHasGoldStarBefore,
      JSON.stringify(rowIdle));
    check('Desktop row hover-intent swaps timestamp in-place for clickable right-edge actions with zero title shift',
      rowHovered.hoverActionDisplay !== 'none' && rowHovered.hoverActionPe !== 'none'
      && rowHovered.hoverDateVis === 'hidden' && rowHovered.starHitOk
      && Math.abs(rowHovered.titleLeftAfter - rowIdle.titleLeftBefore) <= 0.5
      && rowAfterLeave.actionDisplay === 'none' && rowAfterLeave.dateVis === 'visible',
      JSON.stringify({ rowHovered, rowAfterLeave }));

    // === Interactive UI Invariants (Batch 1+ permanent guards) ===
    // 1. Sidebar hover/focus gear vs unread dot mutual exclusion (0ms deterministic sweep + 45ms hover-intent settled)
    const labelWithUnread = page.locator('#aside_feed li.item.feed[id^="t_"]:not([data-unread="0"])').first();
    await labelWithUnread.scrollIntoViewIfNeeded();
    const labelId = await labelWithUnread.getAttribute('id');
    const labelExclusionSweep = await page.evaluate((id) => {
      const li = document.querySelector(`#aside_feed li#${id}`);
      const host = li?.querySelector(':scope > a.item-title');
      const overlay = li?.querySelector(':scope > .dropdown.no-mobile');
      if (!li || !host || !overlay) return { ok: false };
      host.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', clientX: 60, clientY: 60 }));
      return {
        pOpacity: parseFloat(getComputedStyle(host, '::after').opacity || '0'),
        oOpacity: parseFloat(getComputedStyle(overlay).opacity || '0'),
      };
    }, labelId);
    await labelWithUnread.hover();
    await page.waitForTimeout(120);
    const labelExclusionSettled = await checkPseudoOverlayMutualExclusion(page, {
      rowSelector: `#aside_feed li#${labelId}`,
      pseudoHostSelector: ':scope > a.item-title',
      overlaySelector: ':scope > .dropdown.no-mobile',
    });
    check('Sidebar label hover keeps zero dot/gear overlap during 0ms sweep & swaps cleanly after 45ms hover-intent',
      labelExclusionSweep.pOpacity > 0.5 && labelExclusionSweep.oOpacity === 0
        && labelExclusionSettled.ok && labelExclusionSettled.pOpacity === 0 && labelExclusionSettled.oOpacity === 1,
      JSON.stringify({ sweep: labelExclusionSweep, settled: labelExclusionSettled }));
    const lbBox = await labelWithUnread.boundingBox();
    if (lbBox) {
      await page.screenshot({
        path: join(OUT, 'fix-sidebar-hover.png'),
        clip: { x: Math.max(0, lbBox.x - 8), y: Math.max(0, lbBox.y - 10), width: lbBox.width + 16, height: lbBox.height + 20 },
      });
    }

    const feedWithUnread = page.locator('#aside_feed li.item.feed[id^="f_"]:not([data-unread="0"])').first();
    await feedWithUnread.scrollIntoViewIfNeeded();
    const feedId = await feedWithUnread.getAttribute('id');
    // Move pointer away first, then trigger via keyboard focus to verify zero overlap on focus-within too
    await page.mouse.move(10, 10);
    await feedWithUnread.locator('> .dropdown.no-mobile > a.dropdown-toggle').focus();
    const feedFocusExclusion = await checkPseudoOverlayMutualExclusion(page, {
      rowSelector: `#aside_feed li#${feedId}`,
      pseudoHostSelector: ':scope > a.item-title',
      overlaySelector: ':scope > .dropdown.no-mobile',
    });
    check('Sidebar feed keyboard focus hides unread dot immediately with zero gear overlap',
      feedFocusExclusion.ok && feedFocusExclusion.pOpacity === 0, JSON.stringify(feedFocusExclusion));
    await feedWithUnread.locator('> .dropdown.no-mobile > a.dropdown-toggle').hover({ force: true });
    await page.waitForTimeout(160);
    const feedExclusion = await checkPseudoOverlayMutualExclusion(page, {
      rowSelector: `#aside_feed li#${feedId}`,
      pseudoHostSelector: ':scope > a.item-title',
      overlaySelector: ':scope > .dropdown.no-mobile',
    });
    const feedRowBg = await feedWithUnread.locator('> a.item-title').evaluate((el) => getComputedStyle(el).backgroundColor);
    check('Sidebar feed hover hides unread dot & preserves row highlight on gear',
      feedExclusion.ok && feedExclusion.pOpacity === 0 && feedRowBg !== 'rgba(0, 0, 0, 0)',
      JSON.stringify({ ...feedExclusion, feedRowBg }));

    // Verify reverse direction (leave/blur) restores dot immediately with zero running opacity transitions
    await page.mouse.move(10, 10);
    await page.evaluate(() => document.activeElement?.blur());
    const feedLeaveCheck = await page.evaluate((id) => {
      const li = document.querySelector(`#aside_feed li#${id}`);
      const host = li?.querySelector(':scope > a.item-title');
      const gear = li?.querySelector(':scope > .dropdown.no-mobile');
      if (!host || !gear) return { ok: false };
      const dotOpacity = parseFloat(getComputedStyle(host, '::after').opacity || '0');
      const gearOpacity = parseFloat(getComputedStyle(gear).opacity || '1');
      const dotAnims = host.getAnimations({ subtree: true })
        .filter((a) => a.effect?.target === host && a.effect?.pseudoElement === '::after' && a.transitionProperty === 'opacity').length;
      const gearAnims = gear.getAnimations().filter((a) => a.transitionProperty === 'opacity').length;
      return {
        ok: dotOpacity >= 0.7 && gearOpacity === 0 && dotAnims === 0 && gearAnims === 0,
        dotOpacity,
        gearOpacity,
        dotAnims,
        gearAnims,
      };
    }, feedId);
    check('Sidebar feed leave/blur restores unread dot immediately with zero reverse-fade overlap',
      feedLeaveCheck.ok, JSON.stringify(feedLeaveCheck));

    // Verify inset :focus-visible ring on BOTH feed gear & feed title inside clipped .tree-folder-items (real keyboard Tab)
    await page.locator('#aside_feed li.tree-folder.category[id^="c_"] > a.tree-folder-title > button.dropdown-toggle').first().focus();
    await page.keyboard.press('Tab'); // first feed gear (dropdown-toggle)
    const gearFocusOffset = await page.evaluate(() => {
      const ae = document.activeElement;
      return ae ? { match: ae.matches(':focus-visible'), offset: getComputedStyle(ae).outlineOffset } : null;
    });
    await page.keyboard.press('Tab'); // first feed > a.item-title
    const focusRingCheck = await page.evaluate((gearInfo) => {
      const ae = document.activeElement;
      if (!ae || !ae.matches('#aside_feed .tree-folder-items li.item.feed > a.item-title')) {
        return { ok: false, gearInfo, active: ae?.outerHTML?.slice(0, 80) || null };
      }
      const st = getComputedStyle(ae);
      return {
        ok: !!(gearInfo && gearInfo.match && gearInfo.offset === '-2px') && ae.matches(':focus-visible') && st.outlineOffset === '-2px' && st.outlineStyle === 'solid',
        gearInfo,
        matchesFocusVisible: ae.matches(':focus-visible'),
        outlineOffset: st.outlineOffset,
        outlineStyle: st.outlineStyle,
      };
    }, gearFocusOffset);
    await page.evaluate(() => document.activeElement?.blur());

    // Verify instant press feedback (zero 110ms lag, zero scale) on top toolbar ghost button
    const navBtnLoc = page.locator('nav.nav_menu a.dropdown-toggle.btn:not(#toggle-aurora-more), nav.nav_menu button.btn').last();
    const navBtnBox = await navBtnLoc.boundingBox();
    let navPressCheck = { ok: false };
    if (navBtnBox) {
      await page.mouse.move(navBtnBox.x + navBtnBox.width / 2, navBtnBox.y + navBtnBox.height / 2);
      await page.waitForTimeout(140);
      const hoverBg = await navBtnLoc.evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.mouse.down();
      navPressCheck = await navBtnLoc.evaluate((el, hBg) => {
        const st = getComputedStyle(el);
        const bgAnims = el.getAnimations().filter((a) => a.transitionProperty === 'background-color').length;
        const activeMatched = el.matches(':active');
        return {
          ok: activeMatched && st.transform === 'none' && bgAnims === 0 && st.backgroundColor === 'rgb(223, 216, 200)' && st.backgroundColor !== hBg,
          activeMatched,
          transform: st.transform,
          hoverBg: hBg,
          bg: st.backgroundColor,
          bgAnims,
        };
      }, hoverBg);
      // Drag cursor away before mouseup so the press probe does not trigger navigation/toggle click
      await page.mouse.move(10, 10);
      await page.mouse.up();
    }
    check('Tree feed uses inset :focus-visible ring & toolbar ghost button press is instant without scale',
      focusRingCheck.ok && navPressCheck.ok,
      JSON.stringify({ focusRingCheck, navPressCheck }));

    const sidebarErrCheck = await page.evaluate(() => {
      const errLi = document.querySelector('#aside_feed li.item.feed.error');
      const okLi = errLi?.parentElement?.querySelector('li.item.feed:not(.error)');
      if (!errLi || !okLi) return null;
      const errTitle = errLi.querySelector('a.item-title > .title');
      const okTitle = okLi.querySelector('a.item-title > .title');
      const errA = errLi.querySelector('a.item-title');
      return {
        deltaLeft: Number(Math.abs(errTitle.getBoundingClientRect().left - okTitle.getBoundingClientRect().left).toFixed(2)),
        beforeContent: getComputedStyle(errTitle, '::before').content,
        afterBg: getComputedStyle(errA, '::after').backgroundColor,
      };
    });
    check('Sidebar error feed title left-aligns with normal feeds & shows right-edge red dot',
      !!(sidebarErrCheck && sidebarErrCheck.deltaLeft <= 0.5 && sidebarErrCheck.beforeContent === 'none' && sidebarErrCheck.afterBg === 'rgb(198, 40, 40)'),
      JSON.stringify(sidebarErrCheck));
    await page.mouse.move(10, 10);

    // 2. Article header .subtitle vertical center alignment (zero inline-flex descender drift)
    const subAlign = await checkRowVerticalAlignment(page, {
      rowSelector: '.flux.current.active > article.flux_content header .subtitle',
      childSelectors: ['.website img.favicon', '.website span', '.author', '.date'],
      maxDeltaPx: 1.2,
    });
    check('Article header .subtitle items vertically aligned (<=1.2px)', subAlign.ok, JSON.stringify(subAlign));
    const subBox = await page.locator('.flux.current.active > article.flux_content header .subtitle').boundingBox();
    if (subBox) {
      await page.screenshot({
        path: join(OUT, 'fix-subtitle-align.png'),
        clip: { x: Math.max(0, subBox.x - 16), y: Math.max(0, subBox.y - 14), width: Math.min(540, subBox.width + 32), height: subBox.height + 28 },
      });
    }

    // 3. Header composite search input single focus-ring owner (zero inner green line)
    const searchRing = await checkSingleFocusRing(page, 'header.header .item.search input#search');
    check('Header search focus draws single outer ring (zero inner border)', searchRing.ok, JSON.stringify(searchRing));
    const srchBox = await page.locator('header.header .item.search .stick').boundingBox();
    if (srchBox) {
      await page.screenshot({
        path: join(OUT, 'fix-search-focus.png'),
        clip: { x: Math.max(0, srchBox.x - 24), y: Math.max(0, srchBox.y - 10), width: srchBox.width + 48, height: srchBox.height + 20 },
      });
    }
    await page.evaluate(() => document.activeElement?.blur());

    // 4. Top chrome toolbar controls non-overlap (with presence & minimum count guards)
    const navOverlap = await checkNoControlOverlap(page, 'nav.nav_menu', '.btn, a.dropdown-toggle', {
      minCount: 4,
      requiredSelectors: ['#nav_menu_toggle_aside button', '#actualize'],
    });
    check('Top toolbar controls present & have zero overlap', navOverlap.ok, JSON.stringify(navOverlap));

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(120);
    await page.screenshot({ path: join(OUT, 'desktop-1440-dark.png') });

    // Scroll right pane to verify code block + wide table
    await page.evaluate(() => {
      const r = document.querySelector('.flux.current.active > article.flux_content');
      r.scrollTop = r.scrollHeight;
    });
    await page.waitForTimeout(150);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'desktop-1440-code-table-light.png') });
    await page.evaluate(() => {
      document.querySelector('.flux.current.active > article.flux_content').scrollTop = 0;
    });

    // Real pointer drag on vertical splitter:
    // 1) localized ARIA label, GPU ghost-bar preview (zero mid-drag #stream reflow), Escape cancel
    // 2) real commit on pointerup + persistence across reload
    // 3) dblclick reset back to default width
    const splitterAria = await page.evaluate(() => {
      const s = document.getElementById('aurora-splitter');
      return s ? { label: s.getAttribute('aria-label'), min: s.getAttribute('aria-valuemin'), max: s.getAttribute('aria-valuemax') } : null;
    });
    check('Splitter uses localized zh-CN aria-label',
      !!(splitterAria && splitterAria.label === '调整文章列表宽度'),
      JSON.stringify(splitterAria));

    const beforeW = await page.evaluate(() => document.getElementById('stream').getBoundingClientRect().width);
    const sp = await page.locator('#aurora-splitter').boundingBox();
    await page.mouse.move(sp.x + sp.width / 2, sp.y + 200);
    await page.mouse.down();
    await page.mouse.move(sp.x + 80, sp.y + 200, { steps: 4 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const midDrag = await page.evaluate(() => {
      const s = document.getElementById('aurora-splitter');
      const st = document.getElementById('stream');
      return {
        dragging: s.classList.contains('dragging'),
        resizing: document.documentElement.classList.contains('aurora-resizing'),
        localGuard: getComputedStyle(s).userSelect === 'none' && getComputedStyle(document.documentElement).userSelect !== 'none',
        blockedSelection: !st.dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true })),
        transform: getComputedStyle(s).transform,
        streamW: Math.round(st.getBoundingClientRect().width),
      };
    });
    check('Splitter drag moves GPU ghost-bar without mid-drag #stream reflow',
      midDrag.dragging && midDrag.resizing && midDrag.localGuard && midDrag.blockedSelection &&
        midDrag.transform !== 'none' && Math.abs(midDrag.streamW - beforeW) <= 1,
      JSON.stringify({ beforeW: Math.round(beforeW), midDrag }));

    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(80);
    const afterCancel = await page.evaluate(() => {
      const s = document.getElementById('aurora-splitter');
      const st = document.getElementById('stream');
      return {
        dragging: s.classList.contains('dragging'),
        resizing: document.documentElement.classList.contains('aurora-resizing'),
        transform: getComputedStyle(s).transform,
        streamW: Math.round(st.getBoundingClientRect().width),
        saved: localStorage.getItem('aurora_v3_list_width'),
      };
    });
    check('Splitter Escape cancels ghost-bar drag cleanly with zero persistence',
      !afterCancel.dragging && !afterCancel.resizing && afterCancel.transform === 'none' && Math.abs(afterCancel.streamW - beforeW) <= 1 && afterCancel.saved === null,
      JSON.stringify({ beforeW: Math.round(beforeW), afterCancel }));

    // Force the capture failure path. Move outside the handle, then cancel
    // by losing window focus. No document-level guard may outlive the drag.
    const fallbackDrag = await page.evaluate(() => {
      const s = document.getElementById('aurora-splitter');
      const root = document.documentElement;
      const event = (type, buttons = 1) => new PointerEvent(type, { pointerId: 42, clientX: 680, bubbles: true, isPrimary: true, buttons });
      const clean = () => !root.matches('.aurora-resizing, .aurora-resizing-fallback') && !s.matches('.dragging');
      s.setPointerCapture = () => { throw new Error('simulated capture failure'); };
      try {
        s.dispatchEvent(event('pointerdown'));
        const guarded = root.classList.contains('aurora-resizing-fallback') && getComputedStyle(root).userSelect === 'none';
        document.body.dispatchEvent(event('pointermove'));
        window.dispatchEvent(new Event('blur'));
        document.body.dispatchEvent(event('pointerup', 0));
        const blurred = clean();
        s.dispatchEvent(event('pointerdown'));
        document.body.dispatchEvent(event('pointermove', 0));
        const outsideRelease = clean();
        s.dispatchEvent(event('pointerdown'));
        s.dispatchEvent(event('lostpointercapture'));
        return {
          guarded, blurred, outsideRelease, lost: clean(),
          selectable: document.body.dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true })),
          saved: localStorage.getItem('aurora_v3_list_width'),
        };
      } finally {
        delete s.setPointerCapture;
      }
    });
    check('Splitter releases selection guards without committing on blur, missed pointerup or lost capture',
      fallbackDrag.guarded && fallbackDrag.blurred && fallbackDrag.outsideRelease && fallbackDrag.lost &&
        fallbackDrag.selectable && fallbackDrag.saved === null,
      JSON.stringify(fallbackDrag));

    await page.mouse.move(sp.x + sp.width / 2, sp.y + 200);
    await page.mouse.down();
    await page.mouse.move(sp.x + 80, sp.y + 200, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const afterDragW = await page.evaluate(() => document.getElementById('stream').getBoundingClientRect().width);
    const afterCommitTransform = await page.evaluate(() => getComputedStyle(document.getElementById('aurora-splitter')).transform);
    check('Draggable splitter commits width on pointerup & clears ghost transform',
      afterDragW > beforeW + 50 && afterCommitTransform === 'none',
      `${Math.round(beforeW)} -> ${Math.round(afterDragW)} transform=${afterCommitTransform}`);

    await page.reload({ waitUntil: 'networkidle' });
    const persistedW = await page.evaluate(() => document.getElementById('stream').getBoundingClientRect().width);
    check('Splitter width persists across reload', Math.abs(persistedW - afterDragW) <= 3, `persisted=${Math.round(persistedW)}`);

    // Verify localized empty right-pane prompt (#aurora-reader-empty) while folded list has items and no active article
    const emptyPromptZh = await page.evaluate(() => {
      const el = document.getElementById('aurora-reader-empty');
      return el ? { text: el.textContent, hidden: el.hidden, display: getComputedStyle(el).display } : null;
    });
    check('Folded 3-pane empty right pane shows localized zh-CN prompt',
      !!(emptyPromptZh && !emptyPromptZh.hidden && emptyPromptZh.display === 'flex' && emptyPromptZh.text.includes('选择一篇文章开始阅读')),
      JSON.stringify(emptyPromptZh));

    // Double-click splitter resets list width back to default and clears localStorage
    const sp2 = await page.locator('#aurora-splitter').boundingBox();
    await page.mouse.dblclick(sp2.x + sp2.width / 2, sp2.y + 200);
    await page.waitForTimeout(120);
    const afterDblClick = await page.evaluate(() => ({
      streamW: Math.round(document.getElementById('stream').getBoundingClientRect().width),
      saved: localStorage.getItem('aurora_v3_list_width'),
    }));
    check('Splitter double-click resets list width & clears saved preference',
      afterDblClick.saved === null && Math.abs(afterDblClick.streamW - beforeW) <= 3,
      JSON.stringify({ beforeW: Math.round(beforeW), afterDblClick }));

    // R1 regression: Splitter keyboard ArrowLeft + Home resets width WITHOUT bubbling to FreshRSS first_entry=HOME
    await page.locator('#stream .flux').nth(1).locator('.flux_header').click();
    await page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible' });
    const secondId = await page.evaluate(() => document.querySelector('#stream .flux.current.active')?.id || '');
    await page.locator('#aurora-splitter').focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(80);
    await page.keyboard.press('Home');
    await page.waitForTimeout(120);
    const afterHome = await page.evaluate(() => {
      const sp = document.getElementById('aurora-splitter');
      const st = document.getElementById('stream');
      return {
        activeId: document.querySelector('#stream .flux.current.active')?.id || '',
        focusOnSplitter: document.activeElement === sp,
        streamW: st ? Math.round(st.getBoundingClientRect().width) : 0,
        ariaNow: sp ? Number(sp.getAttribute('aria-valuenow')) : 0,
      };
    });
    check('Splitter Home resets width & ARIA without triggering FreshRSS first_entry shortcut',
      afterHome.activeId === secondId && afterHome.focusOnSplitter && Math.abs(afterHome.streamW - afterHome.ariaNow) <= 2,
      JSON.stringify({ secondId, afterHome }));

    // Reduced-motion regression: transition-duration:0s ensures synchronous ARIA reads never lag 1 step behind
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#aurora-splitter').focus();
    await page.keyboard.press('ArrowRight');
    const rmAfterRight = await page.evaluate(() => ({
      streamW: Math.round(document.getElementById('stream').getBoundingClientRect().width),
      ariaNow: Number(document.getElementById('aurora-splitter').getAttribute('aria-valuenow')),
    }));
    await page.keyboard.press('Home');
    const rmAfterHome = await page.evaluate(() => ({
      streamW: Math.round(document.getElementById('stream').getBoundingClientRect().width),
      ariaNow: Number(document.getElementById('aurora-splitter').getAttribute('aria-valuenow')),
    }));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    check('Reduced-motion splitter ArrowRight & Home sync aria-valuenow synchronously without stale lag',
      rmAfterRight.streamW > rmAfterHome.streamW
      && Math.abs(rmAfterRight.ariaNow - rmAfterRight.streamW) <= 1
      && Math.abs(rmAfterHome.ariaNow - rmAfterHome.streamW) <= 1,
      JSON.stringify({ rmAfterRight, rmAfterHome }));

    // Reset saved width so remaining screenshots use clean default, then test B4 keyboard j + PageDown
    await page.evaluate(() => localStorage.removeItem('aurora_v3_list_width'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.keyboard.press('j');
    await page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible' });
    await page.waitForTimeout(120);
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(140);
    const kbScroll = await page.evaluate(() => {
      const r = document.querySelector('.flux.current.active > article.flux_content');
      return {
        readerScrollTop: r ? Math.round(r.scrollTop) : 0,
        windowScrollY: Math.round(window.scrollY),
        focusedInsideReader: !!(r && (document.activeElement === r || r.contains(document.activeElement))),
      };
    });
    check('Keyboard j open + PageDown scrolls right reading pane (not left list)',
      kbScroll.readerScrollTop > 80 && kbScroll.windowScrollY === 0 && kbScroll.focusedInsideReader,
      JSON.stringify(kbScroll));
    await page.evaluate(() => {
      const r = document.querySelector('.flux.current.active > article.flux_content');
      if (r) r.scrollTop = 0;
    });

    // #bigMarkAsRead compact horizontal pill & zero blank gap when FreshRSS hides .markAllRead
    const bigMark = await page.evaluate(() => {
      const btn = document.getElementById('bigMarkAsRead');
      if (!btn) return null;
      btn.scrollIntoView({ block: 'center' });
      const normalH = Math.round(btn.getBoundingClientRect().height);
      const markSpan = btn.querySelector('.markAllRead');
      const prevVis = markSpan ? markSpan.style.visibility : '';
      if (markSpan) markSpan.style.visibility = 'hidden';
      const hiddenDisplay = markSpan ? getComputedStyle(markSpan).display : 'missing';
      const allReadH = Math.round(btn.getBoundingClientRect().height);
      if (markSpan) markSpan.style.visibility = prevVis;
      return { normalH, allReadH, hiddenDisplay };
    });
    check('#bigMarkAsRead compact pill & collapses hidden .markAllRead gap',
      !!(bigMark && bigMark.normalH <= 48 && bigMark.allReadH <= 44 && bigMark.hiddenDisplay === 'none'),
      JSON.stringify(bigMark));
    // Capture closeup of all-read jump-next state for visual verification
    const bigMarkBox = await page.evaluate(() => {
      const btn = document.getElementById('bigMarkAsRead');
      if (!btn) return null;
      const markSpan = btn.querySelector('.markAllRead');
      if (markSpan) markSpan.style.visibility = 'hidden';
      btn.scrollIntoView({ block: 'center' });
      const r = btn.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    if (bigMarkBox) {
      await page.screenshot({
        path: join(OUT, 'closeup-bigmarkasread-allread.png'),
        clip: {
          x: Math.max(0, bigMarkBox.x - 40),
          y: Math.max(0, bigMarkBox.y - 36),
          width: Math.min(440, bigMarkBox.w + 80),
          height: bigMarkBox.h + 72,
        },
      });
    }
    await page.evaluate(() => {
      const markSpan = document.querySelector('#bigMarkAsRead .markAllRead');
      if (markSpan) markSpan.style.visibility = '';
      window.scrollTo(0, 0);
    });

    // Category collapse & re-expand (FreshRSS offsetHeight check + collapsed Tab isolation)
    const catBtn = page.locator('#aside_feed li.tree-folder.category[id^="c_"] > a.tree-folder-title > button.dropdown-toggle').first();
    const catUl = page.locator('#aside_feed li.tree-folder.category[id^="c_"] > ul.tree-folder-items').first();
    await catBtn.click();
    await page.waitForTimeout(150);
    const collapsedInfo = await catUl.evaluate((el) => {
      const gear = el.querySelector('a.dropdown-toggle');
      if (gear) gear.focus();
      return {
        height: el.getBoundingClientRect().height,
        vis: getComputedStyle(el).visibility,
        gearFocusBlocked: !gear || document.activeElement !== gear,
      };
    });
    await catBtn.click();
    await page.waitForTimeout(200);
    const expandedInfo = await catUl.evaluate((el) => ({
      active: el.classList.contains('active'),
      maxHeight: el.style.maxHeight,
      height: el.getBoundingClientRect().height,
    }));
    check('Category collapses cleanly & keeps collapsed links/gears out of Tab order',
      collapsedInfo.height <= 1 && collapsedInfo.vis === 'hidden' && collapsedInfo.gearFocusBlocked,
      JSON.stringify(collapsedInfo));
    check('Category re-expands with non-zero offsetHeight', expandedInfo.active && expandedInfo.height > 20 && expandedInfo.maxHeight !== '0em', JSON.stringify(expandedInfo));

    // Per-feed gear dropdown on FIRST and LAST feed
    for (const which of ['first', 'last']) {
      const feedLi = which === 'first'
        ? page.locator('#aside_feed li.item.feed[id^="f_"]').first()
        : page.locator('#aside_feed li.item.feed[id^="f_"]').last();
      await feedLi.scrollIntoViewIfNeeded();
      await feedLi.hover();
      await page.waitForTimeout(160);
      const gear = feedLi.locator('> .dropdown.no-mobile > a.dropdown-toggle');
      await gear.click();
      await page.waitForTimeout(200);
      const menuCheck = await feedLi.evaluate((li) => {
        const m = li.querySelector('.dropdown-menu');
        if (!m) return { ok: false, reason: 'no menu injected' };
        const r = m.getBoundingClientRect();
        const firstLink = m.querySelector('li.item > a, li.item > button');
        const lr = firstLink ? firstLink.getBoundingClientRect() : null;
        const hit = lr ? document.elementFromPoint(lr.x + lr.width / 2, lr.y + lr.height / 2) : null;
        return {
          ok: r.width > 100 && r.height > 40 && r.left >= 0 && r.right <= window.innerWidth && (!hit || m.contains(hit)),
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
          hitInside: !!(hit && m.contains(hit)),
        };
      });
      check(`Sidebar gear menu (${which} feed) visible & clickable`, menuCheck.ok, JSON.stringify(menuCheck));
      if (which === 'first') {
        // B2 regression: clicking outside open sidebar gear menu on a different article row
        // MUST hit the full-viewport .dropdown-close backdrop and MUST NOT switch active article!
        const activeIdBefore = await page.evaluate(() => document.querySelector('#stream .flux.current.active')?.id || '');
        const thirdRowBox = await page.locator('#stream .flux').nth(2).locator('.flux_header').boundingBox();
        await page.mouse.click(thirdRowBox.x + thirdRowBox.width / 2, thirdRowBox.y + thirdRowBox.height / 2);
        await page.waitForTimeout(150);
        const afterOutsideClick = await page.evaluate(() => ({
          hash: location.hash,
          activeId: document.querySelector('#stream .flux.current.active')?.id || '',
        }));
        check('Sidebar gear menu outside click closes menu without leaking to article list',
          afterOutsideClick.hash === '#close' && afterOutsideClick.activeId === activeIdBefore,
          JSON.stringify({ activeIdBefore, afterOutsideClick }));
      } else {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
      }
    }

    // Architecture boundary: removing .hide_posts (FreshRSS "display articles expanded") falls back from 3-pane
    // AND keeps upward footer tag dropdown unclipped on short 13-tag article (13/13 links hit-testable).
    const expandedFallback = await page.evaluate(async () => {
      const stream = document.getElementById('stream');
      stream.classList.remove('hide_posts');
      await Promise.resolve(); // Let the stream class observer sync the root layout class.
      const arts = [...document.querySelectorAll('#stream .flux > article.flux_content')];
      const visStatic = arts.filter((a) => getComputedStyle(a).display !== 'none' && getComputedStyle(a).position === 'static').length;
      const splitter = document.getElementById('aurora-splitter');
      const splitterDisplay = splitter ? getComputedStyle(splitter).display : 'missing';
      return { total: arts.length, visStatic, splitterDisplay };
    });
    check('Expanded stream preference (no .hide_posts) falls back to inline single-column flow & hides splitter',
      expandedFallback.total >= 5 && expandedFallback.visStatic === expandedFallback.total && expandedFallback.splitterDisplay === 'none',
      JSON.stringify(expandedFallback));

    const short13Flux = page.locator('#stream .flux', { hasText: '短文多标签菜单裁切回归样张' }).first();
    await short13Flux.locator('footer li.item.tags a.dropdown-toggle').evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
    });
    await short13Flux.locator('footer li.item.tags a.dropdown-toggle').click();
    await page.waitForTimeout(180);
    const expandedTagsHit = await short13Flux.evaluate((flux) => {
      const menu = flux.querySelector('footer li.item.tags .dropdown-menu');
      const links = [...(menu?.querySelectorAll('li.item > a') || [])];
      const mr = menu?.getBoundingClientRect();
      let hitCount = 0;
      for (const a of links) {
        const r = a.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && (hit === a || a.contains(hit))) hitCount++;
      }
      return {
        total: links.length,
        hitCount,
        top: mr ? Math.round(mr.top) : -999,
        bottom: mr ? Math.round(mr.bottom) : 9999,
      };
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    const restoredSplitter = await page.evaluate(async () => {
      document.getElementById('stream').classList.add('hide_posts');
      await Promise.resolve();
      window.scrollTo(0, 0);
      const splitter = document.getElementById('aurora-splitter');
      return splitter ? getComputedStyle(splitter).display : 'missing';
    });
    check('Restoring .hide_posts restores 3-pane splitter visibility',
      restoredSplitter !== 'none' && restoredSplitter !== 'missing',
      JSON.stringify({ restoredSplitter }));
    check('Expanded stream short 13-tag article opens footer menu unclipped (13/13 hit-testable)',
      expandedTagsHit.total === 13 && expandedTagsHit.hitCount === 13 && expandedTagsHit.top >= 0 && expandedTagsHit.bottom <= 900,
      JSON.stringify(expandedTagsHit));

    // Expanded stream FIRST-OPEN dynamic AJAX "My labels" near viewport bottom (y≈780):
    // must flip upward immediately on initial placeholder so async-loaded labels stay 100% hit-testable!
    const labelsRouteHandler = async (route) => {
      await new Promise((r) => setTimeout(r, 40));
      await route.continue();
    };
    await page.route('**/*getTagsForEntry*', labelsRouteHandler);
    try {
      await page.evaluate(() => document.getElementById('stream').classList.remove('hide_posts'));
      const lblBtn = short13Flux.locator('footer li.item.labels a.dropdown-toggle');
      await lblBtn.evaluate((el) => {
        const r = el.getBoundingClientRect();
        window.scrollBy(0, r.top - 780);
      });
      await page.waitForTimeout(60);
      const lblBox = await lblBtn.boundingBox();
      await page.mouse.click(lblBox.x + lblBox.width / 2, lblBox.y + lblBox.height / 2);
      await short13Flux.locator('footer li.item.labels .dropdown-menu-scrollable li.item.addItem').waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(140);
      const firstOpenLabels = await short13Flux.evaluate((flux) => {
        const menu = flux.querySelector('footer li.item.labels .dropdown-menu');
        const mr = menu?.getBoundingClientRect();
        const targets = [
          ...(menu?.querySelectorAll('.dropdown-menu-scrollable > li.item:not(.addItem) > label') || []),
          ...(menu?.querySelectorAll('.dropdown-menu-scrollable > li.item.addItem input.newTag') || []),
        ];
        let hitCount = 0;
        for (const el of targets) {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (hit && (hit === el || el.contains(hit))) hitCount++;
        }
        return {
          flippedUp: !!(menu && menu.classList.contains('arrow-bottom')),
          top: mr ? Math.round(mr.top) : -999,
          bottom: mr ? Math.round(mr.bottom) : 9999,
          total: targets.length,
          hitCount,
        };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      check('Expanded stream first-open AJAX "My labels" near viewport bottom flips upward & keeps all controls hit-testable',
        firstOpenLabels.flippedUp && firstOpenLabels.top >= 0 && firstOpenLabels.bottom <= 900
        && firstOpenLabels.total >= 5 && firstOpenLabels.hitCount === firstOpenLabels.total,
        JSON.stringify(firstOpenLabels));
    } finally {
      await page.unroute('**/*getTagsForEntry*', labelsRouteHandler);
      await page.evaluate(() => {
        document.getElementById('stream').classList.add('hide_posts');
        window.scrollTo(0, 0);
      });
    }

    // Desktop sidebar collapse toggle expands right reading pane
    const readerBeforeCollapse = await page.evaluate(() =>
      document.querySelector('.flux.current.active > article.flux_content').getBoundingClientRect().width
    );
    await page.locator('#nav_menu_toggle_aside button').click();
    await page.waitForTimeout(150);
    const collapseState = await page.evaluate(() => ({
      hidden: document.getElementById('aside_feed').classList.contains('is-hidden'),
      asideW: Math.round(document.getElementById('aside_feed').getBoundingClientRect().width),
      streamLeft: Math.round(document.getElementById('stream').getBoundingClientRect().left),
      readerW: document.querySelector('.flux.current.active > article.flux_content').getBoundingClientRect().width,
    }));
    check('Desktop sidebar collapse truly hides aside & shifts stream to x=0',
      collapseState.hidden && collapseState.asideW === 0 && collapseState.streamLeft === 0 && collapseState.readerW > readerBeforeCollapse + 180,
      JSON.stringify(collapseState));
    await page.screenshot({ path: join(OUT, 'desktop-1440-sidebar-collapsed.png') });
    // Restore sidebar
    await page.locator('#nav_menu_toggle_aside button').click();
    await page.waitForTimeout(120);

    // =========================================================================
    // 2. Desktop 1920x1080 + Tight Desktop 841x900
    // =========================================================================
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(150);
    const ov1920 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('1920px zero horizontal overflow', ov1920 <= 0, `overflowX=${ov1920}`);
    await page.screenshot({ path: join(OUT, 'desktop-1920-light.png') });

    await page.setViewportSize({ width: 841, height: 900 });
    await page.waitForTimeout(150);
    // B1 regression: persist max saved 640px list width across 841px reload — reader MUST stay >= 355px!
    await page.evaluate(() => localStorage.setItem('aurora_v3_list_width', '640'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#stream .flux .flux_header').first().click();
    await page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible' });
    await page.waitForTimeout(150);
    const tight841 = await page.evaluate(() => {
      const nav = document.querySelector('nav.nav_menu').getBoundingClientRect();
      const hdr = document.querySelector('header.header').getBoundingClientRect();
      const reader = document.querySelector('.flux.current.active > article.flux_content');
      const text = reader?.querySelector('.text');
      const titleCell = document.querySelector('#stream .flux > ul.flux_header > li.item.titleAuthorSummaryDate');
      const spEl = document.getElementById('aurora-splitter');
      const stream = document.getElementById('stream');
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        singleRow: Math.abs(nav.bottom - hdr.bottom) <= 1 && nav.right <= hdr.left + 2,
        streamW: stream ? Math.round(stream.getBoundingClientRect().width) : 0,
        ariaMax: spEl ? Number(spEl.getAttribute('aria-valuemax')) : 0,
        ariaNow: spEl ? Number(spEl.getAttribute('aria-valuenow')) : 0,
        readerW: reader ? Math.round(reader.getBoundingClientRect().width) : 0,
        textW: text ? Math.round(text.getBoundingClientRect().width) : 0,
        rowGap: titleCell ? getComputedStyle(titleCell).rowGap : '',
      };
    });
    check('841px tight desktop with saved 640px pref keeps >=355px reader, aligned 265px ARIA max & zero overflow',
      tight841.overflowX <= 0 && tight841.singleRow && tight841.readerW >= 355 && tight841.textW >= 300 && tight841.rowGap === '2px'
      && tight841.ariaMax === 265 && Math.abs(tight841.streamW - 265) <= 1 && Math.abs(tight841.ariaNow - tight841.streamW) <= 1,
      JSON.stringify(tight841));
    await page.screenshot({ path: join(OUT, 'desktop-841-tight.png') });

    // Sidebar collapse at 841px automatically updates splitter aria-valuemax (265 -> 465) via MutationObserver
    await page.locator('#nav_menu_toggle_aside button').click();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const collapsed841Aria = await page.evaluate(() => {
      const spEl = document.getElementById('aurora-splitter');
      const stream = document.getElementById('stream');
      return {
        streamW: stream ? Math.round(stream.getBoundingClientRect().width) : 0,
        ariaMax: spEl ? Number(spEl.getAttribute('aria-valuemax')) : 0,
        ariaNow: spEl ? Number(spEl.getAttribute('aria-valuenow')) : 0,
      };
    });
    await page.locator('#nav_menu_toggle_aside button').click();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    check('Sidebar collapse auto-syncs splitter ARIA max & value (265 -> 465)',
      collapsed841Aria.ariaMax === 465 && Math.abs(collapsed841Aria.streamW - 465) <= 1 && Math.abs(collapsed841Aria.ariaNow - collapsed841Aria.streamW) <= 1,
      JSON.stringify(collapsed841Aria));

    // Continuous 3-pane reading padding across 1080 -> 1081 -> 1280px (no 336 -> 279px jump; scrollbar-width agnostic)
    const measureReaderAt = async (width) => {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      return page.evaluate(() => {
        const r = document.querySelector('.flux.current.active > article.flux_content');
        const t = r?.querySelector('.text');
        return {
          readerW: r ? Math.round(r.getBoundingClientRect().width) : 0,
          textW: t ? Math.round(t.getBoundingClientRect().width) : 0,
        };
      });
    };
    const m1080 = await measureReaderAt(1080);
    const m1081 = await measureReaderAt(1081);
    const m1280 = await measureReaderAt(1280);
    check('Continuous 3-pane reader padding eliminates 1080->1081px prose width drop',
      Math.abs(m1081.textW - m1080.textW) <= 2 && m1081.readerW >= 360 && m1280.readerW >= 360
      && m1081.textW >= m1081.readerW - 60 && m1280.textW >= m1280.readerW - 60,
      JSON.stringify({ m1080, m1081, m1280 }));
    // A 640px saved preference hits a fractional limit while the rail is widening.
    await measureReaderAt(1141);
    const clamped = await page.evaluate(() => {
      const splitter = document.getElementById('aurora-splitter');
      return {
        now: Number(splitter.getAttribute('aria-valuenow')),
        max: Number(splitter.getAttribute('aria-valuemax')),
        list: document.getElementById('stream').getBoundingClientRect().width,
        saved: localStorage.getItem('aurora_v3_list_width'),
      };
    });
    check('Saved list width stays intact and the splitter announces a value within its limits',
      clamped.saved === '640' && clamped.now === clamped.max && Math.abs(clamped.list - clamped.now) < 1,
      JSON.stringify(clamped));
    await page.locator('#aurora-splitter').press('Home');
    const continuous = await checkReaderContinuity(page);
    check('Default reader and prose widths stay continuous across 1140–1240px',
      continuous.ok, JSON.stringify(continuous.samples));

    // Empty folded stream (#aurora-reader-empty) hides watermark when last .flux is removed
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    const foldedEmptyAudit = await page.evaluate(async () => {
      const stream = document.getElementById('stream');
      const emptyEl = document.getElementById('aurora-reader-empty');
      const hasHidePosts = stream.classList.contains('hide_posts');
      const withFlux = emptyEl ? { text: emptyEl.textContent, display: getComputedStyle(emptyEl).display, hidden: emptyEl.hidden } : null;
      for (const el of [...stream.querySelectorAll('.flux')]) el.remove();
      await Promise.resolve();
      const withoutFlux = emptyEl ? { display: getComputedStyle(emptyEl).display, hidden: emptyEl.hidden } : null;
      return { hasHidePosts, withFlux, withoutFlux, remainingFlux: stream.querySelectorAll('.flux').length };
    });
    check('Folded empty stream (main#stream.hide_posts with 0 .flux) hides right-pane prompt',
      foldedEmptyAudit.hasHidePosts
      && !!(foldedEmptyAudit.withFlux && !foldedEmptyAudit.withFlux.hidden && foldedEmptyAudit.withFlux.display === 'flex' && foldedEmptyAudit.withFlux.text.includes('选择一篇文章开始阅读'))
      && foldedEmptyAudit.remainingFlux === 0
      && !!(foldedEmptyAudit.withoutFlux && foldedEmptyAudit.withoutFlux.hidden && foldedEmptyAudit.withoutFlux.display === 'none'),
      JSON.stringify(foldedEmptyAudit));

    // Top-of-page FIRST/ONLY expanded short 13-tag article: menu opens downward inside viewport
    // at both 1440x900 and 1920x900 (content_no_limit), 13/13 hit-testable with zero top overflow!
    await page.goto(`${BASE}/i/?state=3&search=${encodeURIComponent('短文多标签菜单裁切回归样张')}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.getElementById('stream').classList.remove('hide_posts'));
    const measureTopExpanded13 = async (width, noLimit) => {
      await page.setViewportSize({ width, height: 900 });
      const contentW = await page.evaluate((useNoLimit) => {
        const content = document.querySelector('#stream .flux > article.flux_content > .content');
        if (content && useNoLimit) {
          content.classList.remove('content_thin', 'content_medium', 'content_large');
          content.classList.add('content_no_limit');
        }
        window.scrollTo(0, 0);
        return content ? Math.round(content.getBoundingClientRect().width) : 0;
      }, noLimit);
      const flux = page.locator('#stream .flux').first();
      await flux.locator('footer li.item.tags a.dropdown-toggle').click();
      await page.waitForTimeout(160);
      const res = await flux.evaluate((el, cw) => {
        const menu = el.querySelector('footer li.item.tags .dropdown-menu');
        const links = [...(menu?.querySelectorAll('li.item > a') || [])];
        const mr = menu?.getBoundingClientRect();
        let hitCount = 0;
        for (const a of links) {
          const r = a.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (hit && (hit === a || a.contains(hit))) hitCount++;
        }
        return {
          contentW: cw,
          total: links.length,
          hitCount,
          top: mr ? Math.round(mr.top) : -999,
          bottom: mr ? Math.round(mr.bottom) : 9999,
        };
      }, contentW);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      return res;
    };
    const top13At1440 = await measureTopExpanded13(1440, false);
    const top13At1920 = await measureTopExpanded13(1920, true);
    check('Expanded stream first/only short 13-tag article stays inside viewport (1440px & 1920px content_no_limit, 13/13 hit)',
      top13At1440.total === 13 && top13At1440.hitCount === 13 && top13At1440.top >= 0 && top13At1440.bottom <= 900
      && top13At1920.contentW > 900 && top13At1920.total === 13 && top13At1920.hitCount === 13 && top13At1920.top >= 0 && top13At1920.bottom <= 900,
      JSON.stringify({ top13At1440, top13At1920 }));

    // Empty search results stream also hides desktop watermark
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/i/?state=3&search=aurora_nonexistent_zero_hits_xyz`, { waitUntil: 'networkidle' });
    const emptyFeedPrompt = await page.evaluate(() => {
      const emptyEl = document.getElementById('aurora-reader-empty');
      return {
        fluxCount: document.querySelectorAll('#stream .flux').length,
        hidden: emptyEl ? emptyEl.hidden : true,
        display: emptyEl ? getComputedStyle(emptyEl).display : 'none',
      };
    });
    check('Empty search stream hides right-pane selection prompt',
      emptyFeedPrompt.fluxCount === 0 && emptyFeedPrompt.hidden && emptyFeedPrompt.display === 'none',
      JSON.stringify(emptyFeedPrompt));

    // =========================================================================
    // 3. Reader View (1920x1080) + All 4 Content Width Tiers
    // =========================================================================
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`${BASE}/i/?a=reader&state=3`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const readerWidths = await page.evaluate(() => {
      const art = document.querySelector('body.reader article.flux_content');
      if (!art) return null;
      const measure = (cls) => {
        art.classList.remove('content_thin', 'content_medium', 'content_large', 'content_no_limit');
        art.classList.add(cls);
        return Math.round(art.getBoundingClientRect().width);
      };
      const res = {
        thin: measure('content_thin'),
        medium: measure('content_medium'),
        large: measure('content_large'),
        no_limit: measure('content_no_limit'),
      };
      measure('content_medium');
      return res;
    });
    check('Reader 4 content_width tiers visibly distinct',
      readerWidths && readerWidths.thin === 650 && readerWidths.medium === 900 && readerWidths.large === 1100 && readerWidths.no_limit > 1200,
      JSON.stringify(readerWidths));

    const readerSubAlign = await checkRowVerticalAlignment(page, {
      rowSelector: 'body.reader article.flux_content header .subtitle',
      childSelectors: ['.website img.favicon', '.website span', '.author', '.date'],
      maxDeltaPx: 1.2,
    });
    check('Reader header .subtitle items vertically aligned (<=1.2px)', readerSubAlign.ok, JSON.stringify(readerSubAlign));

    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'reader-1920-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'reader-1920-dark.png') });
    await checkReaderFootnotes(page, check, 'Chromium');

    // =========================================================================
    // 4. Mobile 375x812 (Fresh Cold Context!) — List, 1st-Click Drawer, Inline Read, Dropdowns
    // =========================================================================
    const mCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
    const mPage = await mCtx.newPage();
    await login(mPage);
    await mPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(150);

    const m375Ov = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await mPage.emulateMedia({ colorScheme: 'light' });
    const mListBgLight = await mPage.evaluate(() => getComputedStyle(document.getElementById('stream')).backgroundColor);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-list-light.png') });
    await mPage.emulateMedia({ colorScheme: 'dark' });
    await mPage.waitForTimeout(100);
    const mListBgDark = await mPage.evaluate(() => getComputedStyle(document.getElementById('stream')).backgroundColor);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-list-dark.png') });
    await mPage.emulateMedia({ colorScheme: 'light' });
    check('Mobile 375px list zero overflow & preserves desktop --bg-list surface (#F6F3EB / #191714)',
      m375Ov <= 0 && mListBgLight === 'rgb(246, 243, 235)' && mListBgDark === 'rgb(25, 23, 20)',
      JSON.stringify({ overflowX: m375Ov, mListBgLight, mListBgDark }));

    // Mobile single-row 8-icon toolbar + [⋯] overflow sheet opening native #dropdown-sort
    const mToolbarBar = await mPage.evaluate(() => {
      const nav = document.querySelector('#global > nav.nav_menu');
      const nr = nav.getBoundingClientRect();
      const sels = [
        '#nav_menu_toggle_aside button',
        '#toggle-read',
        '#toggle-unread',
        '#toggle-starred',
        '#toggle-search',
        '.mark-read-menu .read_all.btn',
        '#actualize',
        '#toggle-aurora-more',
      ];
      const rects = sels.map((s) => nav.querySelector(s)?.getBoundingClientRect()).filter(Boolean);
      const tops = rects.map((r) => Math.round(r.top));
      let overlaps = 0;
      const gaps = [];
      for (let i = 0; i < rects.length - 1; i++) {
        const g = rects[i + 1].left - rects[i].right;
        gaps.push(Number(g.toFixed(1)));
        if (g < -1) overlaps++;
      }
      const gapSpread = gaps.length ? Number((Math.max(...gaps) - Math.min(...gaps)).toFixed(1)) : 99;
      return {
        navH: Math.round(nr.height),
        count: rects.length,
        singleRow: rects.length === 8 && (Math.max(...tops) - Math.min(...tops) <= 1),
        overlaps,
        gaps,
        gapSpread,
        inViewport: rects.every((r) => r.left >= 0 && r.right <= window.innerWidth + 1),
      };
    });
    await mPage.locator('#toggle-aurora-more').click();
    await mPage.waitForSelector('#aurora-mobile-more-wrap .dropdown-menu', { state: 'visible', timeout: 3000 });
    await mPage.waitForTimeout(140);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-more-menu.png') });
    const moreSheetItems = await mPage.evaluate(() => {
      const menu = document.querySelector('#aurora-mobile-more-wrap .dropdown-menu');
      const r = menu.getBoundingClientRect();
      const sortLink = menu.querySelector('a[href="#dropdown-sort"]');
      return {
        itemCount: menu.querySelectorAll('li.item > a').length,
        hasSortLink: !!sortLink,
        sortLabel: sortLink ? sortLink.querySelector('span')?.textContent.trim() : '',
        hasReadLink: !!menu.querySelector('a[href="#dropdown-read"]'),
        inViewport: r.left >= 4 && r.right <= window.innerWidth - 4 && r.height > 120,
      };
    });
    await mPage.locator('#aurora-mobile-more-wrap .dropdown-menu a[href="#dropdown-sort"]').click();
    await mPage.waitForSelector('#nav_menu_sort .dropdown-menu', { state: 'visible', timeout: 3000 });
    const sortOpenedFromMore = await mPage.evaluate(() => {
      const menu = document.querySelector('#nav_menu_sort .dropdown-menu');
      const r = menu.getBoundingClientRect();
      return {
        options: menu.querySelectorAll('li.item > a').length,
        inViewport: r.left >= 4 && r.right <= window.innerWidth - 4 && r.height > 120,
      };
    });
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(80);
    check('Mobile 375px toolbar compresses to single evenly-spaced 42px 8-icon row & [⋯] overflow opens localized sort/read/query/view options',
      mToolbarBar.navH <= 44 && mToolbarBar.singleRow && mToolbarBar.overlaps === 0 && mToolbarBar.gapSpread <= 2 && mToolbarBar.inViewport
      && moreSheetItems.itemCount >= 6 && moreSheetItems.hasSortLink && moreSheetItems.sortLabel === '排序方式'
      && moreSheetItems.hasReadLink && moreSheetItems.inViewport
      && sortOpenedFromMore.options >= 15 && sortOpenedFromMore.inViewport,
      JSON.stringify({ mToolbarBar, moreSheetItems, sortOpenedFromMore }));

    // 1st click on drawer toggle MUST open .aside.visible immediately with steady transform:none!
    await mPage.locator('#nav_menu_toggle_aside button').click();
    await mPage.waitForTimeout(240);
    const drawerOpen = await mPage.evaluate(() => {
      const a = document.getElementById('aside_feed');
      const r = a.getBoundingClientRect();
      const st = getComputedStyle(a);
      return {
        visible: a.classList.contains('visible'),
        w: Math.round(r.width),
        left: Math.round(r.left),
        visCss: st.visibility,
        overscroll: getComputedStyle(a.querySelector('#sidebar')).overscrollBehaviorY,
        transform: st.transform,
      };
    });
    check('Mobile 375px 1st click opens feed drawer cleanly',
      drawerOpen.visible && drawerOpen.w >= 260 && drawerOpen.left === 0 && drawerOpen.visCss === 'visible'
      && drawerOpen.overscroll === 'contain' && drawerOpen.transform === 'none',
      JSON.stringify(drawerOpen));
    await mPage.screenshot({ path: join(OUT, 'mobile-375-drawer-light.png') });

    // Close drawer via .close-aside backdrop -> MUST hide off-screen & block focus IMMEDIATELY (same tick)
    await mPage.locator('#aside_feed + a.close-aside').click({ position: { x: 350, y: 400 } });
    const drawerClosed = await mPage.evaluate(() => {
      const a = document.getElementById('aside_feed');
      const r = a.getBoundingClientRect();
      const st = getComputedStyle(a);
      const firstLink = a.querySelector('a[href]');
      if (firstLink) firstLink.focus();
      return {
        visible: a.classList.contains('visible'),
        right: Math.round(r.right),
        visCss: st.visibility,
        exitAnims: a.getAnimations().length,
        focusBlocked: !firstLink || document.activeElement !== firstLink,
      };
    });
    check('Mobile 375px backdrop closes drawer immediately off-screen & blocks Tab focus',
      !drawerClosed.visible && drawerClosed.visCss === 'hidden' && drawerClosed.right <= 1 && drawerClosed.exitAnims === 0 && drawerClosed.focusBlocked,
      JSON.stringify(drawerClosed));

    // Open mobile search dropdown -> verify unclipped & input reachable
    await mPage.locator('#toggle-search').click();
    await mPage.waitForTimeout(150);
    const mSearch = await mPage.evaluate(() => {
      const m = document.querySelector('#dropdown-search-wrapper .dropdown-menu');
      const inp = m?.querySelector('input[type="search"]');
      const r = m?.getBoundingClientRect();
      const ir = inp?.getBoundingClientRect();
      const hit = ir ? document.elementFromPoint(ir.x + 20, ir.y + ir.height / 2) : null;
      return { ok: !!(r && r.height > 50 && ir && hit === inp && document.activeElement === inp
        && parseFloat(getComputedStyle(inp).fontSize) >= 16), rect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null };
    });
    check('Mobile 375px search dropdown unclipped & clickable', mSearch.ok, JSON.stringify(mSearch));
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(120);

    // Click first article -> verify inline expansion & zero overflow
    await mPage.locator('#stream .flux .flux_header').first().click();
    await mPage.waitForSelector('#stream .flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });
    await mPage.waitForTimeout(200);
    const mRead = await mPage.evaluate(() => {
      const art = document.querySelector('#stream .flux.current.active > article.flux_content');
      const r = art.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        pos: getComputedStyle(art).position,
        h: Math.round(r.height),
      };
    });
    check('Mobile 375px inline reading visible & zero overflow', mRead.overflowX <= 0 && mRead.pos === 'static' && mRead.h > 200, JSON.stringify(mRead));
    await mPage.screenshot({ path: join(OUT, 'mobile-375-reading-light.png') });
    await mPage.emulateMedia({ colorScheme: 'dark' });
    await mPage.waitForTimeout(100);
    await mPage.screenshot({ path: join(OUT, 'mobile-375-reading-dark.png') });
    await mPage.emulateMedia({ colorScheme: 'light' });

    const footnote = await checkFootnoteRoundTrip(mPage);
    const mobileType = await mPage.evaluate(() => {
      const style = getComputedStyle(document.querySelector('.flux.current.active .text'));
      return {
        chrome: document.querySelector('header.header').offsetHeight + document.querySelector('nav.nav_menu').offsetHeight,
        size: style.fontSize,
        line: parseFloat(style.lineHeight),
      };
    });
    check('Mobile prose is 16px and an in-place footnote return clears both sticky toolbars',
      mobileType.size === '16px' && mobileType.line >= 28 && mobileType.line <= 28.8
      && footnote.ok && footnote.back.top > mobileType.chrome, JSON.stringify({ footnote, mobileType }));

    // Live resize continuity: 375 -> 1440 -> 375 (article stays visible in BOTH modes!)
    await mPage.setViewportSize({ width: 1440, height: 900 });
    await mPage.waitForTimeout(180);
    const resizedDesktop = await mPage.evaluate(() => {
      const art = document.querySelector('#stream .flux.current.active > article.flux_content');
      const r = art?.getBoundingClientRect();
      return { pos: art ? getComputedStyle(art).position : null, w: r ? Math.round(r.width) : 0 };
    });
    check('Live resize 375->1440 promotes to 3-pane right reader', resizedDesktop.pos === 'fixed' && resizedDesktop.w > 600, JSON.stringify(resizedDesktop));

    await mPage.setViewportSize({ width: 414, height: 896 });
    await mPage.waitForTimeout(180);
    const resized414 = await mPage.evaluate(() => {
      const art = document.querySelector('#stream .flux.current.active > article.flux_content');
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        pos: art ? getComputedStyle(art).position : null,
        h: art ? Math.round(art.getBoundingClientRect().height) : 0,
      };
    });
    check('Live resize 1440->414 restores inline reading cleanly', resized414.overflowX <= 0 && resized414.pos === 'static' && resized414.h > 200, JSON.stringify(resized414));
    await mPage.screenshot({ path: join(OUT, 'mobile-414-reading-light.png') });

    // darkMode=no contract check
    await mPage.emulateMedia({ colorScheme: 'dark' });
    await mPage.evaluate(() => document.documentElement.classList.remove('darkMode_auto'));
    await mPage.waitForTimeout(80);
    const dmNo = await mPage.evaluate(() => ({
      bg: getComputedStyle(document.body).backgroundColor,
      scheme: getComputedStyle(document.documentElement).colorScheme,
    }));
    check('darkMode=no stays light under dark OS', dmNo.bg === 'rgb(251, 249, 244)' && dmNo.scheme === 'light', JSON.stringify(dmNo));
    await checkPhoneList(mPage, check, 'Chromium');
    await mCtx.close();

    // =========================================================================
    // 5. Cross-Timezone Relative Time & Incremental Load-More Guard
    // =========================================================================
    const tzCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Los_Angeles' });
    const tzPage = await tzCtx.newPage();
    await login(tzPage);
    await tzPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    const tzAudit = await tzPage.evaluate(async () => {
      const stream = document.getElementById('stream');
      const recentLiveCount = stream.querySelectorAll('ul.flux_header span.item-element.date > time[data-aurora-live="1"]').length;
      const oldStaticCount = stream.querySelectorAll('ul.flux_header span.item-element.date > time[data-aurora-ts]:not([data-aurora-live])').length;

      // Inject an archived +08:00 midnight New Year timestamp (UTC-8 local Date() would show 2024-12)
      // AND a future-skewed (+10 min) timestamp (must remain data-aurora-live="1" for auto-refresh).
      const synth = document.createElement('div');
      synth.className = 'flux';
      synth.innerHTML = '<ul class="flux_header"><li class="item"><span class="item-element date"><time datetime="2025-01-01T00:15:00+08:00">2025年1月1日 00:15</time></span></li></ul>';
      stream.appendChild(synth);
      const futureIso = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const synthFuture = document.createElement('div');
      synthFuture.className = 'flux';
      synthFuture.innerHTML = `<ul class="flux_header"><li class="item"><span class="item-element date"><time datetime="${futureIso}">Future</time></span></li></ul>`;
      stream.appendChild(synthFuture);
      await new Promise((r) => setTimeout(r, 80));
      const synthTime = synth.querySelector('time');
      const futureTime = synthFuture.querySelector('time');

      // Verify freshrss:load-more only scans unformatted nodes (leaves already-formatted nodes untouched)
      const firstFormatted = stream.querySelector('ul.flux_header span.item-element.date > time[data-aurora-ts]');
      const prevText = firstFormatted.textContent;
      firstFormatted.textContent = 'SENTINEL_UNTOUCHED';
      document.dispatchEvent(new Event('freshrss:load-more'));
      const untouchedByLoadMore = firstFormatted.textContent === 'SENTINEL_UNTOUCHED';
      firstFormatted.textContent = prevText;
      synth.remove();
      synthFuture.remove();

      return {
        recentLiveCount,
        oldStaticCount,
        synthText: synthTime.textContent.trim(),
        synthFull: synthTime.dataset.fullDate || '',
        synthLive: synthTime.dataset.auroraLive || null,
        futureLive: futureTime.dataset.auroraLive || null,
        untouchedByLoadMore,
      };
    });
    await tzCtx.close();
    check('Cross-timezone (+08:00 in UTC-8) keeps host ISO date (2025-01), keeps future live & skips formatted on load-more',
      tzAudit.synthText === '2025-01' && tzAudit.synthFull === '2025年1月1日 00:15' && tzAudit.synthLive === null
      && tzAudit.futureLive === '1'
      && tzAudit.recentLiveCount >= 10 && tzAudit.oldStaticCount >= 3 && tzAudit.untouchedByLoadMore,
      JSON.stringify(tzAudit));

    // =========================================================================
    // 6. Wide-Screen Touch Drag on #aurora-splitter (1440x900, hasTouch: true)
    // =========================================================================
    const touchCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true });
    const touchPage = await touchCtx.newPage();
    await login(touchPage);
    await touchPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    const touchPre = await touchPage.evaluate(() => {
      const s = document.getElementById('aurora-splitter');
      const st = document.getElementById('stream');
      const r = s.getBoundingClientRect();
      return {
        touchAction: getComputedStyle(s).touchAction,
        beforeW: Math.round(st.getBoundingClientRect().width),
        cx: Math.round(r.x + r.width / 2),
        cy: Math.round(r.y + 200),
      };
    });
    const cdp = await touchCtx.newCDPSession(touchPage);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: touchPre.cx, y: touchPre.cy, id: 1 }],
    });
    for (let i = 1; i <= 9; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: touchPre.cx + i * 10, y: touchPre.cy, id: 1 }],
      });
      await touchPage.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await touchPage.waitForTimeout(120);
    const touchPost = await touchPage.evaluate(() => ({
      afterW: Math.round(document.getElementById('stream').getBoundingClientRect().width),
      saved: localStorage.getItem('aurora_v3_list_width'),
      dragging: document.getElementById('aurora-splitter').classList.contains('dragging'),
    }));
    await touchCtx.close();
    check('Wide-screen touch drag on splitter commits width without browser pan pointercancel',
      touchPre.touchAction === 'none' && !touchPost.dragging
      && touchPost.afterW >= touchPre.beforeW + 75
      && Number(touchPost.saved) === touchPost.afterW,
      JSON.stringify({ touchPre, touchPost }));

    // =========================================================================
    // 7. RTL Safe Fallback & Configure Dropdown Anchoring (html[dir="rtl"] at 1440px)
    // =========================================================================
    const rtlCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const rtlPage = await rtlCtx.newPage();
    await login(rtlPage);
    await rtlPage.addInitScript(() => {
      document.addEventListener('readystatechange', () => {
        if (document.documentElement) document.documentElement.dir = 'rtl';
      });
      if (document.documentElement) document.documentElement.dir = 'rtl';
    });
    await rtlPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await rtlPage.locator('#stream .flux .flux_header').first().click();
    await rtlPage.waitForSelector('#stream .flux.current.active > article.flux_content', { state: 'visible', timeout: 5000 });
    const rtlAudit = await rtlPage.evaluate(() => {
      const clientW = document.documentElement.clientWidth;
      const aside = document.getElementById('aside_feed').getBoundingClientRect();
      const navEntries = document.getElementById('nav_entries')?.getBoundingClientRect();
      const stream = document.getElementById('stream').getBoundingClientRect();
      const art = document.querySelector('#stream .flux.current.active > article.flux_content');
      const footer = art?.querySelector(':scope > footer');
      return {
        dir: document.documentElement.dir,
        hasSplitter: !!document.getElementById('aurora-splitter'),
        overflowX: document.documentElement.scrollWidth - clientW,
        asideRightAligned: Math.abs(aside.right - clientW) <= 1,
        navEntriesAligned: !!(navEntries && Math.abs(navEntries.left - aside.left) <= 1 && Math.abs(navEntries.right - aside.right) <= 1),
        noOverlap: stream.right <= aside.left + 1,
        artPos: art ? getComputedStyle(art).position : null,
        artH: art ? Math.round(art.getBoundingClientRect().height) : 0,
        footerPos: footer ? getComputedStyle(footer).position : null,
      };
    });
    check('RTL fallback disables 3-pane/splitter, aligns nav_entries with aside & expands articles inline without overlap',
      rtlAudit.dir === 'rtl' && !rtlAudit.hasSplitter && rtlAudit.overflowX <= 0
      && rtlAudit.asideRightAligned && rtlAudit.navEntriesAligned && rtlAudit.noOverlap
      && rtlAudit.artPos === 'static' && rtlAudit.artH > 200 && rtlAudit.footerPos === 'static',
      JSON.stringify(rtlAudit));

    // RTL top-bar Configure dropdown opens inward inside viewport (zero off-screen left overflow)
    await rtlPage.locator('header.header .item.configure a.dropdown-toggle').click();
    await rtlPage.waitForTimeout(160);
    const rtlCfgAudit = await rtlPage.evaluate(() => {
      const clientW = document.documentElement.clientWidth;
      const menu = document.querySelector('header.header .item.configure .dropdown-menu');
      const mr = menu?.getBoundingClientRect();
      const links = [...(menu?.querySelectorAll('li.item > a') || [])].slice(0, 6);
      let hitCount = 0;
      for (const a of links) {
        const r = a.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && (hit === a || a.contains(hit))) hitCount++;
      }
      return {
        overflowX: document.documentElement.scrollWidth - clientW,
        left: mr ? Math.round(mr.left) : -999,
        right: mr ? Math.round(mr.right) : 9999,
        clientW,
        checked: links.length,
        hitCount,
      };
    });
    await rtlCtx.close();
    check('RTL desktop Configure menu anchors inward inside viewport & menu items hit-test cleanly',
      rtlCfgAudit.overflowX <= 0 && rtlCfgAudit.left >= 0 && rtlCfgAudit.right <= rtlCfgAudit.clientW
      && rtlCfgAudit.checked >= 6 && rtlCfgAudit.hitCount === rtlCfgAudit.checked,
      JSON.stringify(rtlCfgAudit));

    // =========================================================================
    // 8. Batch 2 Visual & Structural Polish Regressions (Desktop + Mobile)
    // =========================================================================
    const b2Ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const b2Page = await b2Ctx.newPage();
    await login(b2Page);
    await b2Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await b2Page.emulateMedia({ colorScheme: 'light' });

    // 8A. Distraction-free flush-left desktop list: read/website/link/transition hidden, zero idle gutter,
    //     bookmark overlay hidden (0) at rest and revealed (1, icon 0.92) on row hover while starred gold star stays 1.
    const firstNonFavLoc = b2Page.locator('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header').first();
    const listPolishLight = await b2Page.evaluate(() => {
      const firstRow = document.querySelector('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header');
      const favStarIcon = document.querySelector('#stream .flux.favorite > ul.flux_header a.item-element.bookmark img.icon');
      const readLi = firstRow?.querySelector('li.item.manage:has(> a.item-element.read)');
      const readIcon = readLi?.querySelector('img.icon');
      const starLi = firstRow?.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const webLi = firstRow?.querySelector('li.item.website');
      const linkLi = firstRow?.querySelector('li.item.link');
      const titleEl = firstRow?.querySelector('a.item-element.title');
      const tr = document.querySelector('#stream > .transition');
      const textBody = document.querySelector('#stream .flux > article.flux_content .text');
      let articleTransitionVisible = true;
      if (textBody) {
        const probe = document.createElement('div');
        probe.className = 'transition';
        textBody.appendChild(probe);
        articleTransitionVisible = getComputedStyle(probe).display !== 'none';
        probe.remove();
      }
      let readerBtnVisible = false;
      if (firstRow) {
        const probeLi = document.createElement('li');
        probeLi.className = 'item link';
        probeLi.innerHTML = '<button type="button" class="item-element as-link">Read</button>';
        firstRow.appendChild(probeLi);
        readerBtnVisible = getComputedStyle(probeLi).display !== 'none';
        probeLi.remove();
      }
      starLi?.getAnimations().forEach((a) => a.finish());
      favStarIcon?.getAnimations().forEach((a) => a.finish());
      return {
        hasNonFavUnreadRow: !!firstRow,
        readHidden: !!(readLi && getComputedStyle(readLi).display === 'none'),
        websiteHidden: !!(webLi && getComputedStyle(webLi).display === 'none'),
        linkHidden: !!(linkLi && getComputedStyle(linkLi).display === 'none'),
        readerBtnVisible,
        unreadFilter: readIcon ? getComputedStyle(readIcon).filter : '',
        idleActionDisplay: starLi ? getComputedStyle(starLi).display : '',
        opFavStar: favStarIcon ? Number(getComputedStyle(favStarIcon).opacity) : -1,
        favStarFilter: favStarIcon ? getComputedStyle(favStarIcon).filter : '',
        titleW: titleEl ? Math.round(titleEl.getBoundingClientRect().width) : 0,
        streamTransitionHidden: !!(tr && getComputedStyle(tr).display === 'none'),
        articleTransitionVisible,
      };
    });
    await firstNonFavLoc.hover();
    await b2Page.waitForTimeout(160);
    const hoverRevealLight = await b2Page.evaluate(() => {
      const row = document.querySelector('#stream .flux.not_read:not(.favorite):not(.current) > ul.flux_header');
      const starLi = row?.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const icon = starLi?.querySelector('img.icon');
      return {
        hoverActionDisplay: starLi ? getComputedStyle(starLi).display : '',
        opStarHover: icon ? Number(parseFloat(getComputedStyle(icon).opacity).toFixed(2)) : -1,
      };
    });
    await b2Page.mouse.move(10, 10);
    check('Batch 2: Distraction-free flush-left desktop list hides read/website/link/transition, widens title >=350px, reveals overlay on hover-intent (none -> flex, icon 0.92) & keeps starred gold star at 1',
      listPolishLight.hasNonFavUnreadRow
      && listPolishLight.readHidden && listPolishLight.websiteHidden && listPolishLight.linkHidden
      && listPolishLight.readerBtnVisible
      && listPolishLight.unreadFilter.includes('grayscale(1)')
      && listPolishLight.idleActionDisplay === 'none'
      && hoverRevealLight.hoverActionDisplay !== 'none' && Math.abs(hoverRevealLight.opStarHover - 0.92) <= 0.02
      && listPolishLight.opFavStar === 1 && listPolishLight.favStarFilter === 'none'
      && listPolishLight.titleW >= 350
      && listPolishLight.streamTransitionHidden
      && listPolishLight.articleTransitionVisible,
      JSON.stringify({ ...listPolishLight, ...hoverRevealLight }));

    // 8B. Alignment & widths in BOTH wide 38px 1-line mode AND narrow 260px @container 2-line wrap mode
    const measureListAlignment = async (targetPage, prefPx) => {
      await targetPage.evaluate((w) => {
        if (w) document.documentElement.style.setProperty('--list-w-pref', w);
        else document.documentElement.style.removeProperty('--list-w-pref');
      }, prefPx);
      await targetPage.waitForTimeout(100);
      const targetRow = targetPage.locator('#stream .flux.not_read:not(.favorite) > ul.flux_header').first();
      await targetRow.hover();
      await targetPage.waitForTimeout(160);
      const measured = await targetPage.evaluate(() => {
        const row = document.querySelector('#stream .flux.not_read:not(.favorite) > ul.flux_header')
          || document.querySelector('#stream .flux > ul.flux_header');
        const rRect = row.getBoundingClientRect();
        const cy = (el) => {
          const r = el.getBoundingClientRect();
          return Number((r.top + r.height / 2 - rRect.top).toFixed(2));
        };
        const titleEl = row.querySelector('a.item-element.title');
        const dateEl = row.querySelector('span.item-element.date');
        const starImg = row.querySelector('a.bookmark img.icon');
        const range = document.createRange();
        range.selectNodeContents(titleEl.firstChild);
        const line1 = range.getClientRects()[0];
        const line1Cy = Number((line1.top + line1.height / 2 - rRect.top).toFixed(2));
        const starCy = cy(starImg);
        const dateCy = cy(dateEl);
        const titleSt = getComputedStyle(titleEl);
        const cellSt = getComputedStyle(row.querySelector('li.item.titleAuthorSummaryDate'));
        const dateBelowTitle = dateEl.getBoundingClientRect().top >= titleEl.getBoundingClientRect().bottom - 1;
        // On 1-line row, floating action overlay aligns with title Line 1; on 2-line narrow row, it sits on the bottom date line (never overlapping title).
        const alignTargetCy = dateBelowTitle ? dateCy : line1Cy;
        return {
          rowH: Math.round(rRect.height),
          titleW: Math.round(titleEl.getBoundingClientRect().width),
          containerType: cellSt.containerType,
          whiteSpace: titleSt.whiteSpace,
          lineClamp: titleSt.webkitLineClamp,
          dateBelowTitle,
          centers: { starCy, line1Cy, dateCy },
          maxDelta: Number(Math.abs(starCy - alignTargetCy).toFixed(2)),
        };
      });
      await targetPage.mouse.move(10, 10);
      await targetPage.waitForTimeout(40);
      return measured;
    };

    const wideRowAlign = await measureListAlignment(b2Page, null);
    const midRowAlign = await measureListAlignment(b2Page, '310px');
    const mixedRows = await b2Page.evaluate(() => {
      const row = document.querySelector('#stream .flux > ul.flux_header');
      const title = row.querySelector('a.title');
      const original = [...title.childNodes];
      try {
        title.textContent = 'CSS';
        const short = row.offsetHeight;
        title.textContent = 'LongUnbrokenIdentifier'.repeat(8);
        const line = parseFloat(getComputedStyle(title).lineHeight);
        return { short, lines: Math.round(title.offsetHeight / line), overflow: title.scrollWidth - title.clientWidth };
      } finally {
        title.replaceChildren(...original);
      }
    });
    check('Medium list shows up to two lines beside the date, preserving short rows and wrapping long words',
      !midRowAlign.dateBelowTitle && midRowAlign.lineClamp === '2'
      && mixedRows.short === 38 && mixedRows.lines === 2 && mixedRows.overflow <= 1,
      JSON.stringify({ midRowAlign, mixedRows }));
    const narrowRowAlign = await measureListAlignment(b2Page, '260px');
    await measureListAlignment(b2Page, null);
    check('Batch 2: Wide 1440px list stays 38px 1-line (>=350px flush-left title) & aligns hover action slot with title within <=1.0px',
      wideRowAlign.rowH === 38 && wideRowAlign.whiteSpace === 'nowrap'
      && wideRowAlign.titleW >= 350 && wideRowAlign.maxDelta <= 1.0,
      JSON.stringify(wideRowAlign));
    check('Batch 2: Narrow 260px @container list wraps 2-line title (>=220px), tucks date below & anchors hover slot on bottom date row',
      narrowRowAlign.containerType === 'inline-size' && narrowRowAlign.titleW >= 220
      && narrowRowAlign.whiteSpace === 'normal' && narrowRowAlign.lineClamp === '2'
      && narrowRowAlign.dateBelowTitle && narrowRowAlign.maxDelta <= 4.0,
      JSON.stringify(narrowRowAlign));

    // 8C. Typography, 2-col full-width vs 8-col scrollable tables, Light/Dark images & favicon backing, root rem scaling
    await b2Page.locator('#stream .flux .flux_header').first().click();
    await b2Page.waitForSelector('.flux.current.active > article.flux_content', { state: 'visible' });
    await b2Page.waitForTimeout(120);

    const typoAndTablesLight = await b2Page.evaluate(() => {
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const h1 = art.querySelector('header h1.title');
      const h2 = art.querySelector('.text h2');
      const bqLast = art.querySelector('.text blockquote > :last-child');
      const tables = [...art.querySelectorAll('.text table')];
      const wideWrap = tables[0]?.parentElement;
      const narrowWrap = tables[1]?.parentElement;
      const narrowTr = tables[1]?.querySelector('tr');
      const img = art.querySelector('.text img');
      return {
        h1Balance: getComputedStyle(h1).textWrap === 'balance',
        h2Balance: getComputedStyle(h2).textWrap === 'balance',
        bqLastMarginBottom: bqLast ? getComputedStyle(bqLast).marginBottom : '',
        bothWrapped: !!(wideWrap?.classList.contains('table-wrapper') && narrowWrap?.classList.contains('table-wrapper')),
        narrowDisplay: tables[1] ? getComputedStyle(tables[1]).display : '',
        narrowFillDelta: (narrowWrap && narrowTr) ? Math.abs(narrowTr.getBoundingClientRect().width - narrowWrap.clientWidth) : 999,
        lightImgOutline: img ? `${getComputedStyle(img).outlineWidth} ${getComputedStyle(img).outlineStyle}` : '',
      };
    });
    check('Batch 2: Heading balance, blockquote trailing margin, .table-wrapper 2-col 100% width & light image 1px outline',
      typoAndTablesLight.h1Balance && typoAndTablesLight.h2Balance
      && typoAndTablesLight.bqLastMarginBottom === '0px'
      && typoAndTablesLight.bothWrapped && typoAndTablesLight.narrowDisplay === 'table'
      && typoAndTablesLight.narrowFillDelta <= 2
      && typoAndTablesLight.lightImgOutline === '1px solid',
      JSON.stringify(typoAndTablesLight));

    // Exercise rich feed markup without changing the stored corpus.
    const richText = await b2Page.evaluate(() => {
      const text = document.querySelector('.flux.current.active .text');
      const sample = document.createElement('section');
      sample.innerHTML = `
        <h1>Article section</h1><h2>Subsection</h2><h3>Topic</h3><h6>Note</h6>
        <details><summary>Show details</summary><p>English与中文</p></details>
        <figure class="enclosure"><p class="enclosure-content"><video style="aspect-ratio:9/16"></video></p>
        <figcaption class="enclosure-description">Portrait clip</figcaption></figure>`;
      text.append(sample);
      try {
        const details = sample.querySelector('details');
        const video = sample.querySelector('video');
        const paragraph = details.querySelector('p');
        const closedHeight = details.offsetHeight;
        const folded = !details.open && !paragraph.checkVisibility();
        details.querySelector('summary').click();
        const style = (el) => getComputedStyle(el);
        return {
          font: style(text).fontSize,
          base: style(document.body).fontSize,
          list: style(document.querySelector('#stream .flux a.item-element.title')).fontSize,
          sizes: [...sample.querySelectorAll('h1,h2,h3,h6')].map(h => parseFloat(style(h).fontSize)),
          toggled: folded && details.open && paragraph.checkVisibility() && details.offsetHeight > closedHeight,
          captionGap: sample.querySelector('figcaption').getBoundingClientRect().top - video.getBoundingClientRect().bottom,
          videoFit: style(video).objectFit === 'contain' && video.offsetHeight > 0 && video.offsetHeight <= innerHeight * 0.8 + 1,
          mono: style(text.querySelector('pre')).fontFamily === style(text.querySelector('code')).fontFamily,
          spacing: !CSS.supports('text-autospace', 'normal') || (style(text).textAutospace === 'normal'
            && style(text.querySelector('pre')).textAutospace === 'no-autospace'),
        };
      } finally {
        sample.remove();
      }
    });
    check('Reading size, heading hierarchy and mixed-script spacing preserve list density and code',
      richText.font === '16px' && richText.base === '15.5px' && richText.list === '13.5px'
      && richText.sizes.every((size, i, sizes) => !i || size < sizes[i - 1]) && richText.sizes.at(-1) >= 15
      && richText.mono && richText.spacing, JSON.stringify(richText));
    check('Native disclosure expands and portrait enclosures fit with one caption gap',
      richText.toggled && richText.videoFit && Math.abs(richText.captionGap - 8) <= 1, JSON.stringify(richText));

    const roundTrip = await checkFootnoteRoundTrip(b2Page);
    check('Desktop footnote click and Enter on its backlink stay in the reading pane',
      roundTrip.ok, JSON.stringify(roundTrip));
    const untouched = await b2Page.evaluate(() => {
      const text = document.querySelector('.flux.current.active .text');
      const sup = document.createElement('sup');
      const link = document.createElement('a');
      // A malformed escape stays native even when it happens to match an ID.
      const malformed = document.createElement('span');
      malformed.id = '%ZZ';
      sup.append(link, malformed);
      text.append(sup);
      try {
        const probe = (href, options = {}) => {
          link.setAttribute('href', href);
          let allowed = false;
          // Observe the delegated handlers, then cancel the synthetic navigation.
          window.addEventListener('click', (event) => {
            allowed = !event.defaultPrevented;
            event.preventDefault();
          }, { once: true });
          link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...options }));
          return allowed;
        };
        const original = text.closest('.flux').dataset.link;
        const absolute = original + '#rss-note';
        if (text.querySelector('[data-sanitized-id="rss-ref"] a').getAttribute('href') !== absolute) return false;
        const pass = probe('#fn1', { ctrlKey: true }) && probe('#missing') && probe('#stream')
          && probe('https://sandbox.aurora.local/article#fn1') && probe('#%ZZ')
          && probe(absolute, { metaKey: true }) && probe(original + '?other=1#rss-note')
          && probe(original + '0#rss-note') && probe(original + '#missing')
          && probe('https://other.invalid/articles/001#rss-note');
        link.setAttribute('download', '');
        return pass && probe('#fn1') && probe(absolute);
      } finally {
        sup.remove();
      }
    });
    check('Footnote handling leaves modified clicks, foreign or missing targets and downloads alone', untouched);

    // Nested & layout-table guard (Advisory A2 + V2EX/newsletter single-row border="0" & role="presentation"):
    // only top-level data tables get .table-wrapper; inner tables and layout tables stay native unwrapped.
    const nestedTableAudit = await b2Page.evaluate(() => {
      const flux = document.querySelector('.flux.current.active');
      const text = flux.querySelector('article.flux_content .text');
      const holder = document.createElement('div');
      holder.id = 'aurora-nested-table-probe';
      holder.innerHTML = [
        '<table id="outer-probe-tbl"><tbody><tr><td>Outer</td><td><table id="inner-probe-tbl"><tbody><tr><td>Inner</td></tr></tbody></table></td></tr></tbody></table>',
        '<div data-reply-id="42"><table id="layout-probe-tbl" cellpadding="0" cellspacing="0" border="0" width="100%"><tbody><tr><td width="48">av</td><td width="10"></td><td>reply body</td></tr></tbody></table></div>',
        '<div data-reply-id="43"><table id="v2ex-nested-th" border="0" width="100%"><tbody><tr><td><table><thead><tr><th>InnerH</th></tr></thead><tbody><tr><td>InnerV</td></tr></tbody></table></td></tr></tbody></table></div>',
        '<table id="pres-probe-tbl" role="presentation" width="100%"><tbody><tr><td>A</td></tr><tr><td>B</td></tr></tbody></table>',
        '<table id="wide-1row-b0" border="0"><tbody><tr><td>列一</td><td>列二</td><td>列三</td><td>列四</td><td>列五</td><td>列六</td><td>列七</td><td>列八</td></tr></tbody></table>',
        '<table id="multi-b0-probe-tbl" border="0"><tbody><tr><td>Row 1</td><td>Val 1</td></tr><tr><td>Row 2</td><td>Val 2</td></tr></tbody></table>',
      ].join('');
      text.appendChild(holder);
      try {
        flux.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
        flux.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
        const textW = text.clientWidth;
        const outer = document.getElementById('outer-probe-tbl');
        const inner = document.getElementById('inner-probe-tbl');
        const layoutTbl = document.getElementById('layout-probe-tbl');
        const v2exNestedTh = document.getElementById('v2ex-nested-th');
        const presTbl = document.getElementById('pres-probe-tbl');
        const wide1RowB0 = document.getElementById('wide-1row-b0');
        const multiB0 = document.getElementById('multi-b0-probe-tbl');
        return {
          outerWrappedOnce: !!(outer?.parentElement?.classList.contains('table-wrapper')
            && !outer.parentElement.parentElement?.classList.contains('table-wrapper')),
          innerStaysInTd: inner?.parentElement?.tagName === 'TD',
          innerDisplay: inner ? getComputedStyle(inner).display : '',
        layoutStaysUnwrapped: layoutTbl?.parentElement?.getAttribute('data-reply-id') === '42',
          layoutDisplay: layoutTbl ? getComputedStyle(layoutTbl).display : '',
          layoutFullWidth: !!(layoutTbl && Math.abs(layoutTbl.getBoundingClientRect().width - textW) <= 4),
          layoutBorderTop: layoutTbl ? getComputedStyle(layoutTbl).borderTopWidth : '',
          presStaysUnwrapped: presTbl?.parentElement === holder,
          presDisplay: presTbl ? getComputedStyle(presTbl).display : '',
          presFullWidth: !!(presTbl && Math.abs(presTbl.getBoundingClientRect().width - textW) <= 4),
          wide1RowB0Wrapped: !!wide1RowB0?.parentElement?.classList.contains('table-wrapper'),
          v2exNestedThUnwrapped: v2exNestedTh?.parentElement?.getAttribute('data-reply-id') === '43',
          multiRowBorder0Wrapped: !!multiB0?.parentElement?.classList.contains('table-wrapper'),
        };
      } finally {
        holder.remove();
      }
    });
    check('Batch 2: wrapArticleTables wraps data tables (incl. 1-row 8-col border="0") while keeping V2EX & presentation layout tables native full-width',
      nestedTableAudit.outerWrappedOnce && nestedTableAudit.innerStaysInTd && nestedTableAudit.innerDisplay === 'table'
      && nestedTableAudit.layoutStaysUnwrapped && nestedTableAudit.layoutDisplay === 'table' && nestedTableAudit.layoutFullWidth && nestedTableAudit.layoutBorderTop === '0px'
      && nestedTableAudit.presStaysUnwrapped && nestedTableAudit.presDisplay === 'table' && nestedTableAudit.presFullWidth
      && nestedTableAudit.wide1RowB0Wrapped && nestedTableAudit.v2exNestedThUnwrapped && nestedTableAudit.multiRowBorder0Wrapped,
      JSON.stringify(nestedTableAudit));

    // Dark-mode B1 warm stone paper diagram backing + pure compositor opacity(0.9) soften + dark <pre> border + dark favicon backing
    await b2Page.emulateMedia({ colorScheme: 'dark' });
    await b2Page.mouse.move(10, 10);
    await b2Page.waitForTimeout(80);
    const darkVisuals = await b2Page.evaluate(() => {
      const rootSt = getComputedStyle(document.documentElement);
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const img = art.querySelector('.text figure img');
      const pre = art.querySelector('.text pre');
      const fav = document.querySelector('#aside_feed img.favicon');
      const idleStarLi = document.querySelector('#stream .flux.not_read:not(.current):not(.favorite) li.item.manage:has(> a.item-element.bookmark)');
      const favStar = document.querySelector('#stream .flux.favorite a.bookmark img.icon');
      idleStarLi?.getAnimations().forEach((a) => a.finish());
      favStar?.getAnimations().forEach((a) => a.finish());
      return {
        textRead: rootSt.getPropertyValue('--text-read').trim().toUpperCase(),
        textMuted: rootSt.getPropertyValue('--text-muted').trim().toUpperCase(),
        bgHover: rootSt.getPropertyValue('--bg-hover').trim().toUpperCase(),
        bgActive: rootSt.getPropertyValue('--bg-active').trim().toUpperCase(),
        idleActionDisplay: idleStarLi ? getComputedStyle(idleStarLi).display : '',
        favStarOp: favStar ? Number(getComputedStyle(favStar).opacity) : -1,
        imgBg: img ? getComputedStyle(img).backgroundColor : '',
        imgFilter: img ? getComputedStyle(img).filter : '',
        imgOpacity: img ? Number(parseFloat(getComputedStyle(img).opacity).toFixed(2)) : -1,
        preBorder: pre ? getComputedStyle(pre).borderTopWidth : '',
        favBg: fav ? getComputedStyle(fav).backgroundColor : '',
        favShadow: fav ? getComputedStyle(fav).boxShadow : '',
      };
    });
    await b2Page.locator('#stream .flux.not_read:not(.current):not(.favorite) > ul.flux_header').first().hover();
    await b2Page.waitForTimeout(120);
    const darkHoverStarOp = await b2Page.evaluate(() => {
      const li = document.querySelector('#stream .flux.not_read:not(.current):not(.favorite) li.item.manage:has(> a.item-element.bookmark)');
      const icon = li?.querySelector('img.icon');
      return {
        liDisplay: li ? getComputedStyle(li).display : '',
        iconOp: icon ? Number(parseFloat(getComputedStyle(icon).opacity).toFixed(2)) : -1,
      };
    });
    await b2Page.mouse.move(10, 10);
    await b2Page.emulateMedia({ colorScheme: 'light' });
    check('Batch 2: Dark AA tokens, overlay none -> flex & icon 0.88 on hover-intent (starred 1), #D8D1C5 diagram backing + pure opacity(0.9), pre border & favicon rim',
      darkVisuals.textRead === '#989082' && darkVisuals.textMuted === '#9C9485'
      && darkVisuals.bgHover === '#2B2722' && darkVisuals.bgActive === '#1C2F27'
      && darkVisuals.idleActionDisplay === 'none' && darkHoverStarOp.liDisplay !== 'none' && Math.abs(darkHoverStarOp.iconOp - 0.88) <= 0.02
      && darkVisuals.favStarOp === 1
      && darkVisuals.imgBg === 'rgb(216, 209, 197)' && darkVisuals.imgFilter === 'none' && Math.abs(darkVisuals.imgOpacity - 0.9) <= 0.02
      && darkVisuals.preBorder === '1px'
      && darkVisuals.favBg !== 'rgba(0, 0, 0, 0)' && darkVisuals.favShadow !== 'none',
      JSON.stringify({ ...darkVisuals, darkHoverStarOp }));

    // Root rem font scaling (16px -> 20px = 1.25x proportional scale with zero horizontal overflow)
    const remScale = await b2Page.evaluate(() => {
      const readSizes = () => ({
        body: parseFloat(getComputedStyle(document.body).fontSize),
        listTitle: parseFloat(getComputedStyle(document.querySelector('#stream .flux a.item-element.title')).fontSize),
        h1: parseFloat(getComputedStyle(document.querySelector('.flux.current.active header h1.title')).fontSize),
      });
      const base = readSizes();
      document.documentElement.style.fontSize = '20px';
      const scaled = readSizes();
      const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      document.documentElement.style.fontSize = '';
      return {
        base,
        scaled,
        overflowX,
        ratios: {
          body: Number((scaled.body / base.body).toFixed(3)),
          listTitle: Number((scaled.listTitle / base.listTitle).toFixed(3)),
          h1: Number((scaled.h1 / base.h1).toFixed(3)),
        },
      };
    });
    check('Batch 2: Root rem scaling (20px = 1.25x) scales prose, list & headings proportionally with zero overflow',
      remScale.overflowX <= 0
      && remScale.ratios.body === 1.25 && remScale.ratios.listTitle === 1.25 && remScale.ratios.h1 === 1.25,
      JSON.stringify(remScale));

    // Top-level host alert placement (B4 + A6): [hidden] alerts ignored, 1..3+ stacked alerts render
    // above the fold with zero 796px blank gap, without inflating sidebar or occluding 3-pane reader
    const normalAlertAudit = await b2Page.evaluate(() => {
      const hiddenProbe = document.createElement('div');
      hiddenProbe.className = 'alert alert-warn';
      hiddenProbe.hidden = true;
      document.body.prepend(hiddenProbe);
      const streamTopWithHidden = Math.round(document.getElementById('stream').getBoundingClientRect().top);
      hiddenProbe.remove();

      const globalEl = document.getElementById('global');
      const a1 = document.createElement('div');
      a1.className = 'alert alert-warn';
      a1.textContent = 'FreshRSS warning #1: proxy / base_url check';
      const a2 = document.createElement('div');
      a2.className = 'alert alert-error';
      a2.textContent = 'FreshRSS warning #2: Content-Security-Policy check';
      const a3 = document.createElement('div');
      a3.className = 'alert alert-info';
      a3.textContent = 'FreshRSS notice #3: extension banner check';
      document.body.prepend(a1);
      globalEl.prepend(a3);
      globalEl.prepend(a2);
      try {
        const r1 = a1.getBoundingClientRect();
        const r2 = a2.getBoundingClientRect();
        const r3 = a3.getBoundingClientRect();
        const asideW = Math.round(document.getElementById('aside_feed').getBoundingClientRect().width);
        const streamTop = Math.round(document.getElementById('stream').getBoundingClientRect().top);
        const gapAfterA3 = streamTop - Math.round(r3.bottom);
        const reader = document.querySelector('.flux.current.active > article.flux_content');
        const readerRect = reader.getBoundingClientRect();
        const hit1 = document.elementFromPoint(r1.left + 20, r1.top + r1.height / 2);
        return {
          streamTopWithHidden,
          a1Top: Math.round(r1.top),
          noAlertOverlap: r2.top >= r1.bottom - 1 && r3.top >= r2.bottom - 1,
          gapAfterA3,
          asideW,
          noReaderOcclusion: r1.right <= readerRect.left + 1 && r2.right <= readerRect.left + 1 && r3.right <= readerRect.left + 1,
          hitAlert1: !!(hit1 && (a1 === hit1 || a1.contains(hit1))),
        };
      } finally {
        a1.remove();
        a2.remove();
        a3.remove();
      }
    });
    await b2Page.goto(`${BASE}/i/?a=reader&state=3`, { waitUntil: 'networkidle' });
    const readerAlertAudit = await b2Page.evaluate(() => {
      const a1 = document.createElement('div');
      a1.className = 'alert alert-error';
      a1.textContent = 'FreshRSS warning: Content-Security-Policy check in Reader view';
      document.body.prepend(a1);
      try {
        const r = a1.getBoundingClientRect();
        const streamTop = Math.round(document.getElementById('stream').getBoundingClientRect().top);
        const aside = document.getElementById('aside_feed');
        const asideW = aside ? Math.round(aside.getBoundingClientRect().width) : 0;
        const hit = document.elementFromPoint(r.left + 40, r.top + r.height / 2);
        return {
          top: Math.round(r.top),
          left: Math.round(r.left),
          streamBelowAlert: streamTop >= Math.round(r.bottom) - 1,
          asideW,
          hitAlert: !!(hit && (a1 === hit || a1.contains(hit))),
        };
      } finally {
        a1.remove();
      }
    });
    check('Batch 2: Top-level alerts ignore [hidden], stack 3+ alerts with zero blank gap, and render above the fold in Normal & Reader',
      normalAlertAudit.streamTopWithHidden === 46
      && normalAlertAudit.a1Top >= 46 && normalAlertAudit.a1Top <= 72
      && normalAlertAudit.noAlertOverlap
      && normalAlertAudit.gapAfterA3 >= 0 && normalAlertAudit.gapAfterA3 <= 16
      && normalAlertAudit.asideW === 240 && normalAlertAudit.noReaderOcclusion && normalAlertAudit.hitAlert1
      && readerAlertAudit.top >= 46 && readerAlertAudit.top <= 72
      && readerAlertAudit.left <= 24 && readerAlertAudit.asideW === 0
      && readerAlertAudit.streamBelowAlert && readerAlertAudit.hitAlert,
      JSON.stringify({ normalAlertAudit, readerAlertAudit }));
    await b2Ctx.close();

    // 8D. Mobile (375x812, touch pointer) distraction-free row + first-line alignment + table scroll/wrap + single-frame secondary toolbar scroll-away & .aside.visible priority (D1 / B3)
    const mobB2Ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
    const mobB2Page = await mobB2Ctx.newPage();
    await login(mobB2Page);
    await mobB2Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await mobB2Page.emulateMedia({ colorScheme: 'light' });
    const mobRowAlign = await mobB2Page.evaluate(() => {
      const row = document.querySelector('#stream .flux.not_read:not(.favorite) > ul.flux_header');
      const favStar = document.querySelector('#stream .flux.favorite > ul.flux_header a.bookmark img.icon');
      const rTop = row.getBoundingClientRect().top;
      const cy = (el) => {
        const r = el.getBoundingClientRect();
        return Number((r.top + r.height / 2 - rTop).toFixed(2));
      };
      const titleEl = row.querySelector('a.item-element.title');
      const dateEl = row.querySelector('span.item-element.date');
      const starImg = row.querySelector('a.bookmark img.icon');
      const readLi = row.querySelector('li.item.manage:has(> a.item-element.read)');
      const webLi = row.querySelector('li.item.website');
      const linkLi = row.querySelector('li.item.link');
      const dateCy = cy(dateEl);
      const starCy = cy(starImg);
      const source = webLi.querySelector('a');
      const vals = [dateCy, starCy, cy(source)];
      return {
        readHidden: !!(readLi && getComputedStyle(readLi).display === 'none'),
        sourceVisible: source.clientWidth > 0 && source.getBoundingClientRect().right <= dateEl.getBoundingClientRect().left
          && source.getBoundingClientRect().top >= titleEl.getBoundingClientRect().bottom,
        linkHidden: !!(linkLi && getComputedStyle(linkLi).display === 'none'),
        titleW: Math.round(titleEl.getBoundingClientRect().width),
        opStarLight: Number(parseFloat(getComputedStyle(starImg).opacity).toFixed(2)),
        opFavStar: favStar ? Number(parseFloat(getComputedStyle(favStar).opacity).toFixed(2)) : -1,
        vals,
        maxDelta: Number((Math.max(...vals) - Math.min(...vals)).toFixed(2)),
      };
    });
    await mobB2Page.emulateMedia({ colorScheme: 'dark' });
    await mobB2Page.waitForTimeout(60);
    const mobStarDarkOp = await mobB2Page.evaluate(() => {
      const starImg = document.querySelector('#stream .flux.not_read:not(.favorite) > ul.flux_header a.bookmark img.icon');
      starImg?.getAnimations().forEach((a) => a.finish());
      return starImg ? Number(parseFloat(getComputedStyle(starImg).opacity).toFixed(2)) : -1;
    });
    await mobB2Page.emulateMedia({ colorScheme: 'light' });
    check('Mobile 375px keeps full-width titles and aligns the feed filter, date and bookmark within 1px',
      mobRowAlign.readHidden && mobRowAlign.sourceVisible && mobRowAlign.linkHidden
      && mobRowAlign.titleW >= 340
      && Math.abs(mobRowAlign.opStarLight - 0.28) <= 0.02
      && Math.abs(mobStarDarkOp - 0.30) <= 0.02
      && mobRowAlign.opFavStar === 1
      && mobRowAlign.maxDelta <= 1.0,
      JSON.stringify({ ...mobRowAlign, mobStarDarkOp }));

    await mobB2Page.locator('#stream .flux .flux_header').first().click();
    await mobB2Page.waitForSelector('#stream .flux.current.active > article.flux_content', { state: 'visible' });

    const mobTablesAudit = await mobB2Page.evaluate(() => {
      const flux = document.querySelector('#stream .flux.current.active');
      const text = flux.querySelector('article.flux_content .text');
      const holder = document.createElement('div');
      holder.innerHTML = '<table id="mob-long-2col"><thead><tr><th>两列中文超长表头排印换行测试字段一</th><th>两列中文超长表头排印换行测试字段二</th></tr></thead><tbody><tr><td>左列内容</td><td>右列内容</td></tr></tbody></table>';
      text.appendChild(holder);
      try {
        flux.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
        const wideTbl = text.querySelectorAll('.table-wrapper > table')[0];
        const wideWrap = wideTbl?.parentElement;
        const firstThW = wideTbl?.querySelector('th')?.getBoundingClientRect().width || 0;
        const long2Wrap = document.getElementById('mob-long-2col')?.parentElement;
        return {
          wideScrollable: !!(wideWrap && wideWrap.scrollWidth > wideWrap.clientWidth + 120),
          firstThW: Math.round(firstThW),
          long2NoScroll: !!(long2Wrap && long2Wrap.scrollWidth <= long2Wrap.clientWidth + 1),
        };
      } finally {
        holder.remove();
      }
    });
    check('Batch 2: Mobile 375px 8-col table scrolls horizontally with readable column floor while long-header 2-col table wraps without horizontal scroll',
      mobTablesAudit.wideScrollable && mobTablesAudit.firstThW >= 70 && mobTablesAudit.long2NoScroll,
      JSON.stringify(mobTablesAudit));

    // Single-frame downward scroll (80 -> 162) hides nav.nav_menu while keeping header.header & nav#nav_entries pinned
    await mobB2Page.evaluate(() => window.scrollTo(0, 80));
    await mobB2Page.waitForTimeout(50);
    await mobB2Page.evaluate(() => window.scrollTo(0, 162));
    await mobB2Page.waitForTimeout(80);
    const mobScrolledDown = await mobB2Page.evaluate(() => {
      const nav = document.querySelector('#global > nav.nav_menu');
      nav.getAnimations().forEach((a) => a.finish());
      const hdr = document.querySelector('header.header').getBoundingClientRect();
      const bot = document.getElementById('nav_entries').getBoundingClientRect();
      const st = getComputedStyle(nav);
      return {
        hiddenCls: document.documentElement.classList.contains('aurora-mobile-nav-hidden'),
        navOpacity: parseFloat(st.opacity),
        navPe: st.pointerEvents,
        hdrTop: Math.round(hdr.top),
        botBottom: Math.round(bot.bottom),
      };
    });
    // Single-frame upward scroll by -16px (162 -> 146, exact B3 repro) MUST immediately reveal & restore pointer-events
    await mobB2Page.evaluate(() => window.scrollTo(0, 146));
    await mobB2Page.waitForTimeout(80);
    const mobSingleUpReveal = await mobB2Page.evaluate(() => {
      const nav = document.querySelector('#global > nav.nav_menu');
      nav.getAnimations().forEach((a) => a.finish());
      const st = getComputedStyle(nav);
      return {
        hiddenCls: document.documentElement.classList.contains('aurora-mobile-nav-hidden'),
        navOpacity: parseFloat(st.opacity),
        navPe: st.pointerEvents,
        navTransform: st.transform,
      };
    });
    // Scroll down again to hide (146 -> 230), then test shortcut T (.aside.visible without scroll) AND focusin reveal
    await mobB2Page.evaluate(() => window.scrollTo(0, 230));
    await mobB2Page.waitForTimeout(80);
    const asideOverride = await mobB2Page.evaluate(() => {
      const nav = document.querySelector('#global > nav.nav_menu');
      const aside = document.getElementById('aside_feed');
      nav.getAnimations().forEach((a) => a.finish());
      const hiddenBefore = document.documentElement.classList.contains('aurora-mobile-nav-hidden');
      aside.classList.add('visible');
      // Discrete pointer-events flips to auto synchronously even before 180ms transform/opacity transition finishes
      const peImmediate = getComputedStyle(nav).pointerEvents;
      nav.getAnimations().forEach((a) => a.finish());
      const st = getComputedStyle(nav);
      const res = {
        hiddenBefore,
        peImmediate,
        opWhileOpen: parseFloat(st.opacity),
        peWhileOpen: st.pointerEvents,
        tfWhileOpen: st.transform,
      };
      aside.classList.remove('visible');
      nav.getAnimations().forEach((a) => a.finish());
      return res;
    });
    await mobB2Page.evaluate(() => document.querySelector('#global > nav.nav_menu button, #global > nav.nav_menu a')?.focus());
    const revealedOnFocus = await mobB2Page.evaluate(() =>
      !document.documentElement.classList.contains('aurora-mobile-nav-hidden')
    );
    await mobB2Ctx.close();
    check('Batch 2: Mobile secondary toolbar hides on downward scroll & immediately reveals on single-frame -16px upward scroll, .aside.visible, or focusin',
      mobScrolledDown.hiddenCls && mobScrolledDown.navOpacity === 0 && mobScrolledDown.navPe === 'none'
      && mobScrolledDown.hdrTop === 0 && mobScrolledDown.botBottom === 812
      && !mobSingleUpReveal.hiddenCls && mobSingleUpReveal.navOpacity === 1
      && mobSingleUpReveal.navPe !== 'none' && mobSingleUpReveal.navTransform === 'none'
      && asideOverride.hiddenBefore && asideOverride.peImmediate !== 'none'
      && asideOverride.opWhileOpen === 1 && asideOverride.peWhileOpen !== 'none' && asideOverride.tfWhileOpen === 'none'
      && revealedOnFocus,
      JSON.stringify({ mobScrolledDown, mobSingleUpReveal, asideOverride, revealedOnFocus }));

    // 9. In-article `.tags` overflow popup (`tags.phtml` > 7 tags) must stay unclipped inside
    //    `article.flux_content` (3-pane desktop & 375px mobile), render native menu rows (not pills),
    //    and keep `a.dropdown-close` hidden when closed & transparent backdrop when open.
    const tagsCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const tagsPage = await tagsCtx.newPage();
    await login(tagsPage);
    await tagsPage.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    const shortTagRow = tagsPage.locator('#stream .flux', { hasText: '13 标签' }).first();
    await shortTagRow.locator('ul.flux_header').click();
    await tagsPage.waitForSelector('.flux.current.active > article.flux_content > .content .list-tags .dropdown > a.dropdown-toggle', { state: 'visible', timeout: 5000 });
    const closedCloseBackdrop = await tagsPage.evaluate(() => {
      const closeEl = document.querySelector('.flux.current.active > article.flux_content > .content .list-tags .dropdown > a.dropdown-close');
      return closeEl ? getComputedStyle(closeEl).display : 'missing';
    });
    await tagsPage.locator('.flux.current.active > article.flux_content > .content .list-tags .dropdown > a.dropdown-toggle').click();
    await tagsPage.waitForSelector('.flux.current.active > article.flux_content > .content .list-tags .dropdown > .dropdown-menu', { state: 'visible', timeout: 5000 });
    await tagsPage.waitForTimeout(140);
    await tagsPage.screenshot({ path: join(OUT, 'fix-article-tags-dropdown.png') });
    const desktopTagDrop = await tagsPage.evaluate(() => {
      const art = document.querySelector('.flux.current.active > article.flux_content');
      const menu = art.querySelector('.content .list-tags .dropdown > .dropdown-menu');
      const closeEl = art.querySelector('.content .list-tags .dropdown > a.dropdown-close');
      const ar = art.getBoundingClientRect();
      const mr = menu.getBoundingClientRect();
      const links = [...menu.querySelectorAll('li.item > a')];
      let hits = 0;
      let nonPillRows = 0;
      for (const a of links) {
        const r = a.getBoundingClientRect();
        const cx = r.left + Math.min(r.width / 2, 24);
        const cy = r.top + r.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        if (hit && (hit === a || a.contains(hit))) hits++;
        const st = getComputedStyle(a);
        if (parseFloat(st.borderRadius) <= 10 && st.backgroundColor === 'rgba(0, 0, 0, 0)') nonPillRows++;
      }
      const cst = closeEl ? getComputedStyle(closeEl) : null;
      return {
        insidePaneX: mr.left >= ar.left + 4 && mr.right <= ar.right - 4,
        insidePaneY: mr.top >= ar.top && mr.bottom <= ar.bottom,
        menuLeft: Math.round(mr.left),
        paneLeft: Math.round(ar.left),
        count: links.length,
        hits,
        nonPillRows,
        backdropFixedTransparent: !!(cst && cst.position === 'fixed' && cst.backgroundColor === 'rgba(0, 0, 0, 0)'),
      };
    });
    // Click outside inside the reading pane to verify native `.dropdown-close` dismisses menu
    await tagsPage.mouse.click(1380, 120);
    await tagsPage.waitForTimeout(60);
    const closedByOutsideClick = await tagsPage.evaluate(() => location.hash === '#close');

    // Narrow 375px mobile viewport clamp check
    await tagsPage.setViewportSize({ width: 375, height: 812 });
    await tagsPage.waitForTimeout(100);
    const mobToggle = tagsPage.locator('.flux.current.active > article.flux_content > .content .list-tags .dropdown > a.dropdown-toggle');
    await mobToggle.scrollIntoViewIfNeeded();
    await mobToggle.click();
    await tagsPage.waitForSelector('.flux.current.active > article.flux_content > .content .list-tags .dropdown > .dropdown-menu', { state: 'visible', timeout: 5000 });
    await tagsPage.waitForTimeout(140);
    const mobileTagDrop = await tagsPage.evaluate(() => {
      const menu = document.querySelector('.flux.current.active > article.flux_content > .content .list-tags .dropdown > .dropdown-menu');
      const mr = menu.getBoundingClientRect();
      return {
        transparent: getComputedStyle(menu.parentElement.querySelector(':scope > .dropdown-close')).backgroundColor === 'rgba(0, 0, 0, 0)',
        pills: [...menu.closest('.list-tags').querySelectorAll(':scope > .item.tag > a.link-tag, :scope > .item.tag > .dropdown > a.dropdown-toggle')]
          .filter(a => a.offsetWidth).map(a => a.offsetHeight),
        insideViewportX: mr.left >= 4 && mr.right <= window.innerWidth - 4,
        left: Math.round(mr.left),
        right: Math.round(mr.right),
        vw: window.innerWidth,
      };
    });
    await tagsCtx.close();
    check('In-article .tags overflow dropdown stays unclipped in 3-pane & mobile, renders menu rows & dismisses via backdrop',
      closedCloseBackdrop === 'none'
      && desktopTagDrop.insidePaneX && desktopTagDrop.insidePaneY
      && desktopTagDrop.count === 6 && desktopTagDrop.hits === 6 && desktopTagDrop.nonPillRows === 6
      && desktopTagDrop.backdropFixedTransparent && closedByOutsideClick
      && mobileTagDrop.insideViewportX && mobileTagDrop.transparent
      && mobileTagDrop.pills.length === 8 && mobileTagDrop.pills.every(h => h >= 30),
      JSON.stringify({ closedCloseBackdrop, desktopTagDrop, closedByOutsideClick, mobileTagDrop }));

    // 10. Real auto_load_more pagination (A2) + post-wheel hover recovery (B2) + row-end reader button & preference fallbacks (B1) + coarse wide-screen gear exclusion (A1)
    const p1Ctx = await browser.newContext({ viewport: { width: 1440, height: 430 } });
    const p1Page = await p1Ctx.newPage();
    const almRequests = [];
    p1Page.on('request', (req) => {
      const u = req.url();
      if (u.includes('ajax=1') && (u.includes('next=') || u.includes('cid='))) almRequests.push(u);
    });
    await login(p1Page);
    almRequests.length = 0;
    await p1Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await p1Page.waitForTimeout(220);
    const almTop = await p1Page.evaluate(() => ({
      count: document.querySelectorAll('#stream .flux').length,
      hasLoadMore: !!document.getElementById('load_more'),
      offsetH: document.scrollingElement.offsetHeight,
      innerH: window.innerHeight,
    }));
    const almReqsAtTop = almRequests.length;

    // B2: Hover row 2 bookmark center, wheel-scroll 40px so row 3 moves under stationary cursor, wait >60ms -> row 3 bookmark must activate & hit-test cleanly
    const row2Hdr = p1Page.locator('#stream .flux > ul.flux_header').nth(1);
    await row2Hdr.hover();
    await p1Page.waitForTimeout(120);
    const b2StarPt = await p1Page.evaluate(() => {
      const row2 = document.querySelectorAll('#stream .flux > ul.flux_header')[1];
      const bm = row2?.querySelector('a.item-element.bookmark');
      const r = bm?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    });
    let b2PostWheel = { ok: false };
    if (b2StarPt) {
      await p1Page.mouse.move(b2StarPt.x, b2StarPt.y);
      await p1Page.waitForTimeout(90);
      await p1Page.mouse.wheel(0, 42);
      await p1Page.waitForTimeout(180);
      b2PostWheel = await p1Page.evaluate(({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        const bm = hit?.closest?.('a.item-element.bookmark');
        const hdr = bm?.closest?.('ul.flux_header');
        const idx = hdr ? [...document.querySelectorAll('#stream .flux > ul.flux_header')].indexOf(hdr) : -1;
        return {
          ok: !!(bm && hdr?.classList.contains('aurora-row-actions') && idx >= 2),
          idx,
          scrollY: Math.round(window.scrollY),
          hitTag: hit?.tagName || '',
        };
      }, b2StarPt);
    }

    // Now scroll to bottom -> real FreshRSS auto_load_more loads page 2 (20 -> 26) & formats all 26 timestamps
    await p1Page.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
    await p1Page.waitForFunction(() => document.querySelectorAll('#stream .flux').length >= 26, null, { timeout: 6000 });
    await p1Page.waitForTimeout(120);
    const almBottom = await p1Page.evaluate(() => {
      const times = [...document.querySelectorAll('#stream ul.flux_header span.item-element.date > time[datetime]')];
      return {
        count: document.querySelectorAll('#stream .flux').length,
        formattedTimes: times.filter((t) => !!t.dataset.auroraTs).length,
        totalTimes: times.length,
      };
    });
    const almReqsAtBottom = almRequests.length;
    await p1Ctx.close();
    check('Phase 1 (A2): Real 1440x430 auto_load_more fires 0 requests at top, 1 at bottom (20->26) & formats all timestamps',
      almTop.count === 20 && almTop.hasLoadMore && Math.abs(almTop.offsetH - almTop.innerH) <= 1
      && almReqsAtTop === 0 && almReqsAtBottom >= 1
      && almBottom.count === 26 && almBottom.formattedTimes === almBottom.totalTimes && almBottom.totalTimes === 26,
      JSON.stringify({ almTop, almReqsAtTop, almReqsAtBottom, almBottom }));
    check('Phase 1 (B2): Stationary pointer over bookmark activates new row actions after wheel scroll settles',
      b2PostWheel.ok, JSON.stringify(b2PostWheel));

    // B1: Row-end native "Read in FreshRSS" <button> (`title_opens_website`) must remain clickable on hover (0 bookmark POSTs),
    //     no-date rows keep inline bookmark (desktop + mobile zero title overlap), and actionless rows keep date visible on hover
    const b1Ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const b1Page = await b1Ctx.newPage();
    let b1BookmarkReqs = 0;
    await b1Page.route('**/*a=bookmark*', async (route) => {
      b1BookmarkReqs++;
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await login(b1Page);
    await b1Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    const b1BtnPt = await b1Page.evaluate(() => {
      const targetFlux = document.querySelectorAll('#stream .flux')[2];
      const hdr = targetFlux.querySelector('ul.flux_header');
      const li = document.createElement('li');
      li.className = 'item link';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item-element as-link';
      btn.id = 'b1-reader-btn';
      btn.textContent = 'Read';
      li.appendChild(btn);
      hdr.appendChild(li);
      const r = btn.getBoundingClientRect();
      return { fluxId: targetFlux.id, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await b1Page.mouse.move(b1BtnPt.x, b1BtnPt.y);
    await b1Page.waitForTimeout(120);
    const b1BeforeClick = await b1Page.evaluate(({ x, y }) => {
      const btn = document.getElementById('b1-reader-btn');
      const hdr = btn.closest('ul.flux_header');
      const bmLi = hdr.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const hit = document.elementFromPoint(x, y);
      return {
        hitIsReaderBtn: !!(hit && (hit === btn || btn.contains(hit))),
        bmPos: bmLi ? getComputedStyle(bmLi).position : '',
        bmDisplay: bmLi ? getComputedStyle(bmLi).display : '',
      };
    }, b1BtnPt);
    await b1Page.mouse.click(b1BtnPt.x, b1BtnPt.y);
    await b1Page.waitForTimeout(120);
    const b1OpenedArticle = await b1Page.evaluate((id) => {
      const f = document.getElementById(id);
      return !!(f && f.classList.contains('current') && f.classList.contains('active'));
    }, b1BtnPt.fluxId);

    // Check no-date row keeps bookmark visible & actionless row keeps date visible on hover
    const b1PrefVariants = await b1Page.evaluate(() => {
      const rows = [...document.querySelectorAll('#stream .flux > ul.flux_header')];
      const noDateRow = rows[4];
      const noDateSpan = noDateRow.querySelector('span.item-element.date');
      const noDateParent = noDateSpan?.parentElement;
      noDateSpan?.remove();
      const noDateBm = noDateRow.querySelector('li.item.manage:has(> a.item-element.bookmark)');
      const noDateBmDisplay = noDateBm ? getComputedStyle(noDateBm).display : '';
      if (noDateParent && noDateSpan) noDateParent.appendChild(noDateSpan);

      const noActRow = rows[5];
      const removed = [];
      for (const li of [...noActRow.querySelectorAll(':scope > li.item.manage:has(> a.item-element.bookmark), :scope > li.item.labels, :scope > li.item.share')]) {
        removed.push([li, li.nextSibling]);
        li.remove();
      }
      noActRow.classList.add('aurora-row-actions');
      const dateVis = getComputedStyle(noActRow.querySelector('span.item-element.date')).visibility;
      noActRow.classList.remove('aurora-row-actions');
      for (const [li, next] of removed) noActRow.insertBefore(li, next);
      return { noDateBmDisplay, actionlessDateVisOnHover: dateVis };
    });

    // Check mobile 375px no-date row has zero overlap between title and bookmark
    await b1Page.setViewportSize({ width: 375, height: 812 });
    await b1Page.waitForTimeout(80);
    const b1MobileNoDate = await b1Page.evaluate(() => {
      const row = document.querySelectorAll('#stream .flux > ul.flux_header')[4];
      const date = row.querySelector('span.item-element.date');
      const dateParent = date?.parentElement;
      date?.remove();
      try {
        const titleR = row.querySelector('a.item-element.title').getBoundingClientRect();
        const bmLi = row.querySelector('li.item.manage:has(> a.item-element.bookmark)');
        const bmR = bmLi.getBoundingClientRect();
        const ix = Math.max(0, Math.min(titleR.right, bmR.right) - Math.max(titleR.left, bmR.left));
        const iy = Math.max(0, Math.min(titleR.bottom, bmR.bottom) - Math.max(titleR.top, bmR.top));
        const fallback = header => !header.querySelector('li.website').offsetWidth
          && getComputedStyle(header.querySelector('li.titleAuthorSummaryDate')).display === 'grid';
        const reader = document.getElementById('b1-reader-btn').closest('ul.flux_header');
        return { bmPos: getComputedStyle(bmLi).position, overlapArea: Math.round(ix * iy),
          noExtraSource: fallback(row) && fallback(reader) };
      } finally {
        if (dateParent && date) dateParent.appendChild(date);
      }
    });
    await b1Ctx.close();
    check('Phase 1 (B1): Row-end reader button stays clickable on hover (0 bookmark POSTs) & no-date/actionless rows degrade cleanly',
      b1BeforeClick.hitIsReaderBtn && b1BeforeClick.bmPos === 'static' && b1BeforeClick.bmDisplay !== 'none'
      && b1OpenedArticle && b1BookmarkReqs === 0
      && b1PrefVariants.noDateBmDisplay !== 'none' && b1PrefVariants.actionlessDateVisOnHover === 'visible'
      && b1MobileNoDate.noExtraSource && b1MobileNoDate.bmPos === 'static' && b1MobileNoDate.overlapArea === 0,
      JSON.stringify({ b1BeforeClick, b1OpenedArticle, b1BookmarkReqs, b1PrefVariants, b1MobileNoDate }));

    // A1: Wide-screen coarse pointer (1024x768 tablet with mouse hover) must hide unread dot whenever gear appears
    const a1Ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });
    const a1Page = await a1Ctx.newPage();
    await login(a1Page);
    await a1Page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    const a1Feed = a1Page.locator('#aside_feed li.item.feed[id^="f_"]:not([data-unread="0"])').first();
    await a1Feed.scrollIntoViewIfNeeded();
    const a1FeedId = await a1Feed.getAttribute('id');
    await a1Feed.hover();
    await a1Page.waitForTimeout(80);
    const a1Excl = await checkPseudoOverlayMutualExclusion(a1Page, {
      rowSelector: `#aside_feed li#${a1FeedId}`,
      pseudoHostSelector: ':scope > a.item-title',
      overlaySelector: ':scope > .dropdown.no-mobile',
    });
    await a1Ctx.close();
    check('Phase 1 (A1): Wide coarse-pointer sidebar hover hides unread dot cleanly when gear appears (zero overlap)',
      a1Excl.ok && a1Excl.oOpacity === 1 && a1Excl.pOpacity === 0,
      JSON.stringify(a1Excl));

    finish();
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
