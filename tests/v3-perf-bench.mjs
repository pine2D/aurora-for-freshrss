#!/usr/bin/env node
/**
 * Aurora v3 — Dual-Layer Performance Benchmark & Deterministic CI Gate.
 *
 * Covers five performance & scale scenarios against the isolated
 * FreshRSS 1.31.0 sandbox (default http://127.0.0.1:18082; refuses :8082):
 *  1. Armed auto_load_more (1440x430, ?state=3, 20 rows + #load_more) triggers 0
 *     premature XHRs at scrollY=0; real 300-row DOM preserves flat row computed styles
 *     (no contain/content-visibility/will-change/transform/filter/container-type on
 *     .flux or ul.flux_header); rapid hover sweep triggers 0 LayoutCount delta with
 *     real style recalculations (>0) and full-window peak hover-activation tracking.
 *     Compare hover recovery scheduling at 1440px and 840px before the sweep.
 *  2. 180-table V2EX layout-table article open: 0 V2EX tables wrapped, 2/2 data tables
 *     wrapped, native full-width preserved (no 108px fit-content collapse)
 *  3. 15-image dark-mode reader scroll: all 15 images decode cleanly (no swallowed
 *     errors), filter === 'none', compositor opacity ~0.9, scrollTop advances and brings
 *     decoded images into viewport across 20 scroll frames with 0 LayoutCount delta
 *  4. Simulated streaming extension DOM writes inside article.flux_content:
 *     instrumented MutationObserver catches ANY observer on the page (including ancestor
 *     observers like stream.parentElement / #global / body / document) receiving deep
 *     article-body mutations (expect 0), while direct #stream child append wakes a
 *     verified shallow observer and formats the new row's timestamp
 *  5. Repeated visible-tab and Reader updates avoid identical writes and
 *     pre clones while still enhancing late inserts in old articles
 *
 * Modes:
 *   node tests/v3-perf-bench.mjs         # Full local telemetry + deterministic assertions
 *   node tests/v3-perf-bench.mjs --ci    # CI mode (deterministic assertions + telemetry log)
 */
import { BASE, assertSameOrigin, chromium, createReporter, login } from './v3-test-helpers.mjs';

const IS_CI = process.argv.includes('--ci') || process.env.CI === 'true';
const { check, finish } = createReporter(IS_CI ? 'PERF BENCH (CI)' : 'PERF BENCH (LOCAL)');

async function getCdpMetrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const map = Object.create(null);
  for (const m of metrics) map[m.name] = m.value;
  return map;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function durations(before, after) {
  return ['RecalcStyle', 'Layout', 'Script', 'Task'].map((name) => {
    const key = name + 'Duration';
    return `${name}=${((after[key] - before[key]) * 1000).toFixed(2)}ms`;
  }).join(' ');
}

async function main() {
  const expectedOrigin = new URL(BASE).origin;
  const browser = await chromium.launch({ headless: true });
  try {
    // Start at 1440x430 with ?state=3 (all 26 seeded articles -> page 1 = 20 rows + real #load_more)
    const context = await browser.newContext({ viewport: { width: 1440, height: 430 } });
    const page = await context.newPage();

    // Prevent the main test frame from ever navigating off the isolated sandbox origin
    await page.route('**/*', (route) => {
      const req = route.request();
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) {
        try {
          if (new URL(req.url()).origin !== expectedOrigin) {
            return route.abort('blockedbyclient');
          }
        } catch (_) {
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    });

    // Instrument EVERY MutationObserver on the page BEFORE page scripts boot so Scenario 4
    // detects ANY observer (whether registered on #stream, stream.parentElement, #global,
    // body, or document) waking on streaming writes inside article.flux_content.
    await page.addInitScript(() => {
      const OrigMO = window.MutationObserver;
      if (typeof OrigMO !== 'function') return;
      let nextObsId = 1;
      const registrations = [];
      window.__auroraPerfStreamingProbeActive = false;
      window.__auroraPerfDirectProbeActive = false;
      window.__auroraArticleBodyMoWakeups = 0;
      window.__auroraArticleBodyWakeupIds = [];
      window.__auroraDirectStreamWokenIds = [];

      function isInsideArticleBody(node) {
        const el = node && node.nodeType === 1 ? node : node?.parentElement;
        return !!(el && el.closest && el.closest('article.flux_content'));
      }

      window.__auroraGetStreamCoveringSubtreeObservers = function () {
        const stream = document.getElementById('stream');
        if (!stream) return [];
        const hits = [];
        for (const reg of registrations) {
          if (!reg.subtree || !reg.target) continue;
          const coversStream =
            reg.target === stream ||
            reg.target === document ||
            (typeof reg.target.contains === 'function' && reg.target.contains(stream));
          if (coversStream) {
            hits.push({
              obsId: reg.obsId,
              tag: reg.target.tagName || '#document',
              id: reg.target.id || '',
            });
          }
        }
        return hits;
      };

      window.MutationObserver = function InstrumentedMO(callback) {
        const obsId = nextObsId++;
        const wrappedCb = function (records, observer) {
          if (window.__auroraPerfStreamingProbeActive && Array.isArray(records)) {
            if (records.some((r) => isInsideArticleBody(r.target))) {
              window.__auroraArticleBodyMoWakeups += 1;
              if (!window.__auroraArticleBodyWakeupIds.includes(obsId)) {
                window.__auroraArticleBodyWakeupIds.push(obsId);
              }
            }
          }
          if (window.__auroraPerfDirectProbeActive && Array.isArray(records)) {
            if (records.some((r) => r.type === 'childList' && r.target && r.target.id === 'stream')) {
              if (!window.__auroraDirectStreamWokenIds.includes(obsId)) {
                window.__auroraDirectStreamWokenIds.push(obsId);
              }
            }
          }
          return callback.call(this, records, observer);
        };
        const mo = new OrigMO(wrappedCb);
        const origObserve = mo.observe.bind(mo);
        mo.observe = function (target, opts) {
          // Skip our own test harness observers tagged with __auroraTestProbe
          if (!mo.__auroraTestProbe) {
            registrations.push({ obsId, target, subtree: !!(opts && opts.subtree) });
          }
          return origObserve(target, opts);
        };
        return mo;
      };
      window.MutationObserver.prototype = OrigMO.prototype;
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    await login(page);

    // Track any FreshRSS continuation / auto_load_more XHRs
    const continuationUrls = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('ajax=1') && (url.includes('next=') || url.includes('a=normal'))) {
        continuationUrls.push(url);
      }
    });

    // === Scenario 1A: Armed auto_load_more at 1440x430 (?state=3 -> 20 rows + #load_more) ===
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    assertSameOrigin(page.url(), BASE, 'perf bench stream load');
    await page.waitForSelector('main#stream.hide_posts .flux ul.flux_header', { timeout: 10000 });
    await page.waitForTimeout(250);

    const armedAlm = await page.evaluate(() => {
      const footer = document.querySelector('#load_more, .stream-footer');
      return {
        htmlOffsetH: document.documentElement.offsetHeight,
        innerH: window.innerHeight,
        initialRows: document.querySelectorAll('main#stream > .flux').length,
        hasLoadMore: !!document.querySelector('#load_more'),
        footerTop: footer ? Math.round(footer.getBoundingClientRect().top) : 0,
      };
    });
    const prematureXhrsAt430 = continuationUrls.length;

    // Wait past FreshRSS's one-shot 1000ms DOMContentLoaded favicon unread-badge timer
    // (`main.js` transiently appends an <svg><text id="unreadCount"> to <body> at t~1050ms
    // and forces a document layout) so it never lands inside Perf 1 or Perf 3 CDP windows.
    await page.waitForFunction(() => performance.now() >= 1350, undefined, { timeout: 3000 });

    // A non-bubbling scroll on a nested element reaches the window capture
    // handler without running the document's own scrolling behavior.
    const header = page.locator('#stream .flux_header').first();
    const hoverTimers = () => header.evaluate(row => {
      const schedule = window.setTimeout;
      let calls = 0;
      try {
        window.setTimeout = function (...args) {
          calls++;
          return schedule.apply(this, args);
        };
        row.dispatchEvent(new Event('scroll'));
        return calls;
      } finally {
        window.setTimeout = schedule;
      }
    });
    const desktopTimers = await hoverTimers();
    await header.hover();
    const hovered = page.locator('#stream .flux_header.aurora-row-actions');
    await hovered.first().waitFor({ state: 'attached', timeout: 3000 });
    await page.setViewportSize({ width: 840, height: 430 });
    const mobileTimers = await hoverTimers();
    const remaining = await hovered.count();
    check('Mobile scroll clears desktop row actions without scheduling hover recovery',
      desktopTimers > 0 && mobileTimers === 0 && remaining === 0, JSON.stringify({ desktopTimers, mobileTimers, remaining }));

    // === Scenario 1B: 300-row stream live computed-style check & rapid hover sweep at 1440x900 ===
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    // The pointer can settle on a real header during the resize. Exercise
    // that case every time. Only the real row should respond to pointer exit.
    await header.hover();
    await hovered.first().waitFor({ state: 'attached', timeout: 3000 });

    // Expand stream to 300 realistic folded rows (non-active clones)
    const expandedCount = await page.evaluate(() => {
      const stream = document.querySelector('main#stream');
      const footer = stream.querySelector('.stream-footer');
      const templates = [...stream.querySelectorAll(':scope > .flux:not(.current)')];
      if (!templates.length) return stream.querySelectorAll(':scope > .flux').length;
      const frag = document.createDocumentFragment();
      let idx = 0;
      const existing = stream.querySelectorAll(':scope > .flux').length;
      for (let i = existing; i < 300; i++) {
        const clone = templates[idx++ % templates.length].cloneNode(true);
        clone.id = `flux_perf_${i}`;
        clone.classList.remove('current', 'active', 'aurora-dropdown-open');
        clone.querySelector(':scope > ul.flux_header').classList.remove('aurora-row-actions', 'aurora-dropdown-open');
        frag.appendChild(clone);
      }
      if (footer) stream.insertBefore(frag, footer);
      else stream.appendChild(frag);
      return stream.querySelectorAll(':scope > .flux').length;
    });

    // Let initial clone layout & paint settle completely before measuring sweep
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(100);

    // Live DOM computed-style invariant on real .flux & ul.flux_header rows (independent of static CSS selectors)
    const rowLayerAudit = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('main#stream > .flux:not(.current)')];
      const sampled = [...rows.slice(0, 10), ...rows.slice(-10)];
      const violations = [];
      for (const row of sampled) {
        for (const el of [row, row.querySelector(':scope > ul.flux_header')].filter(Boolean)) {
          const st = getComputedStyle(el);
          const tag = el === row ? row.id : `${row.id}>ul.flux_header`;
          if (st.contain !== 'none') violations.push(`${tag}:contain=${st.contain}`);
          if (st.contentVisibility && st.contentVisibility !== 'visible') violations.push(`${tag}:cv=${st.contentVisibility}`);
          if (st.willChange !== 'auto') violations.push(`${tag}:willChange=${st.willChange}`);
          if (st.transform !== 'none') violations.push(`${tag}:transform=${st.transform}`);
          if (st.filter !== 'none') violations.push(`${tag}:filter=${st.filter}`);
          if (st.backdropFilter && st.backdropFilter !== 'none') violations.push(`${tag}:backdrop=${st.backdropFilter}`);
          if (st.containerType && st.containerType !== 'normal') violations.push(`${tag}:containerType=${st.containerType}`);
        }
      }
      return { sampledRows: sampled.length, violations };
    });

    // Collect clickable row center coordinates in the visible viewport
    const rowCenters = await page.evaluate(() => {
      const hdrs = [...document.querySelectorAll('main#stream > .flux > ul.flux_header')];
      const pts = [];
      for (const h of hdrs) {
        const rect = h.getBoundingClientRect();
        if (rect.top >= 90 && rect.bottom <= window.innerHeight - 20 && rect.width > 100) {
          pts.push({
            fluxId: h.parentElement?.id || '',
            x: Math.round(rect.left + rect.width * 0.4),
            y: Math.round(rect.top + rect.height / 2),
          });
        }
        if (pts.length >= 16) break;
      }
      return pts;
    });

    const sweepSeq = [...rowCenters, ...rowCenters.slice(0, -1).reverse()];
    const sampledIds = rowCenters.map((p) => p.fluxId).filter(Boolean);

    async function runRapidSweepOnce() {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await page.waitForTimeout(80);

      // The class lives on the header, not the enclosing .flux. Use the same
      // observer for both the fast negative and the dwell/wheel positive controls.
      await page.evaluate((ids) => {
        window.__auroraPerfFrames = [];
        window.__auroraPerfStop = false;
        window.__auroraPerfPeakActivated = 0;
        const activated = new Set();
        const mo = new MutationObserver((records) => {
          for (const { target, oldValue } of records) {
            if (target.classList.contains('aurora-row-actions') || oldValue?.split(/\s+/).includes('aurora-row-actions')) {
              activated.add(target.parentElement.id);
            }
          }
          window.__auroraPerfPeakActivated = activated.size;
        });
        mo.__auroraTestProbe = true;
        window.__auroraPerfActivated = activated;
        for (const id of ids) {
          const el = document.getElementById(id)?.querySelector(':scope > ul.flux_header');
          if (!el) throw new Error('Missing sampled header: ' + id);
          mo.observe(el, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
        }
        window.__auroraPerfCleanupProbes = () => mo.disconnect();
        let prev = performance.now();
        function tick(now) {
          window.__auroraPerfFrames.push(now - prev);
          prev = now;
          if (!window.__auroraPerfStop) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }, sampledIds);

      const mBefore = await getCdpMetrics(cdp);
      let maxMoveGapMs = 0;
      let lastMoveTs = performance.now();
      for (const pt of sweepSeq) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
        const now = performance.now();
        maxMoveGapMs = Math.max(maxMoveGapMs, now - lastMoveTs);
        lastMoveTs = now;
      }
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));

      const mAfter = await getCdpMetrics(cdp);
      const stats = await page.evaluate(() => {
        window.__auroraPerfStop = true;
        return {
          frames: window.__auroraPerfFrames.slice(1),
          peakActivated: window.__auroraPerfPeakActivated,
          endActivated: document.querySelectorAll('.aurora-row-actions').length,
        };
      });

      return {
        layoutDelta: Math.round((mAfter.LayoutCount || 0) - (mBefore.LayoutCount || 0)),
        styleDelta: Math.round((mAfter.RecalcStyleCount || 0) - (mBefore.RecalcStyleCount || 0)),
        timing: durations(mBefore, mAfter),
        peakActivated: stats.peakActivated,
        endActivated: stats.endActivated,
        maxMoveGapMs,
        frames: stats.frames,
      };
    }

    // Retry once ONLY if a slow-CI pause caused legitimate 45ms hover-intent to activate mid-sweep
    let sweepRun = await runRapidSweepOnce();
    if (sweepRun.peakActivated > 0 && sweepRun.maxMoveGapMs >= 40) {
      await page.evaluate(() => window.__auroraPerfCleanupProbes());
      sweepRun = await runRapidSweepOnce();
    }

    if (rowCenters.length < 8 || sampledIds.length !== rowCenters.length) {
      throw new Error('Missing visible rows for hover controls');
    }
    const [dwell, next] = rowCenters;
    const waitForActivation = (id) => page.waitForFunction((id) =>
      window.__auroraPerfActivated.has(id) &&
      !!document.getElementById(id)?.querySelector(':scope > ul.flux_header.aurora-row-actions:hover'),
    id, { timeout: 3000 });
    const preDwell = await getCdpMetrics(cdp);
    await page.mouse.move(dwell.x, dwell.y);
    await waitForActivation(dwell.fluxId);
    const preWheel = await getCdpMetrics(cdp);
    await page.mouse.wheel(0, next.y - dwell.y);
    await waitForActivation(next.fluxId);
    const postWheel = await getCdpMetrics(cdp);
    console.log(`[perf] sweep ${sweepRun.timing} | dwell ${durations(preDwell, preWheel)} | wheel recovery ${durations(preWheel, postWheel)}`);
    await page.mouse.move(10, 10);
    await page.evaluate(() => {
      window.__auroraPerfCleanupProbes();
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(100);

    const sortedSweep = [...sweepRun.frames].sort((a, b) => a - b);
    const sweepP95 = percentile(sortedSweep, 95);
    const sweepMax = sortedSweep.length ? sortedSweep[sortedSweep.length - 1] : 0;

    check(
      'Perf 1: Armed auto_load_more (0 premature XHR), flat 300-row computed layers & rapid hover sweep (0 LayoutCount delta)',
      armedAlm.hasLoadMore &&
        armedAlm.initialRows === 20 &&
        armedAlm.htmlOffsetH <= armedAlm.innerH + 2 &&
        armedAlm.footerTop > armedAlm.innerH * 1.5 &&
        prematureXhrsAt430 === 0 &&
        expandedCount >= 300 &&
        rowLayerAudit.sampledRows >= 10 &&
        rowLayerAudit.violations.length === 0 &&
        sweepRun.endActivated === 0 &&
        sweepRun.styleDelta > 0 &&
        sweepRun.peakActivated === 0 &&
        sweepRun.layoutDelta === 0,
      `armed430=${armedAlm.initialRows}rows/lm=${armedAlm.hasLoadMore}/htmlH=${armedAlm.htmlOffsetH}/${armedAlm.innerH}/footerTop=${armedAlm.footerTop}/xhrs=${prematureXhrsAt430}, rows=${expandedCount}, layerViolations=${rowLayerAudit.violations.length}, pts=${rowCenters.length}, layoutDelta=${sweepRun.layoutDelta}, styleDelta=${sweepRun.styleDelta}, peakActivated=${sweepRun.peakActivated}, endActivated=${sweepRun.endActivated}, maxMoveGap=${sweepRun.maxMoveGapMs.toFixed(1)}ms, p95=${sweepP95.toFixed(1)}ms, max=${sweepMax.toFixed(1)}ms`
    );

    // === Scenario 2: 180-table V2EX layout-table stress open (pick an already-read entry to preserve unread counts) ===
    const v2exResult = await page.evaluate(() => {
      const flux =
        document.querySelector('main#stream > .flux:not(.not_read):not(.current)') ||
        document.querySelectorAll('main#stream > .flux')[1];
      if (!flux) return { ok: false, reason: 'missing target .flux' };
      const text = flux.querySelector('article.flux_content .text');
      if (!text) return { ok: false, reason: 'missing .text' };

      const parts = [];
      for (let i = 1; i <= 180; i++) {
        parts.push(
          `<div data-reply-id="${i}"><table class="bench-v2ex-tbl" cellpadding="0" cellspacing="0" border="0" width="100%"><tbody><tr><td width="48">av</td><td width="10"></td><td>Reply #${i} content line for width verification</td></tr></tbody></table></div>`
        );
      }
      parts.push(
        '<table id="bench-data-1"><thead><tr><th>Col A</th><th>Col B</th></tr></thead><tbody><tr><td>V1</td><td>V2</td></tr></tbody></table>',
        '<table id="bench-data-2" border="0"><tbody><tr><td>C1</td><td>C2</td><td>C3</td><td>C4</td><td>C5</td><td>C6</td><td>C7</td><td>C8</td></tr></tbody></table>'
      );
      // The first read row varies with earlier suites. Its native video spinner
      // can invalidate the whole page during Perf 3, even without scrolling.
      text.replaceChildren();
      text.insertAdjacentHTML('beforeend', parts.join(''));

      const t0 = performance.now();
      const hdr = flux.querySelector('ul.flux_header');
      hdr.click();
      const syncMs = performance.now() - t0;
      return { ok: true, fluxId: flux.id, syncMs };
    });

    await page.waitForTimeout(80);
    const v2exPost = v2exResult.ok
      ? await page.evaluate((fluxId) => {
          const flux = document.getElementById(fluxId);
          if (!flux) return { totalV2ex: 0, wrappedV2ex: -1, sampleWidth: 0, data1Wrapped: false, data2Wrapped: false };
          const v2exTables = [...flux.querySelectorAll('table.bench-v2ex-tbl')];
          const wrappedV2ex = v2exTables.filter((t) => t.parentElement?.classList.contains('table-wrapper')).length;
          const sampleWidth = v2exTables[0] ? Math.round(v2exTables[0].getBoundingClientRect().width) : 0;
          const data1Wrapped = !!flux.querySelector('#bench-data-1')?.parentElement?.classList.contains('table-wrapper');
          const data2Wrapped = !!flux.querySelector('#bench-data-2')?.parentElement?.classList.contains('table-wrapper');
          return {
            totalV2ex: v2exTables.length,
            wrappedV2ex,
            sampleWidth,
            data1Wrapped,
            data2Wrapped,
          };
        }, v2exResult.fluxId)
      : { totalV2ex: 0, wrappedV2ex: -1, sampleWidth: 0, data1Wrapped: false, data2Wrapped: false };

    check(
      'Perf 2: 180-table V2EX article open wraps 0 V2EX layout tables, preserves full width (>=300px) & wraps 2/2 data tables',
      v2exResult.ok &&
        v2exPost.totalV2ex === 180 &&
        v2exPost.wrappedV2ex === 0 &&
        v2exPost.sampleWidth >= 300 &&
        v2exPost.data1Wrapped &&
        v2exPost.data2Wrapped,
      `syncOpen=${v2exResult.syncMs?.toFixed(1) ?? 'n/a'}ms, wrappedV2ex=${v2exPost.wrappedV2ex}/180, sampleW=${v2exPost.sampleWidth}px, dataWrapped=${v2exPost.data1Wrapped && v2exPost.data2Wrapped}`
    );

    // === Scenario 3: 15-image dark-mode reader scroll (strict decode, real scrollTop & viewport entry, zero scroll layout) ===
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
    await page.emulateMedia({ colorScheme: 'dark' });

    let imgStyles = {
      cleanBody: false,
      count: 0,
      decodedCount: 0,
      allNaturalLoaded: false,
      maxScroll: 0,
      allFilterNone: false,
      allOpacitySoft: false,
      sampleFilter: '',
      sampleOpacity: '',
    };
    let scrollRes = { deltas: [], finalScrollTop: 0, visibleDecodedImgs: 0 };
    let scrollLayoutDelta = -1;
    let scrollP95 = 0;

    if (v2exResult.ok) {
      await page.evaluate((fluxId) => {
        const flux = document.getElementById(fluxId);
        const text = flux?.querySelector('article.flux_content .text');
        if (!text) return;
        const svg =
          'data:image/svg+xml,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240"><rect width="480" height="240" fill="#eee"/><text x="20" y="120" font-size="24" fill="#111">Aurora Perf Diagram</text></svg>'
          );
        let html = '<div id="bench-img-block">';
        for (let i = 0; i < 15; i++) {
          html += `<p><img class="bench-dark-img" src="${svg}" width="480" height="240" alt="img ${i}"></p>`;
        }
        html += '</div>';
        text.insertAdjacentHTML('beforeend', html);
      }, v2exResult.fluxId);

      // Strictly await image decoding without swallowing errors
      const decodeRes = await page.evaluate(async (fluxId) => {
        const imgs = [...document.querySelectorAll(`#${fluxId} img.bench-dark-img`)];
        const settled = await Promise.allSettled(
          imgs.map((im) => (typeof im.decode === 'function' ? im.decode() : Promise.resolve()))
        );
        const decodedCount = settled.filter((r) => r.status === 'fulfilled').length;
        const allNaturalLoaded = imgs.every((im) => im.complete && im.naturalWidth > 0 && im.naturalHeight > 0);
        const pane = document.querySelector(`#${fluxId} > article.flux_content`);
        if (pane) {
          // Warm-scroll once so FreshRSS's `loading="lazy"` footer icons finish loading
          // before the measured 20-frame dark-image scroll window begins.
          pane.scrollTop = pane.scrollHeight;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const allImgs = [...pane.querySelectorAll('img')];
          await Promise.allSettled(
            allImgs.map((im) =>
              im.complete
                ? Promise.resolve()
                : new Promise((res) => {
                    im.addEventListener('load', res, { once: true });
                    im.addEventListener('error', res, { once: true });
                    setTimeout(res, 300);
                  })
            )
          );
          pane.scrollTop = 0;
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return { decodedCount, allNaturalLoaded };
      }, v2exResult.fluxId);

      // Let scroll-idle timer (60ms) settle cleanly before measuring the scroll window
      await page.waitForTimeout(100);

      imgStyles = await page.evaluate(
        ({ fluxId, decodedCount, allNaturalLoaded }) => {
          const imgs = [...document.querySelectorAll(`#${fluxId} img.bench-dark-img`)];
          const pane = document.querySelector(`#${fluxId} > article.flux_content`);
          return {
            cleanBody: !pane.querySelector('.text :is(video, audio, iframe, img:not(.bench-dark-img))'),
            count: imgs.length,
            decodedCount,
            allNaturalLoaded,
            maxScroll: pane ? Math.max(0, pane.scrollHeight - pane.clientHeight) : 0,
            allFilterNone: imgs.every((im) => getComputedStyle(im).filter === 'none'),
            allOpacitySoft: imgs.every((im) => {
              const op = parseFloat(getComputedStyle(im).opacity);
              return op >= 0.85 && op <= 0.92;
            }),
            sampleFilter: imgs[0] ? getComputedStyle(imgs[0]).filter : '',
            sampleOpacity: imgs[0] ? getComputedStyle(imgs[0]).opacity : '',
          };
        },
        { fluxId: v2exResult.fluxId, ...decodeRes }
      );

      const mBeforeScroll = await getCdpMetrics(cdp);
      scrollRes = await page.evaluate(
        async ({ fluxId, maxScroll }) => {
          const pane = document.querySelector(`#${fluxId} > article.flux_content`);
          if (!pane || maxScroll <= 0) return { deltas: [], finalScrollTop: 0, visibleDecodedImgs: 0 };
          const deltas = [];
          let prev = performance.now();
          for (let step = 1; step <= 20; step++) {
            pane.scrollTop = Math.round((maxScroll * step) / 20);
            await new Promise((r) => requestAnimationFrame(r));
            const now = performance.now();
            deltas.push(now - prev);
            prev = now;
          }
          return { deltas, finalScrollTop: Math.round(pane.scrollTop), visibleDecodedImgs: 0 };
        },
        { fluxId: v2exResult.fluxId, maxScroll: imgStyles.maxScroll }
      );
      const mAfterScroll = await getCdpMetrics(cdp);
      console.log('[perf] dark scroll ' + durations(mBeforeScroll, mAfterScroll));
      // Read viewport bounding rects AFTER sampling CDP LayoutCount so test probe never causes a layout inside the window
      scrollRes.visibleDecodedImgs = await page.evaluate((fluxId) => {
        const pane = document.querySelector(`#${fluxId} > article.flux_content`);
        if (!pane) return 0;
        const paneRect = pane.getBoundingClientRect();
        const imgs = [...document.querySelectorAll(`#${fluxId} img.bench-dark-img`)];
        return imgs.filter((im) => {
          if (!im.complete || im.naturalWidth <= 0) return false;
          const r = im.getBoundingClientRect();
          return r.bottom > paneRect.top && r.top < paneRect.bottom && r.height > 0;
        }).length;
      }, v2exResult.fluxId);
      scrollLayoutDelta = Math.round((mAfterScroll.LayoutCount || 0) - (mBeforeScroll.LayoutCount || 0));
      const sortedScroll = [...scrollRes.deltas].sort((a, b) => a - b);
      scrollP95 = percentile(sortedScroll, 95);
    }

    check(
      'Perf 3: 15 decoded dark-mode images scroll into viewport across 20 frames (filter:none, opacity~0.9, 0 LayoutCount delta)',
      imgStyles.cleanBody &&
        imgStyles.count === 15 &&
        imgStyles.decodedCount === 15 &&
        imgStyles.allNaturalLoaded &&
        imgStyles.maxScroll > 0 &&
        scrollRes.deltas.length === 20 &&
        scrollRes.finalScrollTop >= Math.round(imgStyles.maxScroll * 0.9) &&
        scrollRes.visibleDecodedImgs >= 1 &&
        imgStyles.allFilterNone &&
        imgStyles.allOpacitySoft &&
        scrollLayoutDelta === 0,
      `cleanBody=${imgStyles.cleanBody}, imgs=${imgStyles.decodedCount}/${imgStyles.count} (natural=${imgStyles.allNaturalLoaded}), scrollTop=${scrollRes.finalScrollTop}/${imgStyles.maxScroll}px, visibleImgs=${scrollRes.visibleDecodedImgs}, frames=${scrollRes.deltas.length}, filter=${imgStyles.sampleFilter}, opacity=${imgStyles.sampleOpacity}, scrollLayoutDelta=${scrollLayoutDelta}, p95=${scrollP95.toFixed(1)}ms`
    );

    if (v2exResult.ok) {
      // Keep the pointer in the list while the independently scrolling pane
      // moves. Check at delivery, before hover recovery can mask a flicker.
      const resting = page.locator('#stream > .flux:not(.current) > ul.flux_header').nth(2);
      await resting.hover();
      await page.waitForFunction(() => document.querySelector('#stream .flux_header.aurora-row-actions:hover'),
        undefined, { timeout: 3000 });
      const hoverWhileReading = await resting.evaluate(async row => {
        const pane = document.querySelector('#stream > .flux.current.active > article.flux_content');
        if (!pane) return { article: false };
        const active = () => row.matches('.aurora-row-actions:hover');
        const start = pane.scrollTop;
        let delivered = false;
        let held = false;
        pane.addEventListener('scroll', () => {
          delivered = true;
          held = active();
        }, { once: true });
        pane.scrollTop = start - 240;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const end = active();
        row.dispatchEvent(new Event('scroll'));
        return { moved: pane.scrollTop < start, delivered, held, end, cleared: !active() };
      });
      check('Scrolling the fixed article keeps the stationary list action visible',
        Object.values(hoverWhileReading).every(Boolean), JSON.stringify(hoverWhileReading));
      const feed = page.locator('#aside_feed li.item.feed:visible').first();
      await feed.hover();
      await page.waitForFunction(() => document.querySelector('#aside_feed .aurora-feed-actions:hover'),
        undefined, { timeout: 3000 });
      const nested = await feed.evaluate(el => {
        const text = document.querySelector('#stream > .flux.current.active > article.flux_content .text');
        if (!text) return false;
        text.dispatchEvent(new Event('scroll'));
        const held = el.matches('.aurora-feed-actions:hover');
        el.closest('#sidebar').dispatchEvent(new Event('scroll'));
        return held && !el.classList.contains('aurora-feed-actions');
      });
      check('A nested article scroll preserves the feed action, a sidebar scroll clears it', nested);
      await page.mouse.move(10, 10);
    }

    // === Scenario 4: Streaming extension DOM writes ===
    const streamMoRes = v2exResult.ok
      ? await page.evaluate(async (fluxId) => {
          const stream = document.querySelector('main#stream');
          const activeText = document.querySelector(`#${fluxId} article.flux_content .text`);
          const firstHeader = stream?.querySelector(':scope > .flux > ul.flux_header');
          if (!stream || !activeText || !firstHeader) {
            return { ok: false, reason: 'missing stream or activeText' };
          }
          const coveringSubtreeObservers = window.__auroraGetStreamCoveringSubtreeObservers
            ? window.__auroraGetStreamCoveringSubtreeObservers()
            : [{ obsId: -1, tag: 'uninstrumented', id: '' }];
          const headerRectBefore = firstHeader.getBoundingClientRect();

          // Reset counters & arm streaming probe across ALL observers on the page
          window.__auroraArticleBodyMoWakeups = 0;
          window.__auroraArticleBodyWakeupIds = [];
          window.__auroraDirectStreamWokenIds = [];
          window.__auroraPerfStreamingProbeActive = true;

          // Simulate 50 streaming chunks written by an AI/translation extension inside article.flux_content
          const aiBox = document.createElement('div');
          aiBox.className = 'bench-ai-stream';
          activeText.prepend(aiBox);
          for (let i = 0; i < 50; i++) {
            const sp = document.createElement('span');
            sp.textContent = `chunk-${i} `;
            aiBox.appendChild(sp);
            if (i % 10 === 9) await new Promise((r) => setTimeout(r, 10));
          }
          await new Promise((r) => setTimeout(r, 60));
          window.__auroraPerfStreamingProbeActive = false;

          const articleBodyWakeups = window.__auroraArticleBodyMoWakeups;
          const articleBodyWakeupIds = [...window.__auroraArticleBodyWakeupIds];
          const headerRectAfter = firstHeader.getBoundingClientRect();
          const headerShift =
            Math.abs(headerRectAfter.top - headerRectBefore.top) +
            Math.abs(headerRectAfter.height - headerRectBefore.height);

          // Positive control: appending a brand-new direct .flux child to #stream MUST wake
          // an observer that had 0 article-body wakeups above AND format its timestamp
          window.__auroraPerfDirectProbeActive = true;
          const freshRow = stream.querySelector(':scope > .flux:not(.current)').cloneNode(true);
          freshRow.id = 'flux_perf_live_append';
          const freshTime = freshRow.querySelector('ul.flux_header time[datetime]');
          const iso = new Date(Date.now() - 120 * 1000).toISOString();
          freshTime.setAttribute('datetime', iso);
          freshTime.removeAttribute('title');
          freshTime.removeAttribute('aria-label');
          delete freshTime.dataset.auroraTs;
          delete freshTime.dataset.auroraIso;
          delete freshTime.dataset.auroraLive;
          delete freshTime.dataset.fullDate;
          freshTime.textContent = 'RAW_UNFORMATTED_TIMESTAMP';
          const footer = stream.querySelector('.stream-footer');
          if (footer) stream.insertBefore(freshRow, footer);
          else stream.appendChild(freshRow);
          await new Promise((r) => setTimeout(r, 60));
          window.__auroraPerfDirectProbeActive = false;

          const directWokenIds = [...window.__auroraDirectStreamWokenIds];
          const cleanDirectObservers = directWokenIds.filter((id) => !articleBodyWakeupIds.includes(id));
          const freshFormatted = freshTime.textContent !== 'RAW_UNFORMATTED_TIMESTAMP' && !!freshTime.getAttribute('title');
          return {
            ok: true,
            coveringSubtreeCount: coveringSubtreeObservers.length,
            coveringSubtreeObservers,
            articleBodyWakeups,
            directWokenCount: directWokenIds.length,
            cleanDirectObserverCount: cleanDirectObservers.length,
            headerShift,
            freshFormatted,
            freshText: freshTime.textContent,
          };
        }, v2exResult.fluxId)
      : {
          ok: false,
          coveringSubtreeCount: -1,
          coveringSubtreeObservers: [],
          articleBodyWakeups: -1,
          directWokenCount: 0,
          cleanDirectObserverCount: 0,
          headerShift: -1,
          freshFormatted: false,
          freshText: '',
        };

    check(
      'Perf 4: 50 streaming writes wake 0 page MutationObservers (incl. ancestors of #stream) & 0px shift while direct #stream append wakes shallow observer & formats',
      streamMoRes.ok &&
        streamMoRes.coveringSubtreeCount === 0 &&
        streamMoRes.articleBodyWakeups === 0 &&
        streamMoRes.cleanDirectObserverCount >= 1 &&
        streamMoRes.headerShift === 0 &&
        streamMoRes.freshFormatted,
      `coveringSubtree=${streamMoRes.coveringSubtreeCount}, articleBodyWakeups=${streamMoRes.articleBodyWakeups}, directWoken=${streamMoRes.cleanDirectObserverCount}/${streamMoRes.directWokenCount}, headerShift=${streamMoRes.headerShift}px, directAppendFormatted=${streamMoRes.freshFormatted} ("${streamMoRes.freshText}")`
    );

    // Exercise live refresh with a deliberately stale label as a positive control.
    const refresh = await page.evaluate(() => {
      const live = document.querySelector('#flux_perf_live_append time[data-aurora-live="1"]');
      if (!live) return { updated: false, reason: 'Missing live timestamp from Perf 4' };
      live.textContent = 'stale';
      const mo = new MutationObserver(() => {});
      mo.observe(live, { attributes: true, attributeFilter: ['data-aurora-live'] });
      document.dispatchEvent(new Event('visibilitychange'));
      const writes = mo.takeRecords().length;
      mo.observe(live, { attributes: true, childList: true, characterData: true, subtree: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const repeated = mo.takeRecords().length;
      mo.disconnect();
      return { writes, repeated, updated: live.textContent !== 'stale' };
    });
    await page.goto(`${BASE}/i/?a=reader&state=3`, { waitUntil: 'networkidle' });
    assertSameOrigin(page.url(), BASE, 'perf bench Reader');
    const reader = await page.evaluate(async () => {
      const fixture = document.createElement('div');
      fixture.innerHTML = '<pre> <br></pre><pre><code>one<br>two</code></pre><table><tr><td>late</td></tr></table><img alt="fixture">';
      document.querySelector('body.reader article.flux_content .text').append(fixture);
      const [empty, pre] = fixture.querySelectorAll('pre');
      let clones = 0;
      pre.cloneNode = (deep) => { clones++; return Node.prototype.cloneNode.call(pre, deep); };
      const img = fixture.querySelector('img');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      img.src = canvas.toDataURL();
      await img.decode();
      const load = () => document.body.dispatchEvent(new CustomEvent('freshrss:load-more', { bubbles: true }));
      load();
      const enhanced = img.matches('[data-aurora-zoomable="1"][role="button"][aria-haspopup="dialog"][tabindex="0"]');
      const mo = new MutationObserver(() => {});
      mo.observe(fixture, { attributes: true, childList: true, subtree: true });
      load();
      const writes = mo.takeRecords().length;
      mo.disconnect();
      img.removeAttribute('role');
      fixture.insertAdjacentHTML('beforeend', '<pre>later</pre>');
      load();
      const result = {
        clones, writes, enhanced, repaired: img.getAttribute('role') === 'button',
        skippedBlank: empty.parentElement === fixture,
        copies: fixture.querySelectorAll(':scope > .aurora-code-block > pre + button.aurora-copy-btn').length,
        tables: fixture.querySelectorAll(':scope > .table-wrapper > table').length,
      };
      // Same element, different content. Only Aurora-provided semantics may
      // be retired when an image acquires an alt, link or thumbnail source.
      img.alt = '';
      load();
      result.fallback = !!img.getAttribute('aria-label');
      img.alt = 'replacement';
      load();
      result.usesAlt = !img.hasAttribute('aria-label');
      const link = document.createElement('a');
      link.href = '#test-image';
      fixture.append(link);
      link.append(img);
      load();
      result.linked = !img.matches('[data-aurora-zoomable], [role], [tabindex], [aria-haspopup]');
      fixture.append(img);
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'img');
      img.setAttribute('aria-haspopup', 'menu');
      img.setAttribute('aria-label', 'authored');
      load();
      result.reactivated = img.matches('[data-aurora-zoomable="1"][role="button"]');
      img.setAttribute('role', 'presentation');
      img.removeAttribute('aria-haspopup');
      load();
      // Dispatch once while each new source is pending. A second dispatch
      // after decode would mask a broken load/error listener.
      const changeSource = async (src) => {
        const settled = new Promise((resolve) => {
          img.onload = img.onerror = (ev) => requestAnimationFrame(() => resolve(ev.type));
        });
        img.src = src;
        if (img.complete) throw new Error('Expected an uncached pending image');
        load();
        if (img.hasAttribute('data-aurora-zoomable')) throw new Error('Pending image still zoomable');
        return settled;
      };
      canvas.width = canvas.height = 12;
      await changeSource(canvas.toDataURL());
      result.thumbnail = img.matches('[role="presentation"][aria-label="authored"][tabindex="0"]') &&
        !img.matches('[aria-haspopup], [data-aurora-zoomable]') && img.naturalWidth === 12;
      canvas.width = canvas.height = 65;
      result.loaded = await changeSource(canvas.toDataURL()) === 'load' && img.matches('[data-aurora-zoomable="1"]');
      result.failed = await changeSource('data:image/png;base64,AA==') === 'error' &&
        img.matches('[role="presentation"][aria-label="authored"]') && !img.hasAttribute('data-aurora-zoomable');
      fixture.remove();
      return result;
    });
    check('Perf 5: Live refresh and Reader skip redundant writes and pre clones, handle old-row updates',
      refresh.updated && refresh.writes === 0 && refresh.repeated === 0 && reader.enhanced && reader.repaired && reader.skippedBlank &&
        reader.clones === 0 && reader.writes === 0 && reader.copies === 2 && reader.tables === 1 &&
        reader.fallback && reader.usesAlt && reader.linked && reader.reactivated && reader.thumbnail && reader.loaded && reader.failed,
      JSON.stringify({ refresh, reader }));

    if (!IS_CI) {
      console.log('\n[v3-perf-bench] Local telemetry summary:');
      console.log(`  - Armed auto_load_more: ${armedAlm.initialRows} rows, htmlH=${armedAlm.htmlOffsetH}/${armedAlm.innerH}, prematureXhrs=${prematureXhrsAt430}`);
      console.log(`  - 300-row hover sweep:  p95=${sweepP95.toFixed(1)}ms, max=${sweepMax.toFixed(1)}ms, LayoutDelta=${sweepRun.layoutDelta}, StyleDelta=${sweepRun.styleDelta}, peakActivated=${sweepRun.peakActivated}`);
      console.log(`  - 180-table V2EX open:  sync=${v2exResult.syncMs?.toFixed(1)}ms, wrappedV2ex=${v2exPost.wrappedV2ex}/180`);
      console.log(`  - 15-img dark scroll:   p95=${scrollP95.toFixed(1)}ms, scrollTop=${scrollRes.finalScrollTop}/${imgStyles.maxScroll}px, visibleImgs=${scrollRes.visibleDecodedImgs}, LayoutDelta=${scrollLayoutDelta}`);
      console.log(`  - Streaming ext write:  coveringSubtree=${streamMoRes.coveringSubtreeCount}, articleBodyWakeups=${streamMoRes.articleBodyWakeups}, directWoken=${streamMoRes.cleanDirectObserverCount}, directAppend=${streamMoRes.freshFormatted}`);
    }

    await cdp.detach();
    await context.close();
  } finally {
    await browser.close();
  }

  finish();
}

main().catch((err) => {
  console.error('[v3-perf-bench] FATAL:', err);
  process.exit(1);
});
