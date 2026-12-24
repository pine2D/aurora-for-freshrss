#!/usr/bin/env node
/**
 * Aurora v3 — Batch 4 Real-FreshRSS 1.31.0 Verification & Screenshot Suite.
 * Covers all remaining low-frequency routes: extension, 4 stats/* views,
 * importExport, bookmarklet, logs, about, user/manage, auth/index, auth/login,
 * auth/reauth, update/checkInstall, and 404 error page on Desktop + Mobile.
 */
import { join } from 'node:path';
import {
  BASE,
  chromium,
  createReporter,
  getOutDir,
  login,
  handleReauthIfNeeded,
} from './v3-test-helpers.mjs';
import {
  checkRowVerticalAlignment,
  checkSingleFocusRing,
} from './v3-ui-invariants.mjs';

const OUT = getOutDir('tests/.shots/b4');
const { check, finish } = createReporter('BATCH 4');

async function main() {
  const browser = await chromium.launch();
  try {
    // =========================================================================
    // 1. Anonymous Login Page (Desktop 1440x900 Light/Dark + Mobile 375x812)
    // =========================================================================
    const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const anonPage = await anonCtx.newPage();
    await anonPage.goto(`${BASE}/i/?c=auth&a=login`, { waitUntil: 'networkidle' });
    await anonPage.emulateMedia({ colorScheme: 'light' });
    await anonPage.waitForTimeout(150);

    const loginGeo = await anonPage.evaluate(() => {
      const m = document.querySelector('main.prompt');
      const r = m ? m.getBoundingClientRect() : null;
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        centered: r ? Math.abs((r.left + r.right) / 2 - window.innerWidth / 2) <= 4 : false,
        w: r ? Math.round(r.width) : 0,
      };
    });
    check('auth/login (host default theme smoke) centered prompt card & zero overflow',
      loginGeo.overflowX <= 0 && loginGeo.centered && loginGeo.w >= 360,
      JSON.stringify(loginGeo));

    const loginRing = await checkSingleFocusRing(anonPage, 'main.prompt .stick input#passwordPlain');
    check('auth/login (host default theme smoke) password focus ring clean', loginRing.ok, JSON.stringify(loginRing));
    const loginAlign = await checkRowVerticalAlignment(anonPage, {
      rowSelector: 'main.prompt .stick',
      childSelectors: ['input#passwordPlain', 'button.toggle-password'],
      maxDeltaPx: 1.2,
    });
    check('auth/login (host default theme smoke) password & key button aligned (<=1.2px)', loginAlign.ok, JSON.stringify(loginAlign));

    await anonPage.evaluate(() => document.activeElement?.blur());
    await anonPage.screenshot({ path: join(OUT, 'auth-login-1440-light.png') });
    await anonPage.emulateMedia({ colorScheme: 'dark' });
    await anonPage.waitForTimeout(100);
    await anonPage.screenshot({ path: join(OUT, 'auth-login-1440-dark.png') });
    await anonPage.emulateMedia({ colorScheme: 'light' });

    await anonPage.setViewportSize({ width: 375, height: 812 });
    await anonPage.waitForTimeout(120);
    const mLoginOv = await anonPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Mobile 375px auth/login zero horizontal overflow', mLoginOv <= 0, `overflowX=${mLoginOv}`);
    await anonPage.screenshot({ path: join(OUT, 'mobile-375-login-light.png') });
    await anonCtx.close();

    // =========================================================================
    // 2. Authenticated Desktop (1440x900) — All remaining Batch 4 routes
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await login(page);
    await page.emulateMedia({ colorScheme: 'light' });

    // 2A. extension/index + toggle switch alignment + configure #slider
    await page.goto(`${BASE}/i/?c=extension&a=index`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const extCheck = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      switches: document.querySelectorAll('ul.manage-list button.switch').length,
      activeSwitchBg: getComputedStyle(document.querySelector('ul.manage-list button.switch.active') || document.body).backgroundColor,
    }));
    check('extension/index desktop switch & table zero overflow',
      extCheck.overflowX <= 0 && extCheck.switches >= 1 && extCheck.activeSwitchBg === 'rgb(34, 104, 79)',
      JSON.stringify(extCheck));

    const extAlign = await checkRowVerticalAlignment(page, {
      rowSelector: 'ul.manage-list > li',
      childSelectors: ['button.switch', 'a.configure', '.ext_name'],
      maxDeltaPx: 1.5,
    });
    check('extension/index row switch/gear/name aligned (<=1.5px)', extAlign.ok, JSON.stringify(extAlign));
    await page.screenshot({ path: join(OUT, 'extension-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(OUT, 'extension-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // 2B. All 4 stats/* views (preserving Chart.js canvases untouched!)
    const statsRoutes = [
      ['index', `${BASE}/i/?c=stats&a=index`, true],
      ['idle', `${BASE}/i/?c=stats&a=idle`, false],
      ['repartition', `${BASE}/i/?c=stats&a=repartition`, true],
      ['unreadDates', `${BASE}/i/?c=stats&a=unreadDates`, false],
    ];
    for (const [slug, url, expectCanvas] of statsRoutes) {
      await page.goto(url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      const st = await page.evaluate((wantCanvas) => {
        const canvases = [...document.querySelectorAll('canvas')].map((c) => {
          const r = c.getBoundingClientRect();
          return { id: c.id, w: Math.round(r.width), h: Math.round(r.height) };
        });
        const navMob = document.querySelector('nav.nav_menu .nav_mobile');
        return {
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          canvasOk: !wantCanvas || canvases.some((c) => c.w > 100 && c.h > 80),
          canvasesCount: canvases.length,
          navMobHidden: !navMob || getComputedStyle(navMob).display === 'none',
        };
      }, expectCanvas);
      check(`stats/${slug} desktop zero overflow & charts intact`,
        st.overflowX <= 0 && st.canvasOk && st.navMobHidden,
        JSON.stringify(st));
      await page.screenshot({ path: join(OUT, `stats-${slug}-1440-light.png`) });
      if (slug !== 'idle') {
        const selector = slug === 'unreadDates' ? 'main.post > table tbody td:last-child' : 'main.post .box-content > table tbody td.numeric';
        const numbers = await page.locator(selector).evaluateAll(cells => ({
          count: cells.length,
          aligned: cells.every(cell => {
            const heading = cell.closest('table').rows[0].cells[cell.cellIndex];
            return [cell, heading].every(el => getComputedStyle(el).textAlign === 'right')
              && Math.abs(cell.getBoundingClientRect().right - heading.getBoundingClientRect().right) < 1;
          }),
        }));
        check(`stats/${slug} aligns figures under their headings`,
          numbers.count >= ({ index: 8, repartition: 4, unreadDates: 1 })[slug] && numbers.aligned, JSON.stringify(numbers));
      }
      if (slug === 'index') {
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(120);
        await page.screenshot({ path: join(OUT, 'stats-index-1440-dark.png') });
        await page.emulateMedia({ colorScheme: 'light' });
      }
    }

    // 2C. importExport, bookmarklet, logs, about, auth/reauth (capture BEFORE completing reauth!),
    // then complete reauth and capture REAL user/manage, auth/index, checkInstall, and error-404!
    await page.goto(`${BASE}/i/?c=auth&a=reauth`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const reauthGeo = await page.evaluate(() => {
      const m = document.querySelector('main.prompt');
      const r = m ? m.getBoundingClientRect() : null;
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        centered: r ? Math.abs((r.left + r.right) / 2 - window.innerWidth / 2) <= 4 : false,
      };
    });
    check('auth/reauth desktop centered Aurora prompt card & zero overflow', reauthGeo.overflowX <= 0 && reauthGeo.centered, JSON.stringify(reauthGeo));
    const reauthRing = await checkSingleFocusRing(page, 'main.prompt .stick input#passwordPlain');
    check('auth/reauth .stick password draws single outer focus ring', reauthRing.ok, JSON.stringify(reauthRing));
    await page.evaluate(() => document.activeElement?.blur());
    await page.screenshot({ path: join(OUT, 'auth-reauth-1440-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    // Verify dark-mode --accent-solid-hover token clears WCAG AA (>= 4.5:1 with #FFF)
    const darkHoverToken = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent-solid-hover').trim().toUpperCase()
    );
    check('Dark mode --accent-solid-hover uses WCAG AA #2C8162 (4.75:1 vs #FFF)',
      darkHoverToken === '#2C8162',
      `token=${darkHoverToken}`);
    await page.screenshot({ path: join(OUT, 'auth-reauth-1440-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // Complete admin reauth via user/manage so user/manage, auth/index, checkInstall render real content!
    await page.goto(`${BASE}/i/?c=user&a=manage`, { waitUntil: 'networkidle' });
    await handleReauthIfNeeded(page);

    const remainingRoutes = [
      ['importExport', `${BASE}/i/?c=importExport&a=index`, 'form'],
      ['bookmarklet', `${BASE}/i/?c=subscription&a=bookmarklet`, 'kbd, a.btn'],
      ['logs', `${BASE}/i/?c=index&a=logs`, '#loglist, .log'],
      ['about', `${BASE}/i/?c=index&a=about`, 'main.post h1'],
      ['user-manage', `${BASE}/i/?c=user&a=manage`, 'table, form'],
      ['auth-index', `${BASE}/i/?c=auth&a=index`, 'form select, form input'],
      ['checkInstall', `${BASE}/i/?c=update&a=checkInstall`, '.alert, table, ul'],
      ['error-404', `${BASE}/i/?c=nonexistentRouteForAudit`, 'main.post, .alert'],
    ];

    for (const [slug, url, markerSel] of remainingRoutes) {
      await page.goto(url, { waitUntil: 'networkidle' });
      await handleReauthIfNeeded(page);
      await page.waitForTimeout(120);
      const ov = await page.evaluate((sel) => ({
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        hasMain: !!document.querySelector('main.post, div.post, main.prompt'),
        hasMarker: !!document.querySelector(sel),
        isReauth: location.href.includes('reauth'),
      }), markerSel);
      check(`${slug} desktop real view rendered (marker matched) & zero overflow`,
        ov.overflowX <= 0 && ov.hasMain && ov.hasMarker && !ov.isReauth,
        JSON.stringify(ov));
      if (slug === 'importExport') {
        const fileBtnNormal = await page.evaluate(() => {
          const inp = document.querySelector('input[type="file"]');
          if (!inp) return { found: false, raw: '', durations: [] };
          const raw = getComputedStyle(inp, '::file-selector-button').transitionDuration || '';
          const durations = raw ? raw.split(',').map((s) => parseFloat(s.trim())) : [];
          return { found: true, raw, durations };
        });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const fileBtnReduce = await page.evaluate(() => {
          const inp = document.querySelector('input[type="file"]');
          if (!inp) return { found: false, raw: '', durations: [] };
          const raw = getComputedStyle(inp, '::file-selector-button').transitionDuration || '';
          const durations = raw ? raw.split(',').map((s) => parseFloat(s.trim())) : [];
          return { found: true, raw, durations };
        });
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        check('prefers-reduced-motion zeroes ::file-selector-button transition duration',
          fileBtnReduce.found &&
          fileBtnNormal.durations.length > 0 && fileBtnNormal.durations.some((d) => Number.isFinite(d) && d > 0.05) &&
          fileBtnReduce.durations.length > 0 && fileBtnReduce.durations.every((d) => Number.isFinite(d) && d <= 0.001),
          JSON.stringify({ fileBtnNormal, fileBtnReduce }));
      }
      await page.screenshot({ path: join(OUT, `${slug}-1440-light.png`) });
    }

    // =========================================================================
    // 3. Mobile 375x812 (Cold Context) — Low-Frequency Pages
    // =========================================================================
    const mCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const mPage = await mCtx.newPage();
    await login(mPage);
    await mPage.emulateMedia({ colorScheme: 'light' });

    const mobileRoutes = [
      ['extension', `${BASE}/i/?c=extension&a=index`],
      ['stats-index', `${BASE}/i/?c=stats&a=index`],
      ['stats-repartition', `${BASE}/i/?c=stats&a=repartition`],
      ['bookmarklet', `${BASE}/i/?c=subscription&a=bookmarklet`],
      ['logs', `${BASE}/i/?c=index&a=logs`],
      ['checkInstall', `${BASE}/i/?c=update&a=checkInstall`],
      ['user-manage', `${BASE}/i/?c=user&a=manage`],
    ];

    for (const [slug, url] of mobileRoutes) {
      await mPage.goto(url, { waitUntil: 'networkidle' });
      await handleReauthIfNeeded(mPage);
      await mPage.waitForTimeout(180);
      const ov = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`Mobile 375px ${slug} zero horizontal overflow`, ov <= 0, `overflowX=${ov}`);
      if (slug === 'stats-repartition') {
        const statsTitleWrap = await mPage.evaluate(() => {
          const h2 = document.querySelector('main.post > .box > .box-title h2, main.post .stat > .box > .box-title h2');
          if (!h2) return { ok: false, reason: 'missing .box-title h2' };
          const orig = h2.textContent;
          try {
            h2.textContent = 'Répartition par jour de la semaine (moyenne : 3.4 articles)';
            const cs = getComputedStyle(h2);
            const rect = h2.getBoundingClientRect();
            return {
              ok: cs.whiteSpace !== 'nowrap' && h2.scrollWidth <= h2.clientWidth + 1 && rect.height >= 32,
              whiteSpace: cs.whiteSpace,
              clientW: h2.clientWidth,
              scrollW: h2.scrollWidth,
              height: Math.round(rect.height),
            };
          } finally {
            h2.textContent = orig;
          }
        });
        check('Mobile 375px stats-repartition long localized .box-title h2 wraps without truncation',
          statsTitleWrap.ok,
          JSON.stringify(statsTitleWrap));
      }
      if (['extension', 'stats-index', 'bookmarklet', 'checkInstall'].includes(slug)) {
        await mPage.screenshot({ path: join(OUT, `mobile-375-${slug}-light.png`) });
      }
    }

    finish();
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
