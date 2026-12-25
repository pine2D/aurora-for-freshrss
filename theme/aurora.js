/**
 * Aurora v3 — minimal UX script.
 * 1. Draggable (and keyboard/double-click adjustable) vertical splitter for zero-clone
 *    native 3-pane list width (--list-w-pref, live-clamped by CSS reserving 376px for the
 *    reading pane). Drag hot loop is rAF-coalesced with zero read-after-write reflows.
 * 2. Resume the active article within a tab & hand focus to the reading pane
 *    (so PageDown / ArrowDown scroll the article instead of the left list).
 * 3. Escape & re-click toggle to close native :target dropdowns
 *    (without hiding native .dropdown-close; Escape priority: Lightbox -> :target dropdown -> Global #panel).
 * 4. Compact relative timestamps in article list rows (absolute short dates extract
 *    host ISO calendar fields while keeping full exact dates in `aria-label` / `title`
 *    and in the reading pane header/footer).
 * 5. Adaptive actions, temporary focus, section navigation and long-article progress.
 * 6. Progressive article enhancements: top-level .table-wrapper, code-block one-click copy
 *    button (with non-secure HTTP fallback), standalone image zoom lightbox, and Global
 *    #overlay / #panel modal keyboard focus loop + background `inert` isolation.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'aurora_v3_list_width';
  const MIN_LIST_W = 240;
  const MAX_LIST_W = 640;
  // Matches theme/03-base-layout.css `--list-w` calc(100vw - var(--aside-actual-w) - 376px)
  const MIN_READER_RESERVE = 376;
  // Match CSS even when classic scrollbars affect the media viewport.
  const readingDesktop = window.matchMedia('(min-width: 841px)');

  let lastInputWasKeyboard = false;
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Meta' || ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Shift') return;
    lastInputWasKeyboard = true;
  }, true);
  document.addEventListener('pointerdown', function () {
    lastInputWasKeyboard = false;
  }, true);

  function isRtlDocument() {
    return (document.documentElement.dir || '').toLowerCase() === 'rtl';
  }

  function getDocLang() {
    return (document.documentElement.lang || '').toLowerCase();
  }

  function isZhHantLang(lang) {
    return lang.startsWith('zh-tw') || lang.startsWith('zh-hk') || lang.startsWith('zh-hant');
  }

  function isZeroClone3PaneContext() {
    if (isRtlDocument()) return false;
    if (!document.body.classList.contains('normal')) return false;
    if (document.getElementById('threepanesviewcontainer')) return false;
    const stream = document.getElementById('stream');
    return !!(stream && stream.classList.contains('hide_posts'));
  }

  function getAsideWidth() {
    const aside = document.getElementById('aside_feed');
    return aside && getComputedStyle(aside).display !== 'none'
      ? aside.getBoundingClientRect().width
      : 0;
  }

  function getMaxListWidth(asideW) {
    // Use window.innerWidth to match CSS `100vw` in theme/03-base-layout.css
    const viewW = window.innerWidth || document.documentElement.clientWidth;
    return Math.max(MIN_LIST_W, Math.min(MAX_LIST_W, Math.floor(viewW - asideW - MIN_READER_RESERVE)));
  }

  function syncSplitterAria() {
    const splitter = document.getElementById('aurora-splitter');
    const stream = document.getElementById('stream');
    if (!splitter || !stream) return;
    const maxW = getMaxListWidth(getAsideWidth());
    // Fractional rail widths can round a clamped list one pixel above its integer limit.
    const curW = Math.min(maxW, Math.round(stream.getBoundingClientRect().width));
    splitter.setAttribute('aria-valuemax', String(maxW));
    if (curW > 0) splitter.setAttribute('aria-valuenow', String(curW));
  }

  let ariaSyncRaf = 0;
  function scheduleSyncSplitterAria() {
    if (ariaSyncRaf) return;
    ariaSyncRaf = window.requestAnimationFrame(function () {
      ariaSyncRaf = 0;
      syncSplitterAria();
    });
  }

  function setListPref(px, persist, syncAria) {
    const clamped = Math.round(Math.min(MAX_LIST_W, Math.max(MIN_LIST_W, px)));
    const style = document.documentElement.style;
    if (style.getPropertyValue('--list-w-pref') !== clamped + 'px') {
      style.setProperty('--list-w-pref', clamped + 'px');
    }
    if (syncAria !== false) {
      syncSplitterAria();
    }
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, String(clamped)); } catch (_) {}
    }
    return clamped;
  }

  function resetListPref() {
    document.documentElement.style.removeProperty('--list-w-pref');
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
    syncSplitterAria();
  }

  function applySavedWidth() {
    try {
      const saved = parseInt(localStorage.getItem(STORAGE_KEY) || '', 10);
      if (saved >= MIN_LIST_W && saved <= MAX_LIST_W) {
        setListPref(saved, false, false);
      }
    } catch (_) { /* ignore storage restrictions */ }
  }

  function getSplitterLabel() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) return '調整文章列表寬度';
    if (lang.startsWith('zh')) return '调整文章列表宽度';
    return 'Resize article list';
  }

  function getEmptyReaderPrompt() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) return '選擇一篇文章開始閱讀';
    if (lang.startsWith('zh')) return '选择一篇文章开始阅读';
    return 'Select an article to read';
  }

  let emptyReaderEl = null;

  function syncEmptyReaderPrompt() {
    if (!emptyReaderEl) return;
    const stream = document.getElementById('stream');
    const show = !!(stream && isZeroClone3PaneContext() && stream.querySelector('.flux'));
    emptyReaderEl.hidden = !show;
  }

  function syncRootLayoutState() {
    const html = document.documentElement;
    const body = document.body;
    if (!body) return;
    const hasExt3Pane = !!document.getElementById('threepanesviewcontainer');
    html.classList.toggle('aurora-ext-threepanes', hasExt3Pane);
    html.classList.toggle('aurora-3pane', isZeroClone3PaneContext());

    const aside = document.getElementById('aside_feed');
    const isReader = body.classList.contains('reader');
    const feedVisible = !!(aside && aside.classList.contains('visible'));
    const anyAsideVisible = feedVisible || !!document.querySelector('.aside.visible');
    html.classList.toggle('aurora-aside-open', anyAsideVisible);
    body.classList.toggle('aurora-aside-open', feedVisible);
    body.classList.toggle(
      'aurora-no-aside',
      !aside || aside.classList.contains('is-hidden') || (isReader && !feedVisible)
    );

    const navMenu = document.querySelector('#global > nav.nav_menu, body > nav.nav_menu');
    body.classList.toggle('aurora-wide-header', !navMenu || navMenu.classList.contains('nav_mobile'));
    syncEmptyReaderPrompt();
  }

  function initRootLayoutAndEmptyPrompt() {
    const stream = document.getElementById('stream');
    if (document.body.classList.contains('normal') && stream && !document.getElementById('aurora-reader-empty')) {
      emptyReaderEl = document.createElement('div');
      emptyReaderEl.id = 'aurora-reader-empty';
      emptyReaderEl.setAttribute('aria-hidden', 'true');
      emptyReaderEl.textContent = getEmptyReaderPrompt();
      document.body.appendChild(emptyReaderEl);
    }

    syncRootLayoutState();

    if (typeof MutationObserver === 'function') {
      const asides = document.querySelectorAll('.aside');
      if (asides.length) {
        const asideStateMo = new MutationObserver(function (records) {
          if (document.body.classList.contains('aurora-focus') && records.some(r => r.target.id === 'aside_feed')) {
            setReadingFocus(false);
          }
          syncRootLayoutState();
          scheduleSyncSplitterAria();
        });
        for (let i = 0; i < asides.length; i++) {
          asideStateMo.observe(asides[i], { attributes: true, attributeFilter: ['class'] });
        }
      }

      if (stream) {
        const streamClassMo = new MutationObserver(function () {
          syncRootLayoutState();
          initSplitter();
          syncReadingActions();
          scheduleSyncSplitterAria();
        });
        streamClassMo.observe(stream, { attributes: true, attributeFilter: ['class'] });

        if (emptyReaderEl) {
          // Shallow direct-child observation ONLY: toggling .active/.current or mutating
          // inside article.flux_content never wakes this observer.
          const streamFluxMo = new MutationObserver(function () {
            syncEmptyReaderPrompt();
            if (reading && !reading.article.isConnected) syncReadingActions();
          });
          streamFluxMo.observe(stream, { childList: true, subtree: false });
        }
      }
    }

    document.addEventListener('freshrss:load-more', syncEmptyReaderPrompt);
  }

  function initSplitter() {
    if (!isZeroClone3PaneContext()) return;
    if (document.getElementById('aurora-splitter')) return;

    applySavedWidth();

    const splitter = document.createElement('div');
    splitter.id = 'aurora-splitter';
    splitter.setAttribute('role', 'separator');
    splitter.setAttribute('tabindex', '0');
    splitter.setAttribute('aria-orientation', 'vertical');
    splitter.setAttribute('aria-label', getSplitterLabel());
    splitter.setAttribute('aria-valuemin', String(MIN_LIST_W));
    document.body.appendChild(splitter);
    syncSplitterAria();

    window.addEventListener('resize', scheduleSyncSplitterAria);

    splitter.addEventListener('dblclick', function (ev) {
      if (!readingDesktop.matches) return;
      ev.preventDefault();
      resetListPref();
    });

    splitter.addEventListener('keydown', function (ev) {
      if (!readingDesktop.matches) return;
      const stream = document.getElementById('stream');
      if (!stream) return;
      const curW = Math.round(stream.getBoundingClientRect().width);
      const maxW = getMaxListWidth(getAsideWidth());
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        ev.stopPropagation();
        setListPref(Math.max(MIN_LIST_W, curW - 24), true, true);
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        ev.stopPropagation();
        setListPref(Math.min(maxW, curW + 24), true, true);
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        ev.stopPropagation();
        resetListPref();
      }
    });

    let activePointerId = null;

    splitter.addEventListener('pointerdown', function (ev) {
      if (activePointerId !== null || ev.button !== 0 || ev.isPrimary === false || !readingDesktop.matches) return;
      const stream = document.getElementById('stream');
      if (!stream) return;
      ev.preventDefault();
      activePointerId = ev.pointerId;
      // Read layout metrics ONCE before drag begins; drag hot loop runs purely on
      // the GPU compositor via translateX() (zero layout/reflow across any list size)
      // and commits `--list-w-pref` once on pointerup.
      const asideW = getAsideWidth();
      const startW = Math.round(stream.getBoundingClientRect().width);
      const maxW = getMaxListWidth(asideW);
      splitter.setAttribute('aria-valuemax', String(maxW));
      splitter.classList.add('dragging');
      document.documentElement.classList.add('aurora-resizing');
      let captured = false;
      try {
        splitter.setPointerCapture(ev.pointerId);
        captured = splitter.hasPointerCapture(ev.pointerId);
      } catch (_) { /* Use document events and the full drag guard below. */ }
      if (!captured) document.documentElement.classList.add('aurora-resizing-fallback');
      const dragTarget = captured ? splitter : document;

      let pendingClientX = null;
      let dragRaf = 0;
      let previewW = null;
      let ended = false;

      function computePreviewW(clientX) {
        return Math.round(Math.min(maxW, Math.max(MIN_LIST_W, clientX - asideW)));
      }

      function applyPreview(clientX) {
        const nextW = computePreviewW(clientX);
        if (nextW === previewW) return;
        previewW = nextW;
        splitter.style.transform = 'translateX(' + (previewW - startW) + 'px)';
        splitter.setAttribute('aria-valuenow', String(previewW));
      }

      function flushDrag() {
        dragRaf = 0;
        if (!ended && pendingClientX !== null) {
          applyPreview(pendingClientX);
        }
      }

      function onMove(moveEv) {
        if (moveEv.pointerId !== activePointerId) return;
        // A failed capture can miss pointerup outside the viewport.
        if (!captured && moveEv.buttons === 0) {
          cleanup(moveEv.pointerId, false);
          return;
        }
        pendingClientX = moveEv.clientX;
        if (!dragRaf) {
          dragRaf = window.requestAnimationFrame(flushDrag);
        }
      }

      function cleanup(pointerId, shouldCommit) {
        if (ended) return;
        ended = true;
        activePointerId = null;
        if (dragRaf) {
          window.cancelAnimationFrame(dragRaf);
          dragRaf = 0;
        }
        if (shouldCommit && pendingClientX !== null) {
          previewW = computePreviewW(pendingClientX);
        }
        splitter.style.transform = '';
        splitter.classList.remove('dragging');
        document.documentElement.classList.remove('aurora-resizing', 'aurora-resizing-fallback');
        try {
          if (pointerId !== null && splitter.hasPointerCapture && splitter.hasPointerCapture(pointerId)) {
            splitter.releasePointerCapture(pointerId);
          }
        } catch (_) {}
        dragTarget.removeEventListener('pointermove', onMove, true);
        dragTarget.removeEventListener('pointerup', onUp, true);
        dragTarget.removeEventListener('pointercancel', onCancel, true);
        splitter.removeEventListener('lostpointercapture', onCancel);
        document.removeEventListener('selectstart', preventSelection, true);
        document.removeEventListener('keydown', onDragKeydown, true);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('resize', onDragResize);
        if (shouldCommit && previewW !== null) {
          setListPref(previewW, true, true);
        } else {
          syncSplitterAria();
        }
      }

      function onUp(upEv) {
        if (upEv.pointerId !== activePointerId) return;
        cleanup(upEv.pointerId, true);
      }
      function onCancel(cancelEv) {
        if (cancelEv.pointerId !== activePointerId) return;
        cleanup(cancelEv.pointerId, false);
      }
      function onBlur() { cleanup(activePointerId, false); }
      function preventSelection(event) { event.preventDefault(); }
      function onDragResize() {
        if (!readingDesktop.matches) cleanup(activePointerId, false);
      }
      function onDragKeydown(keyEv) {
        if (keyEv.key !== 'Escape') return;
        keyEv.preventDefault();
        keyEv.stopImmediatePropagation();
        cleanup(activePointerId, false);
      }

      dragTarget.addEventListener('pointermove', onMove, true);
      dragTarget.addEventListener('pointerup', onUp, true);
      dragTarget.addEventListener('pointercancel', onCancel, true);
      splitter.addEventListener('lostpointercapture', onCancel);
      document.addEventListener('selectstart', preventSelection, true);
      document.addEventListener('keydown', onDragKeydown, true);
      window.addEventListener('blur', onBlur);
      window.addEventListener('resize', onDragResize);
    });
  }

  // =========================================================================
  // Compact relative list timestamps
  // =========================================================================
  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i;

  function parseIsoDateFields(raw) {
    if (!raw) return null;
    const m = raw.trim().match(ISO_DATE_RE);
    if (!m) return null;
    let offsetMin = null;
    if (m[4]) {
      if (m[4] === 'Z' || m[4] === 'z') {
        offsetMin = 0;
      } else {
        const clean = m[4].replace(':', '');
        const sign = clean[0] === '-' ? -1 : 1;
        const hh = parseInt(clean.slice(1, 3), 10);
        const mm = parseInt(clean.slice(3, 5), 10);
        if (Number.isFinite(hh) && Number.isFinite(mm)) {
          offsetMin = sign * (hh * 60 + mm);
        }
      }
    }
    return {
      year: parseInt(m[1], 10),
      month: m[2],
      day: m[3],
      offsetMin: offsetMin,
    };
  }

  let cachedRtfLang = null;
  let cachedRtf = null;

  function getRelativeFormatter(lang) {
    if (!lang || typeof Intl === 'undefined' || typeof Intl.RelativeTimeFormat !== 'function') {
      return null;
    }
    if (cachedRtfLang === lang) return cachedRtf;
    cachedRtfLang = lang;
    try {
      cachedRtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'narrow' });
    } catch (_) {
      cachedRtf = null;
    }
    return cachedRtf;
  }

  function formatCompactDate(tsMs, nowMs, rawIso) {
    const lang = getDocLang();
    const isZhHant = isZhHantLang(lang);
    const isZh = lang.startsWith('zh');
    const isEn = !lang || lang.startsWith('en');
    const diffSec = Math.floor((nowMs - tsMs) / 1000);

    if (diffSec >= -300 && diffSec < 60) {
      if (isZhHant) return { text: '剛剛', live: true };
      if (isZh) return { text: '刚刚', live: true };
      if (!isEn) {
        const rtf = getRelativeFormatter(lang);
        if (rtf) return { text: rtf.format(0, 'second'), live: true };
      }
      return { text: 'now', live: true };
    }
    if (diffSec >= 60 && diffSec < 3600) {
      const m = Math.floor(diffSec / 60);
      if (isZhHant) return { text: m + '分鐘前', live: true };
      if (isZh) return { text: m + '分钟前', live: true };
      if (!isEn) {
        const rtf = getRelativeFormatter(lang);
        if (rtf) return { text: rtf.format(-m, 'minute'), live: true };
      }
      return { text: m + 'm', live: true };
    }
    if (diffSec >= 3600 && diffSec < 86400) {
      const h = Math.floor(diffSec / 3600);
      if (isZhHant) return { text: h + '小時前', live: true };
      if (isZh) return { text: h + '小时前', live: true };
      if (!isEn) {
        const rtf = getRelativeFormatter(lang);
        if (rtf) return { text: rtf.format(-h, 'hour'), live: true };
      }
      return { text: h + 'h', live: true };
    }
    if (diffSec >= 86400 && diffSec < 86400 * 30) {
      const d = Math.floor(diffSec / 86400);
      if (isZh) return { text: d + '天前', live: true };
      if (!isEn) {
        const rtf = getRelativeFormatter(lang);
        if (rtf) return { text: rtf.format(-d, 'day'), live: true };
      }
      return { text: d + 'd', live: true };
    }

    // Absolute short date: prefer host ISO calendar fields & offset so cross-timezone
    // browsers stay aligned with the exact server-formatted timestamp in the reading pane.
    // Future timestamps (clock skew / scheduled items) stay `live: true` so they refresh
    // into relative ages once the clock catches up.
    const isFuture = diffSec < -300;
    const iso = parseIsoDateFields(rawIso);
    if (iso) {
      const currentYear = iso.offsetMin !== null
        ? new Date(nowMs + iso.offsetMin * 60000).getUTCFullYear()
        : new Date(nowMs).getFullYear();
      if (iso.year === currentYear) {
        return { text: iso.month + '-' + iso.day, live: isFuture };
      }
      return { text: iso.year + '-' + iso.month, live: isFuture };
    }

    const dt = new Date(tsMs);
    const nowDt = new Date(nowMs);
    if (dt.getFullYear() === nowDt.getFullYear()) {
      return { text: pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()), live: isFuture };
    }
    return { text: dt.getFullYear() + '-' + pad2(dt.getMonth() + 1), live: isFuture };
  }

  function formatTimeElement(el, nowMs) {
    let ts;
    let rawIso = el.dataset.auroraIso || el.getAttribute('datetime') || '';
    if (el.dataset.auroraTs !== undefined) {
      ts = Number(el.dataset.auroraTs);
      if (!Number.isFinite(ts)) return;
    } else {
      const parsed = Date.parse(rawIso);
      if (!Number.isFinite(parsed)) return;
      ts = parsed;
      const full = (el.textContent || '').replace(/\s+/g, ' ').trim();
      el.dataset.auroraTs = String(ts);
      el.dataset.auroraIso = rawIso;
      el.dataset.fullDate = full;
      el.setAttribute('aria-label', full);
      el.setAttribute('title', full);
      // Strip FreshRSS entry_header.phtml trailing &nbsp; text node for crisp right alignment
      const parent = el.parentNode;
      if (parent) {
        for (let c = parent.firstChild; c; ) {
          const next = c.nextSibling;
          if (c.nodeType === 3 && !c.nodeValue.trim()) {
            parent.removeChild(c);
          }
          c = next;
        }
      }
    }

    const formatted = formatCompactDate(ts, nowMs, rawIso);
    if (formatted.live) {
      if (el.dataset.auroraLive !== '1') el.dataset.auroraLive = '1';
    } else if (el.dataset.auroraLive) {
      delete el.dataset.auroraLive;
    }
    if (el.textContent !== formatted.text) {
      el.textContent = formatted.text;
    }
  }

  const LIST_TIME_SEL = 'ul.flux_header span.item-element.date > time[datetime]';
  const UNFORMATTED_TIME_SEL = 'ul.flux_header span.item-element.date > time[datetime]:not([data-aurora-ts])';
  const LIVE_TIME_SEL = 'ul.flux_header span.item-element.date > time[data-aurora-live="1"]';

  function formatListTimes(root, selector) {
    const scope = root && root.querySelectorAll ? root : document;
    const sel = selector || LIST_TIME_SEL;
    const nowMs = Date.now();
    if (scope.nodeType === 1 && scope.matches && scope.matches(sel)) {
      formatTimeElement(scope, nowMs);
      return;
    }
    const nodes = scope.querySelectorAll(sel);
    for (let i = 0; i < nodes.length; i++) {
      formatTimeElement(nodes[i], nowMs);
    }
  }

  function initRelativeTime() {
    // Only activate list timestamp observer/timer on views that own #stream or #panel
    const streamTarget = document.getElementById('stream');
    const panelTarget = document.getElementById('panel');
    if (!streamTarget && !panelTarget) return;

    formatListTimes(document, LIST_TIME_SEL);

    // FreshRSS dispatches synchronously after insertion. This scan also covers
    // extension edits outside the shallow observer. Don't re-scan the same rows
    // in the following microtask. Later insertions still reach the observer.
    let mo = null;
    document.addEventListener('freshrss:load-more', function () {
      if (mo) mo.takeRecords();
      formatListTimes(document, UNFORMATTED_TIME_SEL);
    });

    if (typeof MutationObserver === 'function') {
      mo = new MutationObserver(function (mutations) {
        for (let i = 0; i < mutations.length; i++) {
          const target = mutations[i].target;
          if (target && target.closest && target.closest('article.flux_content')) continue;
          const added = mutations[i].addedNodes;
          for (let j = 0; j < added.length; j++) {
            const node = added[j];
            if (node.nodeType !== 1) continue;
            // Ignore article body expansions/inserts inside article.flux_content
            if (node.closest && node.closest('article.flux_content')) continue;
            if (
              node.classList &&
              (node.classList.contains('flux') || node.classList.contains('flux_header') || node.classList.contains('date'))
            ) {
              formatListTimes(node, UNFORMATTED_TIME_SEL);
            } else if (node.querySelector && node.querySelector('ul.flux_header')) {
              formatListTimes(node, UNFORMATTED_TIME_SEL);
            }
          }
        }
      });
      // #stream receives new .flux articles as direct children (load_more_posts);
      // subtree:false avoids firing on streaming AI / article-body DOM writes.
      if (streamTarget) mo.observe(streamTarget, { childList: true, subtree: false });
      if (panelTarget) mo.observe(panelTarget, { childList: true, subtree: true });
    }

    // Keep live (< 30d & future-skewed) relative ages fresh while tab stays open,
    // and re-format all list dates once on calendar year rollover.
    function currentYearKey() {
      const now = Date.now();
      const d = new Date(now);
      // Include UTC-12 so a long-lived tab also re-formats entries from host timezones
      // that cross into the new year after both local time and UTC.
      return d.getFullYear() + ':' + d.getUTCFullYear() + ':' + new Date(now - 12 * 3600000).getUTCFullYear();
    }
    let lastYearKey = currentYearKey();
    function refreshRelativeTimes() {
      if (document.hidden) return;
      const key = currentYearKey();
      if (key !== lastYearKey) {
        lastYearKey = key;
        formatListTimes(document, LIST_TIME_SEL);
      } else {
        formatListTimes(document, LIVE_TIME_SEL);
      }
    }
    window.setInterval(refreshRelativeTimes, 60000);
    document.addEventListener('visibilitychange', refreshRelativeTimes);
  }

  function copyCopyLabels() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) {
      return { idle: '複製', copied: '已複製', error: '複製失敗', aria: '複製程式碼' };
    }
    if (lang.startsWith('zh')) {
      return { idle: '复制', copied: '已复制', error: '复制失败', aria: '复制代码' };
    }
    return { idle: 'Copy', copied: 'Copied', error: 'Failed', aria: 'Copy code' };
  }

  function closeActionLabel() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) return '關閉';
    if (lang.startsWith('zh')) return '关闭';
    return 'Close';
  }

  function imagePreviewLabel() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) return '圖片預覽';
    if (lang.startsWith('zh')) return '图片预览';
    return 'Image preview';
  }

  function dialogFallbackLabel() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) return '文章列表';
    if (lang.startsWith('zh')) return '文章列表';
    return 'Article list';
  }

  let copyLiveRegion = null;
  function announceCopyStatus(msg) {
    if (!copyLiveRegion) {
      copyLiveRegion = document.createElement('span');
      copyLiveRegion.id = 'aurora-copy-status';
      copyLiveRegion.className = 'aurora-sr-only';
      copyLiveRegion.setAttribute('role', 'status');
      copyLiveRegion.setAttribute('aria-live', 'polite');
      copyLiveRegion.setAttribute('aria-atomic', 'true');
      document.body.appendChild(copyLiveRegion);
    }
    copyLiveRegion.textContent = '';
    window.requestAnimationFrame(function () {
      if (copyLiveRegion) copyLiveRegion.textContent = msg;
    });
  }

  // Extract plain source text from <pre> while preserving both <br>-based line breaks
  // and leading indentation across Chromium, Firefox, and WebKit without forcing layout.
  function extractPreCodeText(pre) {
    const clone = pre.cloneNode(true);
    const brs = clone.querySelectorAll('br');
    for (let i = 0; i < brs.length; i++) {
      brs[i].replaceWith('\n');
    }
    return clone.textContent || '';
  }

  function legacyCopyText(text) {
    const prevFocus = document.activeElement;
    const sel = window.getSelection ? window.getSelection() : null;
    const savedRanges = [];
    if (sel) {
      for (let i = 0; i < sel.rangeCount; i++) {
        savedRanges.push(sel.getRangeAt(i).cloneRange());
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    let ok = false;
    try {
      ta.select();
      ta.setSelectionRange(0, text.length);
      ok = !!document.execCommand('copy');
    } catch (_) {
      ok = false;
    } finally {
      ta.remove();
      if (sel) {
        sel.removeAllRanges();
        for (let i = 0; i < savedRanges.length; i++) {
          sel.addRange(savedRanges[i]);
        }
      }
      if (prevFocus && prevFocus.focus && prevFocus.isConnected) {
        try { prevFocus.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
      }
    }
    return ok;
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopyText(text); }
      );
    }
    return Promise.resolve(legacyCopyText(text));
  }

  function isLayoutTable(tbl) {
    const role = (tbl.getAttribute('role') || '').toLowerCase();
    if (role === 'presentation' || role === 'none') return true;
    // Narrow heuristic: only skip classic single-row headerless border="0" forum reply
    // layout tables (e.g. V2EX div[data-reply-id] > table wrappers) so general single-row
    // multi-column data tables still get .table-wrapper horizontal scrolling on mobile.
    if (
      tbl.parentElement &&
      tbl.parentElement.hasAttribute('data-reply-id') &&
      tbl.getAttribute('border') === '0' &&
      tbl.rows &&
      tbl.rows.length <= 1 &&
      !tbl.tHead &&
      !tbl.caption
    ) {
      const firstRow = tbl.rows[0];
      if (firstRow && firstRow.cells) {
        for (let c = 0; c < firstRow.cells.length; c++) {
          if (firstRow.cells[c].tagName === 'TH') return false;
        }
      }
      return true;
    }
    return false;
  }

  // Wrap bare top-level data tables in .table-wrapper so 2-column narrow tables expand
  // to 100% as native `display: table` while 8-column wide tables scroll horizontally.
  function wrapArticleTables(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const tables = scope.querySelectorAll('article.flux_content .text table:not(.table-wrapper > table)');
    for (let i = 0; i < tables.length; i++) {
      const tbl = tables[i];
      const parent = tbl.parentElement;
      if (!parent || parent.closest('table')) continue;
      if (isLayoutTable(tbl)) continue;
      const wrap = document.createElement('div');
      wrap.className = 'table-wrapper';
      parent.insertBefore(wrap, tbl);
      wrap.appendChild(tbl);
    }
  }

  // Wrap article <pre> blocks in .aurora-code-block with a sibling copy button so horizontal
  // code scrolling never scrolls the button away and selecting <pre> text stays 100% pure code.
  function wrapArticleCodeBlocks(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const pres = scope.querySelectorAll('article.flux_content .text pre:not(.aurora-code-block > pre)');
    if (!pres.length) return;
    const labels = copyCopyLabels();
    for (let i = 0; i < pres.length; i++) {
      const pre = pres[i];
      const parent = pre.parentElement;
      // <br> contributes only whitespace. Preserve it on copy, not when testing emptiness.
      if (!parent || !/\S/.test(pre.textContent)) continue;
      const wrap = document.createElement('div');
      wrap.className = 'aurora-code-block';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aurora-copy-btn';
      btn.textContent = labels.idle;
      btn.setAttribute('aria-label', labels.aria);
      // Prevent Space/Enter activation on this native button from bubbling to FreshRSS
      // main.js document-bubble shortcuts (e.g. SPACE -> go_website), while keeping
      // default browser button click synthesis completely intact.
      const stopHostShortcutBubble = function (ev) {
        if ((ev.key === ' ' || ev.key === 'Enter') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey) {
          ev.stopPropagation();
        }
      };
      btn.addEventListener('keydown', stopHostShortcutBubble);
      btn.addEventListener('keyup', stopHostShortcutBubble);
      parent.insertBefore(wrap, pre);
      wrap.appendChild(pre);
      wrap.appendChild(btn);
    }
  }

  // Remember only pre-existing attributes, including tabindex="0". Restore
  // them on downgrade without overwriting a later edit by another extension.
  function zoomAttribute(img, name, value, enabled, wasEnabled) {
    const current = img.getAttribute(name);
    if (enabled && wasEnabled && current === value) return;
    const saved = 'data-aurora-prev-' + name;
    if (enabled) {
      if (name === 'tabindex' && current !== null && current !== value) return;
      if (current !== null) img.setAttribute(saved, current);
      else if (wasEnabled) img.removeAttribute(saved);
      if (current !== value) img.setAttribute(name, value);
    } else {
      if (current === value) {
        if (img.hasAttribute(saved)) img.setAttribute(name, img.getAttribute(saved));
        else img.removeAttribute(name);
      }
      img.removeAttribute(saved);
    }
  }

  function releaseThumbnailFocus(ev) {
    const img = ev.currentTarget;
    if (img.dataset.auroraZoomFocus === 'temporary' && img.getAttribute('tabindex') === '-1') {
      img.removeAttribute('tabindex');
    }
    delete img.dataset.auroraZoomFocus;
  }

  function syncImageTabIndex(img, ok, active) {
    // Removing tabindex from a focused image sends focus to body, where
    // FreshRSS treats the next Space as a request to open the article URL.
    if (!ok && document.activeElement === img) {
      const temporary = img.getAttribute('tabindex') === '0' && !img.hasAttribute('data-aurora-prev-tabindex');
      img.dataset.auroraZoomFocus = temporary ? 'temporary' : 'original';
      img.addEventListener('blur', releaseThumbnailFocus, { once: true });
      if (temporary) img.tabIndex = -1;
    } else if (ok && img.hasAttribute('data-aurora-zoom-focus')) {
      const temporary = img.dataset.auroraZoomFocus === 'temporary' && img.getAttribute('tabindex') === '-1';
      img.removeEventListener('blur', releaseThumbnailFocus);
      delete img.dataset.auroraZoomFocus;
      if (temporary) {
        img.tabIndex = 0;
        return;
      }
    }
    zoomAttribute(img, 'tabindex', '0', ok, active);
  }

  function commitZoomableImageState(img, ok) {
    const active = img.dataset.auroraZoomable === '1';
    if (!ok && !active) return;
    syncImageTabIndex(img, ok, active);
    zoomAttribute(img, 'role', 'button', ok, active);
    zoomAttribute(img, 'aria-haspopup', 'dialog', ok, active);
    if (ok && !active) img.dataset.auroraZoomable = '1';
    if (!ok) delete img.dataset.auroraZoomable;
    const alt = (img.getAttribute('alt') || '').trim();
    const fallback = img.dataset.auroraZoomLabel;
    const label = img.getAttribute('aria-label');
    if (!ok || (alt && alt !== '✇') || (label && label !== fallback)) {
      if (fallback && label === fallback) img.removeAttribute('aria-label');
      if (fallback) delete img.dataset.auroraZoomLabel;
    } else if (!label) {
      const fig = img.closest('figure');
      const caption = fig && fig.querySelector('figcaption');
      const text = (caption && caption.textContent.trim()) || imagePreviewLabel();
      img.dataset.auroraZoomLabel = text;
      img.setAttribute('aria-label', text);
    }
  }

  // A pane, a disclosure or an image's own parent can resize independently.
  // Observe standalone images on enhancement, then recheck just the changed ones.
  const imageSizes = typeof ResizeObserver === 'function' && new ResizeObserver(function (entries) {
    syncImageControls(entries.map(entry => entry.target), false);
    if (gallery && entries.some(entry => gallery.article.contains(entry.target))) queueGalleryRefresh();
  });

  function isEligibleLightboxImage(img, watch = false) {
    if (!img) return false;
    if (!img.isConnected || !img.matches('article.flux_content .text img') ||
        img.matches('.icon, .favicon, .emoji, .avatar') ||
        img.closest('a[href], button, summary, details:not([open]), .hide_posts > .flux:not(.active)')) {
      if (imageSizes) imageSizes.unobserve(img);
      return false;
    }
    if (!img.complete) {
      // Reusing one listener per event prevents duplicates without a DOM
      // bookkeeping attribute or a per-image closure during the read pass.
      img.addEventListener('load', onImageSettled);
      img.addEventListener('error', onImageSettled);
      return false;
    }
    if (img.naturalWidth <= 1 || img.naturalHeight <= 1) return false;
    if (watch && imageSizes) imageSizes.observe(img);
    // A temporarily hidden parent can reappear without an openArticle event.
    if (img.closest('[hidden], [aria-hidden="true"]')) return false;
    // A stylesheet or a narrow parent can turn a full-size source into a
    // decoration. Use the same rendered threshold for Tab, click and gallery.
    const rect = img.getBoundingClientRect();
    return Math.max(rect.width, rect.height) >= 48 && Math.min(rect.width, rect.height) > 1;
  }

  function onImageSettled(ev) {
    const img = ev.currentTarget;
    img.removeEventListener('load', onImageSettled);
    img.removeEventListener('error', onImageSettled);
    if (img.isConnected && img.matches('article.flux_content .text img')) {
      commitZoomableImageState(img, isEligibleLightboxImage(img, true));
    }
  }

  function enhanceArticleImages(root) {
    const scope = root && root.querySelectorAll ? root : document;
    syncImageControls(scope.querySelectorAll('article.flux_content .text img'), true);
  }

  function syncImageControls(imgs, watch) {
    // Recheck images even on older rows. Extensions can replace a source or
    // change its dimensions without adding a row. Batch reads before writes.
    const ready = [];
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      const ok = isEligibleLightboxImage(img, watch);
      if (ok || img.hasAttribute('data-aurora-zoomable')) ready.push([img, ok]);
    }
    // Pass 2 (writes only): commit attributes cleanly in a single batch
    for (let i = 0; i < ready.length; i++) {
      commitZoomableImageState(ready[i][0], ready[i][1]);
    }
  }

  function enhanceArticleContent(root) {
    // A wrapper can change the rendered size of a small image. Read its
    // final geometry only after all table and code containers are in place.
    wrapArticleTables(root);
    wrapArticleCodeBlocks(root);
    enhanceArticleImages(root);
  }

  function enhanceVisibleStreamContent() {
    if (document.body.classList.contains('reader')) {
      enhanceArticleContent(document);
      return;
    }
    const panel = document.getElementById('panel');
    if (panel && (document.body.classList.contains('global') || panel.classList.contains('visible'))) {
      if (!panel.classList.contains('hide_posts')) {
        enhanceArticleContent(panel);
      }
      return;
    }
    const stream = document.getElementById('stream');
    if (stream && !stream.classList.contains('hide_posts') && !stream.classList.contains('global')) {
      enhanceArticleContent(stream);
    }
  }

  const fragmentLink = 'a[href*="#"]:not([download])';

  function fragmentTarget(text, link) {
    const href = link.getAttribute('href');
    const hash = href.indexOf('#');
    // FreshRSS resolves feed fragments against the original article URL.
    // Match the entire URL before #, including its query, in both directions.
    if (hash > 0) {
      const row = text.closest('.flux');
      const original = row && row.dataset.link;
      if (!original || !/^https?:\/\//i.test(original) ||
          href.slice(0, hash) !== original.split('#', 1)[0]) return null;
    }
    const raw = href.slice(hash + 1);
    if (!raw) return null;
    let decoded;
    try { decoded = decodeURIComponent(raw); } catch (_) { return null; }
    function find(id) {
      const fragment = CSS.escape(id);
      return text.querySelector('#' + fragment) ||
        text.querySelector('[data-sanitized-id="' + fragment + '"]') ||
        text.querySelector('a[name="' + fragment + '"]');
    }
    // A feed can use the literal percent escapes in the ID itself.
    return find(raw) || (decoded !== raw ? find(decoded) : null);
  }

  // FreshRSS sets target="_blank" even on fragment links. Only handle plain
  // footnote clicks with a destination in this article (IDs can repeat in Reader).
  document.addEventListener('click', function (ev) {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const link = ev.target && ev.target.closest && ev.target.closest('article.flux_content .text ' + fragmentLink);
    if (!link || link.querySelector('img')) return;
    const text = link.closest('.text');
    const target = fragmentTarget(text, link);
    const note = 'sup, [role="doc-noteref"], [role="doc-backlink"], [role="doc-footnote"], [role="doc-endnote"], ' +
      '.footnotes, [data-sanitized-class~="footnotes"]';
    if (!target || (!link.closest(note) && !target.closest(note))) return;

    if (target.closest('[hidden], [inert]')) return;
    for (let el = target; el && el !== text; el = el.parentElement) {
      if (el.matches('details:not([open])')) el.open = true;
    }
    if (!target.getClientRects().length) return;
    ev.preventDefault();
    target.scrollIntoView({ block: 'start' });
    // Keep keyboard navigation on the reciprocal link without changing the feed DOM or URL.
    const named = '[id], [data-sanitized-id], a[name]';
    const source = link.closest(named);
    // A return link to its own wrapper has no distinct destination for focus.
    if (!source || source === target || !text.contains(source)) return;
    const links = target.matches(fragmentLink) ? [target] : target.querySelectorAll(fragmentLink);
    // A backlink can name the surrounding sup or list item even when the
    // clicked link has its own ID. Prefer the closest matching ancestor.
    // A citation link can have its own ID while the backlink names a parent.
    const belongs = el => el === target || el.parentElement.closest(named) === target;
    let origin = null;
    let reciprocal = null;
    let ambiguous = false;
    for (const next of links) {
      const anchor = fragmentTarget(text, next);
      if (!anchor || !anchor.contains(source) || (anchor !== source && anchor.contains(target))) continue;
      if (origin && !origin.contains(anchor)) continue;
      // Prefer a direct reference over a nested one. Two equally good
      // matches do not identify a unique destination for keyboard focus.
      if (origin === anchor) {
        const direct = belongs(reciprocal);
        if (direct === belongs(next)) {
          ambiguous = true;
          continue;
        }
        if (direct) continue;
      }
      origin = anchor;
      reciprocal = next;
      ambiguous = false;
    }
    if (reciprocal && !ambiguous) reciprocal.focus({ preventScroll: true });
  });

  const copyResetTimers = new WeakMap();
  document.addEventListener('click', function (ev) {
    const btn = ev.target && ev.target.closest && ev.target.closest('button.aurora-copy-btn');
    if (!btn) return;
    const block = btn.closest('.aurora-code-block');
    const pre = block && block.querySelector('pre');
    if (!pre) return;
    ev.preventDefault();
    ev.stopPropagation();

    const labels = copyCopyLabels();
    const raw = extractPreCodeText(pre);
    copyTextToClipboard(raw).then(function (ok) {
      const prevTimer = copyResetTimers.get(btn);
      if (prevTimer) window.clearTimeout(prevTimer);
      const statusText = ok ? labels.copied : labels.error;
      btn.dataset.state = ok ? 'copied' : 'error';
      btn.textContent = statusText;
      btn.setAttribute('aria-label', statusText);
      announceCopyStatus(statusText);
      const timer = window.setTimeout(function () {
        const fresh = copyCopyLabels();
        delete btn.dataset.state;
        btn.textContent = fresh.idle;
        btn.setAttribute('aria-label', fresh.aria);
        copyResetTimers.delete(btn);
      }, 1600);
      copyResetTimers.set(btn, timer);
    });
  });

  // === Article Image Lightbox (#aurora-lightbox) ===
  const LIGHTBOX_OPEN_CLS = 'aurora-lightbox-open';
  let lightbox = null;
  let gallery = null;

  function isLightboxOpen() {
    return !!gallery;
  }

  function lightboxLabels() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) return ['上一張圖片', '下一張圖片'];
    if (lang.startsWith('zh')) return ['上一张图片', '下一张图片'];
    return ['Previous image', 'Next image'];
  }

  function lightboxDirection() {
    return document.documentElement.dir === 'rtl' ? -1 : 1;
  }

  // Observe a single finger without taking over native scrolling or pinch zoom.
  function bindLightboxSwipe(stage) {
    let start = null;
    const zoomed = () => window.visualViewport && window.visualViewport.scale > 1.01;
    stage.addEventListener('touchstart', function (ev) {
      start = ev.touches.length === 1 && !zoomed() ? ev.touches[0] : null;
    }, { passive: true });
    stage.addEventListener('touchcancel', function () { start = null; }, { passive: true });
    stage.addEventListener('touchend', function (ev) {
      const origin = start;
      start = null;
      if (!origin || ev.touches.length || zoomed() || !gallery) return;
      const end = ev.changedTouches[0];
      const dx = origin.clientX - end.clientX;
      const dy = origin.clientY - end.clientY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        moveLightbox(Math.sign(dx) * lightboxDirection());
      }
    }, { passive: true });
  }

  function createLightbox() {
    function part(tag, name) {
      const node = document.createElement(tag);
      node.className = 'aurora-lightbox-' + name;
      if (tag === 'button') node.type = 'button';
      return node;
    }
    const el = document.createElement('div');
    el.id = 'aurora-lightbox';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    const close = part('button', 'close');
    close.textContent = '×';
    const stage = part('div', 'stage');
    const img = part('img', 'img');
    img.draggable = false;
    stage.appendChild(img);
    const prev = part('button', 'prev');
    const next = part('button', 'next');
    const bar = part('div', 'bar');
    const info = part('div', 'info');
    info.id = 'aurora-lightbox-info';
    el.setAttribute('aria-describedby', info.id);
    info.setAttribute('role', 'status');
    info.setAttribute('aria-atomic', 'true');
    const count = part('span', 'count');
    const caption = part('div', 'caption');
    caption.dir = 'auto';
    caption.tabIndex = -1;
    info.append(count, caption);
    bar.append(prev, info, next);
    el.append(close, stage, bar);
    document.body.appendChild(el);

    // Releasing a text selection outside the caption can dispatch the click
    // on the bar or backdrop, their common ancestor with the starting point.
    let selecting = false;
    el.addEventListener('pointerdown', function (ev) {
      selecting = info.contains(ev.target);
    });
    el.addEventListener('click', function (ev) {
      if (info.contains(ev.target) || (selecting && ev.detail > 0)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.target === prev) moveLightbox(-1);
      else if (ev.target === next) moveLightbox(1);
      else closeLightbox();
    });
    bindLightboxSwipe(stage);
    return { el, close, stage, img, prev, next, count, caption };
  }

  // Inspect only the open article, in DOM order. Two posts may share a URL.
  function galleryImages(article) {
    // FreshRSS fires load-more before revealing Global's panel. Cached images
    // need keyboard controls then, but only visible ones belong in a preview.
    return Array.from(article.querySelectorAll('.text img')).filter(img =>
      img.closest('article.flux_content') === article && isEligibleLightboxImage(img) &&
      getComputedStyle(img).visibility === 'visible');
  }

  function showLightboxImage(source) {
    const { img, stage, caption } = lightbox;
    const fig = source.closest('figure');
    const figCaption = fig && fig.querySelector('figcaption');
    const alt = (source.getAttribute('alt') || '').trim();
    const label = (figCaption && figCaption.textContent.trim()) || (alt !== '✇' ? alt : '');
    const height = source.getBoundingClientRect().height;
    gallery.current = source;
    stage.scrollTop = 0;
    caption.scrollTop = 0;
    img.classList.toggle('aurora-lightbox-tall', source.naturalHeight >= source.naturalWidth * 1.6);
    img.style.setProperty('--inline-image-height', height + 'px');
    img.alt = alt === '✇' ? '' : alt;
    img.src = source.currentSrc || source.src;
    caption.textContent = label;
  }

  function updateLightboxControls(index, total) {
    const { count, prev, next, close } = lightbox;
    const focused = document.activeElement;
    const multiple = total > 1;
    count.hidden = prev.hidden = next.hidden = !multiple;
    const position = multiple ? (index + 1) + ' / ' + total : '';
    if (count.textContent !== position) count.textContent = position;
    prev.disabled = index === 0;
    next.disabled = index === total - 1;
    if ((focused === prev && prev.disabled) || (focused === next && next.disabled)) {
      close.focus({ preventScroll: true });
    }
  }

  function moveLightbox(step) {
    if (!gallery) return;
    const items = galleryImages(gallery.article);
    const current = items.indexOf(gallery.current);
    if (current < 0) return closeLightbox();
    const index = Math.min(items.length - 1, Math.max(0, current + step));
    if (index !== current) showLightboxImage(items[index]);
    updateLightboxControls(index, items.length);
  }

  // Image load/error does not bubble. Watch just this article while the preview
  // is open, even when FreshRSS skips updates to a collapsed list.
  function refreshLightbox(ev) {
    if (ev.target.matches('.text img')) queueGalleryRefresh();
  }

  function queueGalleryRefresh() {
    if (gallery.refresh) return;
    gallery.refresh = window.requestAnimationFrame(function () {
      gallery.refresh = 0;
      // Recheck the current item without replacing the preview or losing
      // its scroll position when an inline photo changes size.
      moveLightbox(0);
      if (gallery) lightbox.img.style.setProperty('--inline-image-height',
        gallery.current.getBoundingClientRect().height + 'px');
    });
  }

  function openLightbox(source) {
    const article = source.closest('article.flux_content');
    const items = galleryImages(article);
    const index = items.indexOf(source);
    if (index < 0) return;
    if (!lightbox) lightbox = createLightbox();
    gallery = { article, trigger: source, restore: document.activeElement, refresh: 0 };
    article.addEventListener('load', refreshLightbox, true);
    article.addEventListener('error', refreshLightbox, true);
    const labels = lightboxLabels();
    lightbox.prev.title = labels[0];
    lightbox.next.title = labels[1];
    lightbox.prev.setAttribute('aria-label', labels[0]);
    lightbox.next.setAttribute('aria-label', labels[1]);
    lightbox.close.setAttribute('aria-label', closeActionLabel());
    lightbox.el.setAttribute('aria-label', imagePreviewLabel());
    document.documentElement.classList.add(LIGHTBOX_OPEN_CLS);
    lightbox.el.hidden = false;
    showLightboxImage(source);
    updateLightboxControls(index, items.length);
    lightbox.close.focus({ preventScroll: true });
  }

  function closeLightbox(skipFocusRestore) {
    if (!gallery) return;
    const { trigger: trig, restore: ret, article: art } = gallery;
    art.removeEventListener('load', refreshLightbox, true);
    art.removeEventListener('error', refreshLightbox, true);
    if (gallery.refresh) window.cancelAnimationFrame(gallery.refresh);
    gallery = null;
    lightbox.el.hidden = true;
    document.documentElement.classList.remove(LIGHTBOX_OPEN_CLS);
    lightbox.img.removeAttribute('src');
    lightbox.caption.textContent = '';
    if (skipFocusRestore) return;

    if (trig && isEligibleLightboxImage(trig) && typeof trig.focus === 'function') {
      if (!trig.hasAttribute('tabindex')) trig.setAttribute('tabindex', '0');
      try {
        trig.focus({ preventScroll: true });
        if (document.activeElement === trig) return;
      } catch (_) { /* fallback below */ }
    }
    if (ret && ret !== trig && ret !== document.body && ret !== document.documentElement && ret.isConnected && typeof ret.focus === 'function') {
      try {
        ret.focus({ preventScroll: true });
        if (document.activeElement === ret) return;
      } catch (_) { /* fallback below */ }
    }
    const overlay = document.getElementById('overlay');
    const panel = document.getElementById('panel');
    if (overlay && overlay.classList.contains('visible') && panel) {
      if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
      try { panel.focus({ preventScroll: true }); return; } catch (_) { /* ignore */ }
    }
    if (art && art.isConnected && readingDesktop.matches && isZeroClone3PaneContext()) {
      try { focusArticle(art); } catch (_) { /* ignore */ }
    }
  }

  function initImageLightbox() {
    // Images inside a closed disclosure had no rendered size at article open.
    document.addEventListener('toggle', function (ev) {
      if (ev.target.matches && ev.target.matches('article.flux_content .text details[open]')) enhanceArticleImages(ev.target);
    }, true);

    document.addEventListener('click', function (ev) {
      if (isLightboxOpen() || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const img = ev.target && ev.target.closest && ev.target.closest('article.flux_content .text img');
      if (!isEligibleLightboxImage(img, true)) return;
      commitZoomableImageState(img, true);
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel && !sel.isCollapsed) return;

      ev.preventDefault();
      ev.stopPropagation();
      openLightbox(img);
    });

    // Capture phase so unmodified Enter / Space on focused zoomable images runs BEFORE
    // FreshRSS main.js document-bubble shortcuts (where SPACE triggers `go_website`).
    document.addEventListener('keydown', function (ev) {
      if (ev.defaultPrevented || isLightboxOpen() || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const img = ev.target && ev.target.closest && ev.target.closest('article.flux_content .text img:is([data-aurora-zoomable="1"], [data-aurora-zoom-focus])');
      if (!img || img.closest('a[href], button, summary')) return;
      // The key can arrive after layout changes but before imageSizes runs.
      // Consume activation of our old button even if it just became too small.
      ev.preventDefault();
      ev.stopImmediatePropagation();
      // Restart observation when measuring between frames. If the image
      // grows back to its last reported size before delivery, a continuous
      // observer sees no change and leaves a working button out of Tab order.
      if (imageSizes) imageSizes.unobserve(img);
      if (!isEligibleLightboxImage(img, true)) commitZoomableImageState(img, false);
      else if (!ev.repeat) openLightbox(img);
    }, true);
  }

  function ensureVisibleInScrollContainer(target, container) {
    if (!target || !target.getBoundingClientRect) return;
    const r = target.getBoundingClientRect();
    if (container && container.contains(target)) {
      const cr = container.getBoundingClientRect();
      const pad = 12;
      if (r.bottom > cr.bottom - pad) {
        container.scrollTop += Math.ceil(r.bottom - (cr.bottom - pad));
      } else if (r.top < cr.top + pad) {
        container.scrollTop = Math.max(0, container.scrollTop - Math.ceil((cr.top + pad) - r.top));
      }
      return;
    }
    const topSafe = 54;
    if (r.top < topSafe || r.bottom > window.innerHeight - 8) {
      target.scrollIntoView({ block: 'nearest' });
    }
  }

  // Keyboard Enter on focused article title toggles inline/3-pane expansion when host
  // `title_opens_website` is disabled (FreshRSS main.js otherwise only toggles on mouseup).
  document.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.key !== 'Enter' || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    if (isLightboxOpen()) return;
    const titleEl = ev.target && ev.target.closest && ev.target.closest('ul.flux_header .item a.item-element.title');
    if (!titleEl) return;
    const opensWebsite = !!(
      (window.context && window.context.title_opens_website) ||
      (titleEl.closest('ul.flux_header') && titleEl.closest('ul.flux_header').querySelector('li.item.link > button'))
    );
    if (opensWebsite) return;
    if (titleEl.parentElement && typeof titleEl.parentElement.click === 'function') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      titleEl.parentElement.click();
    }
  }, true);

  // === Global View (#overlay / #panel) Modal Focus Loop & Background Isolation ===
  function isVisibleFocusable(el) {
    if (el.closest('[inert]') || el.matches(':disabled') || !el.getClientRects().length) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none';
  }

  function getFocusEdges(container) {
    const candidates = container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    // The browser handles intermediate stops. Recheck both edges on each Tab
    // so expanded articles and late dropdown content need no invalidation cache.
    let first = 0;
    let last = candidates.length - 1;
    while (first <= last && !isVisibleFocusable(candidates[first])) first++;
    if (first > last) return null;
    while (last > first && !isVisibleFocusable(candidates[last])) last--;
    return { first: candidates[first], last: candidates[last] };
  }

  function initGlobalPanelAccessibility() {
    const overlay = document.getElementById('overlay');
    const panel = document.getElementById('panel');
    if (!overlay || !panel || !document.body.classList.contains('global')) return;

    let lastOpener = null;
    let openedViaKeyboard = false;
    let pendingOpen = false;
    let savedGlobalScrollY = 0;
    let wasVisible = overlay.classList.contains('visible');

    const closeLink = overlay.querySelector(':scope > a.close');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    if (!overlay.getAttribute('aria-label')) {
      overlay.setAttribute('aria-label', dialogFallbackLabel());
    }
    if (closeLink && !closeLink.getAttribute('aria-label')) {
      closeLink.setAttribute('aria-label', closeActionLabel());
    }

    document.addEventListener('click', function (ev) {
      const opener = ev.target && ev.target.closest && ev.target.closest('a.open-panel');
      if (!opener) return;
      // Match FreshRSS global_view.js `panel_loading` request-lifecycle lock (no arbitrary timer cap)
      if (!overlay.classList.contains('visible') && pendingOpen) return;
      pendingOpen = true;
      lastOpener = opener;
      openedViaKeyboard = lastInputWasKeyboard || ev.detail === 0;
      savedGlobalScrollY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
      const openerName = (opener.textContent || '').replace(/\s+/g, ' ').trim();
      overlay.setAttribute('aria-label', openerName || dialogFallbackLabel());
    }, true);

    function setGlobalBackgroundInert(inertState) {
      const bgNodes = document.querySelectorAll(
        'body > header.header, #global > nav.nav_menu, main#stream.global, footer.main-footer'
      );
      for (let i = 0; i < bgNodes.length; i++) {
        const el = bgNodes[i];
        if (inertState) {
          if (!el.inert) {
            el.inert = true;
            el.setAttribute('data-aurora-inert', '1');
          }
        } else if (el.getAttribute('data-aurora-inert') === '1') {
          el.inert = false;
          el.removeAttribute('data-aurora-inert');
        }
      }
    }

    function syncOverlayModalState() {
      syncPhoneActions();
      const nowVisible = overlay.classList.contains('visible');
      if (nowVisible === wasVisible) return;
      wasVisible = nowVisible;
      pendingOpen = false;

      if (nowVisible) {
        if (closeLink) closeLink.setAttribute('aria-label', closeActionLabel());
        setGlobalBackgroundInert(true);
        if (!overlay.contains(document.activeElement)) {
          if (openedViaKeyboard) {
            const firstArticleLink = panel.querySelector('.flux a.item-element.title');
            const target = firstArticleLink || closeLink;
            if (target && typeof target.focus === 'function') {
              target.focus();
              ensureVisibleInScrollContainer(target, panel);
            }
          } else {
            if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
            panel.focus({ preventScroll: true });
          }
        }
      } else {
        closeLightbox(true);
        setGlobalBackgroundInert(false);
        if (savedGlobalScrollY > 0) {
          window.scrollTo(0, savedGlobalScrollY);
        }
        const opener = lastOpener;
        lastOpener = null;
        if (opener && opener.isConnected && typeof opener.focus === 'function') {
          try {
            opener.focus();
            ensureVisibleInScrollContainer(opener, null);
          } catch (_) { /* ignore */ }
        }
      }
    }

    if (typeof MutationObserver === 'function') {
      const mo = new MutationObserver(syncOverlayModalState);
      mo.observe(overlay, { attributes: true, attributeFilter: ['class'] });
    }
    if (wasVisible) {
      setGlobalBackgroundInert(true);
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Tab' || isLightboxOpen() || !overlay.classList.contains('visible')) return;
      const edges = getFocusEdges(overlay);
      if (!edges) return;
      const { first, last } = edges;
      const ae = document.activeElement;
      if (ev.shiftKey) {
        if (ae === first || ae === panel || !overlay.contains(ae)) {
          ev.preventDefault();
          last.focus();
          ensureVisibleInScrollContainer(last, panel);
        }
      } else if (ae === last || !overlay.contains(ae)) {
        ev.preventDefault();
        first.focus();
        ensureVisibleInScrollContainer(first, panel);
      }
    });
  }

  // Only the open desktop article owns an enhanced footer. Keep host links, icon
  // swaps, :target menus and extension listeners on their original elements.
  let reading = null;

  function readingLabels() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) {
      return ['專注', '退出專注', '專注閱讀', '退出專注閱讀', '原文', '標示為已讀', '標示為未讀', '加入收藏', '取消收藏'];
    }
    if (lang.startsWith('zh')) {
      return ['专注', '退出专注', '专注阅读', '退出专注阅读', '原文', '设为已读', '设为未读', '加入收藏', '取消收藏'];
    }
    return ['Focus', 'Exit focus', 'Focus reading', 'Exit focus reading', 'Original', 'Mark as read', 'Mark as unread', 'Add to favourites', 'Remove from favourites'];
  }

  const readingBlocks = 'p, li, h1, h2, h3, h4, h5, h6, table, pre, figure, img, blockquote, details';
  // Capture the same child coordinates used by nodeAt. A div or hr can
  // change those coordinates without changing the order of paragraphs.
  const readingOrder = new WeakMap();
  function rememberReadingOrder(article, text) {
    if (!text || readingOrder.has(text)) return;
    const blocks = text.querySelectorAll(readingBlocks);
    if (!blocks.length) return;
    const order = new WeakMap();
    for (const block of blocks) {
      // Index each sibling group once, including wrappers. No layout reads.
      for (let el = block; el !== article && !order.has(el); el = el.parentElement) {
        const parent = el.parentElement;
        Array.prototype.forEach.call(parent.children, (child, index) => order.set(child, { parent, index }));
      }
    }
    readingOrder.set(text, order);
  }

  function readingPath(article, node) {
    if (!article.contains(node)) return null;
    const order = readingOrder.get(node.closest('.text'));
    const path = [];
    for (let el = node; el !== article; el = el.parentElement) {
      const parent = el.parentElement;
      const original = order && order.get(el);
      if (order && (!original || original.parent !== parent || parent.children[original.index] !== el)) return null;
      path.unshift(original ? original.index : Array.prototype.indexOf.call(parent.children, el));
    }
    return path;
  }

  // Track a point in the visible block. The same point works across changes
  // in line wrapping, including a switch between the list and focus layouts.
  function readingPoint(article) {
    const box = article.getBoundingClientRect();
    const y = box.top + 40;
    const content = article.querySelector(':scope > .content');
    if (!content) return null;
    let node = content;
    // A margin belongs to the text container. Prefer a nearby block over
    // scaling that gap with the height of the entire article on reflow.
    for (const offset of [0, 24, -24, 40]) {
      const hit = document.elementFromPoint(box.left + box.width / 2, y + offset);
      const anchor = hit && hit.closest(readingBlocks);
      if (anchor && content.contains(anchor)) {
        node = anchor;
        break;
      }
    }
    const rect = node.getBoundingClientRect();
    if (!rect.height) return null;
    // Text wraps, but the gap before a heading stays the same pixel distance.
    const edge = Math.max(rect.top, Math.min(y, rect.bottom));
    return { node, fraction: (edge - rect.top) / rect.height, gap: y - edge };
  }

  function scrollToPoint(article, point) {
    const rect = point.node.getBoundingClientRect();
    article.scrollTop += rect.top + point.fraction * rect.height + point.gap - article.getBoundingClientRect().top - 40;
  }

  function setReadingFocus(on) {
    if (!reading) return;
    const art = reading.article;
    const top = art.scrollTop;
    const single = art.scrollHeight <= art.clientHeight + 1;
    const end = !single && top + art.clientHeight >= art.scrollHeight - 1;
    // A wider focus layout can fit the entire article. Keep a temporary
    // return point only while no scrolling is possible in this layout.
    const prior = single ? reading.singleScreen : null;
    const point = single || top < 1 || end ? null : readingPoint(art);
    document.body.classList.toggle('aurora-focus', on);
    reading.refresh();
    reading.singleScreen = !single && top >= 1 && art.scrollHeight <= art.clientHeight + 1 ? { top, end } : null;
    if (prior) art.scrollTop = prior.end ? art.scrollHeight : prior.top;
    else if (single || reading.singleScreen || top < 1) art.scrollTop = 0;
    else if (end) art.scrollTop = art.scrollHeight;
    else if (point) scrollToPoint(art, point);
    reading.sync();
    if (!on) scheduleSyncSplitterAria();
  }

  // Keep at most 40 positions per FreshRSS installation in this tab. Do not
  // store article text or URLs. Only persist on article switch or page hide.
  function readingHistory(article) {
    const key = 'aurora_v3_positions:' + location.pathname;
    const entry = article.parentElement.dataset.entry;
    function records() {
      const list = JSON.parse(sessionStorage.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter(item => item && typeof item.entry === 'string') : [];
    }
    function nodeAt(path) {
      return path.reduce((el, index) => el && el.children[index], article);
    }
    let pending = null;
    let point = null;
    let top = 0;
    let lastMax = null;
    let dirty = false;
    if (entry) {
      try {
        const saved = records().find(item => item.entry === entry);
        if (saved && Number.isFinite(saved.top)) {
          const path = saved.path;
          const node = Array.isArray(path) && path.every(Number.isInteger) && nodeAt(path);
          // An extension can finish editing an article while it is folded.
          if (node && node.tagName === saved.tag && node.offsetHeight && Number.isFinite(saved.fraction) &&
              readingPath(article, node)) {
            pending = { node, path, fraction: saved.fraction, gap: Number.isFinite(saved.gap) ? saved.gap : 0 };
          } else {
            // Keep the pixel fallback too: the initial layout can fit on
            // one screen until the images have loaded.
            pending = { top: saved.top };
          }
          top = article.scrollTop;
        }
      } catch (_) { /* Storage unavailable or invalid. Start at the top. */ }
    }

    function restore() {
      if (!pending) return;
      // A late image may move the block. Never reuse its former position
      // after a feed extension has replaced that part of the article.
      if (article.scrollTop !== top ||
          (pending.node && (!article.contains(pending.node) || !pending.node.offsetHeight))) {
        pending = null;
        // Invalidate the cached offset as well. The next track() must sample
        // the replacement even if it has exactly the same size and position.
        top = null;
        return;
      }
      if (pending.node) scrollToPoint(article, pending);
      else article.scrollTop = pending.top;
      top = article.scrollTop;
    }

    function track(max) {
      if (!entry) return;
      // Native scroll anchoring can fire before resize delivers the new end.
      // Reclassify the same offset, but leave a pending restoration in charge
      // until the reader moves away.
      const resized = lastMax !== null && lastMax !== max;
      lastMax = max;
      if (top === article.scrollTop && (!resized || pending)) {
        // An extension can replace the entire text at exactly the same height.
        if (!point || article.contains(point.node)) return;
      }
      pending = null;
      dirty = true;
      top = article.scrollTop;
      point = top > 1 && top < max - 1 ? readingPoint(article) : null;
    }

    function save() {
      // A restored block or pixel offset can land at the end without another
      // scroll. Decide on exit using the last visible range: late content may
      // still extend it, and the host may already have hidden this article.
      const restoredEnd = pending && lastMax !== null && top >= lastMax - 1;
      // A restored path can move even if its paragraph is still connected.
      // The new index may point to a different paragraph after a reload.
      const path = point && readingPath(article, point.node);
      const stale = (point && !path) ||
        (pending && pending.node && nodeAt(pending.path) !== pending.node);
      if (!entry || (!dirty && !restoredEnd && !stale)) return;
      try {
        const list = records().filter(item => item.entry !== entry);
        if (stale) {
          if (top > 1 && top < lastMax - 1) list.push({ entry, top });
        } else if (point) {
          list.push({ entry, top, path, tag: point.node.tagName, fraction: point.fraction, gap: point.gap });
        }
        if (list.length) sessionStorage.setItem(key, JSON.stringify(list.slice(-40)));
        else sessionStorage.removeItem(key);
        dirty = false;
      } catch (_) { /* Optional storage can be blocked or full. */ }
    }
    return { track, restore, save };
  }

  function readingAction(kind) {
    const item = document.createElement('li');
    item.className = 'item aurora-' + kind + '-item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'aurora-reading-toggle aurora-' + kind + '-toggle';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 20 20');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(icon.namespaceURI, 'path');
    icon.appendChild(path);
    const caption = document.createElement('span');
    button.append(icon, caption);
    item.appendChild(button);
    // Native Space / Enter must not bubble to FreshRSS's open-website shortcut.
    item.addEventListener('keydown', function (ev) {
      if (ev.key === ' ' || ev.key === 'Enter') ev.stopPropagation();
    });
    return { item, button, caption, path };
  }

  // The article may have opened on a phone or while an input had focus.
  function focusArticle(article) {
    if (!article.hasAttribute('tabindex')) article.setAttribute('tabindex', '-1');
    article.focus({ preventScroll: true });
  }

  // A disclosure, not a second article view. Keep direct references to the
  // host headings, including duplicate titles and headings without IDs.
  function articleOutline(article, before) {
    const { item, button, caption, path } = readingAction('toc');
    const lang = getDocLang();
    const zh = lang.startsWith('zh');
    caption.textContent = zh ? (isZhHantLang(lang) ? '目錄' : '目录') : 'Contents';
    button.title = zh ? '文章' + caption.textContent : 'Table of contents';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', 'false');
    path.setAttribute('d', 'M3 5h.5M7 5h10M3 10h.5M7 10h10M3 15h.5M7 15h10');
    const panel = document.createElement('nav');
    panel.id = 'aurora-toc';
    panel.setAttribute('aria-label', button.title);
    panel.hidden = true;
    button.setAttribute('aria-controls', panel.id);
    const title = document.createElement('strong');
    title.textContent = button.title;
    const list = document.createElement('div');
    panel.append(title, list);
    item.appendChild(panel);
    let headings = [];
    let current = -1;

    function close(returnFocus) {
      if (panel.hidden) return false;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      if (returnFocus) button.focus({ preventScroll: true });
      return true;
    }

    function outside(ev) {
      if (!item.contains(ev.target)) close(false);
    }

    function collect(titles) {
      const visible = [];
      for (const h of article.querySelectorAll('.text :is(h1,h2,h3,h4,h5,h6)')) {
        if (!h.textContent.trim() || h.closest('[hidden], [aria-hidden="true"], [inert]') ||
            !h.offsetHeight || getComputedStyle(h).visibility !== 'visible') continue;
        const label = h.innerText.trim();
        if (!label) continue;
        visible.push(h);
        // Read the labels before writing menu buttons. A closed menu
        // only needs to know whether to offer the toggle.
        if (titles) titles.push(label);
        else if (visible.length === 3 && panel.hidden) break;
      }
      if (visible.length < 3) {
        const focused = item.contains(document.activeElement);
        close(false);
        item.remove();
        if (focused) focusArticle(article);
      } else if (!item.isConnected) before.before(item);
      if (!panel.hidden && (visible.length !== headings.length || visible.some((h, i) => h !== headings[i]))) {
        close(panel.contains(document.activeElement));
      }
      headings = visible;
    }

    function highlight() {
      if (panel.hidden) return;
      const edge = article.getBoundingClientRect().top + 40;
      let index = 0;
      for (let i = 0; i < headings.length; i++) {
        if (headings[i].getBoundingClientRect().top > edge) break;
        index = i;
      }
      if (article.scrollTop > 0 && article.scrollTop + article.clientHeight >= article.scrollHeight - 1) {
        index = headings.length - 1;
      }
      if (index === current) return;
      if (current >= 0) list.children[current].removeAttribute('aria-current');
      current = index;
      list.children[index].setAttribute('aria-current', 'location');
    }

    button.addEventListener('click', function () {
      if (close(false)) return;
      const titles = [];
      collect(titles);
      if (!item.isConnected) return;
      // Tab can reach Contents while a native :target menu is still open.
      if (openDropdownWrapper()) location.replace('#close');
      const levels = headings.map(h => Number(h.tagName[1]));
      const base = Math.min(...levels);
      list.replaceChildren();
      headings.forEach(function (heading, i) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.dir = 'auto';
        jump.textContent = titles[i].replace(/\s+/g, ' ');
        jump.title = jump.textContent;
        jump.style.paddingInlineStart = (12 + Math.min(levels[i] - base, 3) * 14) + 'px';
        jump.addEventListener('click', function () {
          close(false);
          article.scrollTop += heading.getBoundingClientRect().top - article.getBoundingClientRect().top - 20;
          focusArticle(article);
        });
        list.appendChild(jump);
      });
      button.setAttribute('aria-expanded', 'true');
      panel.hidden = false;
      current = -1;
      highlight();
      const selected = list.children[current];
      selected.focus({ preventScroll: true });
      ensureVisibleInScrollContainer(selected, list);
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('focusin', outside, true);
    });

    list.addEventListener('keydown', function (ev) {
      const actions = list.children;
      const i = Array.prototype.indexOf.call(actions, ev.target);
      const next = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: actions.length - 1 }[ev.key];
      if (typeof next !== 'number') return;
      ev.preventDefault();
      ev.stopPropagation();
      const target = actions[Math.max(0, Math.min(next, actions.length - 1))];
      target.focus({ preventScroll: true });
      ensureVisibleInScrollContainer(target, list);
    });
    return { item, button, close, collect, highlight };
  }

  function mountReadingProgress(article, footer, outline) {
    let text = null;
    const history = readingHistory(article);
    const line = document.createElement('div');
    line.className = 'aurora-reading-progress';
    line.setAttribute('aria-hidden', 'true');
    footer.appendChild(line);
    let max = 0;
    function scroll() {
      const top = article.scrollTop;
      history.track(max);
      outline.highlight();
      if (!line.hidden) line.style.transform = 'scaleX(' + Math.max(0, Math.min(1, top / max)) + ')';
    }
    function sync(initial = false) {
      const height = article.clientHeight;
      if (!height) return;
      const current = article.querySelector(':scope > .content .text');
      if (current !== text) {
        if (text) observer.unobserve(text);
        text = current;
        if (text) observer.observe(text);
      }
      if (!initial) outline.collect();
      max = article.scrollHeight - height;
      // Do not snapshot a one-screen loading placeholder before the article arrives.
      if (max > 1) rememberReadingOrder(article, text);
      line.hidden = max < 2 * height;
      history.restore();
      scroll();
    }
    let frame = 0;
    const observer = new ResizeObserver(function () {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => sync());
    });
    observer.observe(article);
    observer.observe(footer);
    article.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('pagehide', history.save);
    return {
      sync,
      remove() {
        observer.disconnect();
        cancelAnimationFrame(frame);
        article.removeEventListener('scroll', scroll);
        window.removeEventListener('pagehide', history.save);
        history.save();
        outline.close(false);
        outline.item.remove();
        line.remove();
      },
    };
  }

  // Preserve host-only title changes when the same control crosses 840px.
  const renamedTitles = new WeakMap();

  function footerNames(bar, row, labels) {
    const saved = new Map();
    function name(control, text) {
      if (!control) return;
      const previous = saved.get(control);
      const liveTitle = control.getAttribute('title');
      const liveLabel = control.getAttribute('aria-label');
      const sameTitle = previous && liveTitle === previous.shownTitle;
      const sameLabel = previous && liveLabel === previous.shownLabel;
      const title = sameTitle ? previous.title : liveTitle;
      const label = sameLabel ? previous.label : liveLabel;
      // A host rename takes precedence over generated translations. Never
      // feed our old aria-label back into a newly changed title.
      const custom = previous ? previous.custom || !sameTitle || !sameLabel :
        !!liveLabel || renamedTitles.get(control) === liveTitle;
      const generated = !custom && text;
      const shownTitle = generated || title || label || control.textContent.trim();
      const shownLabel = generated || label || shownTitle;
      if (!shownTitle) return;
      saved.set(control, { title, label, shownTitle, shownLabel, custom });
      if (liveTitle !== shownTitle) control.title = shownTitle;
      if (liveLabel !== shownLabel) control.setAttribute('aria-label', shownLabel);
    }

    function syncManage() {
      // Other locales already have translated titles from FreshRSS.
      const translate = /^(zh|en)\b/.test(getDocLang());
      name(bar.querySelector(':scope > .manage > .read'), translate && labels[row.classList.contains('not_read') ? 5 : 6]);
      name(bar.querySelector(':scope > .manage > .bookmark'), translate && labels[row.classList.contains('favorite') ? 8 : 7]);
    }

    function release() {
      for (const [control, values] of saved) {
        control.classList.remove('aurora-compact');
        // Never roll back a host or extension update made after our write.
        ['title', 'aria-label'].forEach(function (attr) {
          const shown = attr === 'title' ? values.shownTitle : values.shownLabel;
          if (control.getAttribute(attr) !== shown) return;
          const old = attr === 'title' ? values.title : values.label;
          if (old === null) control.removeAttribute(attr);
          else control.setAttribute(attr, old);
        });
        if (control.title && (values.custom || control.title !== values.title)) {
          renamedTitles.set(control, control.title);
        }
      }
    }
    return { name, syncManage, release };
  }

  // A phone footer stays in the flow. It shares action names with the
  // desktop reader, but never owns a scroll position, outline or focus mode.
  const phoneBars = new Map();
  const phoneWidths = new WeakMap();

  function fitPhoneBars(bars) {
    // Batch writes, measurements and final decisions across expanded entries.
    for (const bar of bars) delete bar.dataset.auroraPhone;
    const results = [];
    for (const bar of bars) {
      const width = bar.getBoundingClientRect().width;
      if (!width) continue;
      const header = bar.closest('article').querySelector(':scope > .content > header .subtitle .date');
      const time = bar.querySelector(':scope > .date > time');
      const stamp = el => el.textContent.trim().replace(/\s+/g, ' ');
      const duplicate = !!(time && header?.offsetWidth && stamp(time) && stamp(time) === stamp(header) &&
        getComputedStyle(header).visibility === 'visible');
      let needed = 0;
      for (const li of bar.children) {
        if (!li.classList.contains('date')) needed += li.getBoundingClientRect().width;
      }
      // The extension swaps the action for a result count. Keep that result
      // and any unconfirmed bulk action readable, even if it costs a row.
      const mark = bar.querySelector(':scope > .mark-previous-as-read > a');
      const config = typeof context !== 'undefined' && context?.extensions?.MarkPreviousAsRead;
      const detail = mark && !(config?.enable_warning_popup === true &&
        config.i18n?.markAllPreviousAsRead && config.i18n.markAllPreviousAsRead === mark.textContent.trim() &&
        mark.querySelector(':scope > svg'));
      results.push({ bar, duplicate, mode: needed <= width ? 'full' : detail ? 'detail' : 'compact' });
    }
    for (const { bar, duplicate, mode } of results) {
      bar.classList.toggle('aurora-repeat-date', duplicate);
      bar.dataset.auroraPhone = mode;
    }
  }

  // A change in density changes height. Write outside the resize callback
  // and measure late extension inserts for the entire stream in one frame.
  const pendingBars = new Set();
  function schedulePhoneBar(bar) {
    const scheduled = pendingBars.size;
    pendingBars.add(bar);
    if (scheduled) return;
    requestAnimationFrame(() => {
      fitPhoneBars(pendingBars);
      pendingBars.clear();
    });
  }

  const phoneResize = typeof ResizeObserver === 'function' && new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      if (!target.isConnected) {
        phoneBars.get(target)?.();
        continue;
      }
      if (!phoneBars.has(target) || phoneWidths.get(target) === contentRect.width) continue;
      phoneWidths.set(target, contentRect.width);
      if (contentRect.width) schedulePhoneBar(target);
    }
  });

  function syncPhoneActions() {
    if (!phoneResize || typeof MutationObserver !== 'function') return;
    const mobile = !readingDesktop.matches;
    if (!mobile && !phoneBars.size) return;
    const visible = new Set(mobile ? document.querySelectorAll(
      ':is(#stream, #panel):not(.hide_posts) .flux > article.flux_content > footer > ul.bottom,' +
      ':is(#stream, #panel).hide_posts .flux.current.active > article.flux_content > footer > ul.bottom'
    ) : []);
    for (const [bar, remove] of phoneBars) {
      if (!visible.has(bar)) remove();
    }
    for (const bar of visible) {
      if (phoneBars.has(bar)) continue;
      const row = bar.closest('.flux');
      const names = footerNames(bar, row, readingLabels());
      function watchActions() {
        names.syncManage();
        names.name(bar.querySelector(':scope > .link > a'));
        // Only observe the labels themselves, never the menus or article body.
        for (const label of bar.querySelectorAll(':scope > .mark-previous-as-read > a, :scope > .date > time, :scope > li > .dropdown > .dropdown-toggle > .dropdown-label')) {
          changes.observe(label, { childList: true, characterData: true, subtree: true });
        }
      }
      const changes = new MutationObserver(records => {
        if (row.closest('.hide_posts') && !row.matches('.current.active')) return syncPhoneActions();
        if (records.every(record => record.target === row)) return names.syncManage();
        if (records.some(record => record.target === bar)) watchActions();
        schedulePhoneBar(bar);
      });
      changes.observe(row, { attributes: true, attributeFilter: ['class'] });
      changes.observe(bar, { childList: true });
      const header = bar.closest('article').querySelector(':scope > .content > header .subtitle .date');
      if (header) changes.observe(header, { childList: true, characterData: true, subtree: true,
        attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      watchActions();
      phoneResize.observe(bar);
      phoneBars.set(bar, () => {
        phoneBars.delete(bar);
        changes.disconnect();
        phoneResize.unobserve(bar);
        pendingBars.delete(bar);
        phoneWidths.delete(bar);
        names.release();
        delete bar.dataset.auroraPhone;
        bar.classList.remove('aurora-repeat-date');
      });
    }
  }

  function mountReadingActions(article, bar) {
    const row = article.parentElement;
    const content = article.querySelector(':scope > .content');
    const labels = readingLabels();
    const link = bar.querySelector(':scope > .link > a');
    const original = document.createElement('span');
    original.textContent = labels[4];
    if (link) link.appendChild(original);

    const { item, button, caption, path: corners } = readingAction('focus');
    bar.insertBefore(item, link ? link.parentElement : null);
    const outline = articleOutline(article, item);
    outline.collect();
    bar.classList.add('aurora-actions');
    bar.parentElement.classList.add('aurora-action-bar');
    button.addEventListener('click', function () {
      setReadingFocus(!document.body.classList.contains('aurora-focus'));
    });

    const { name, syncManage, release } = footerNames(bar, row, labels);

    // Cache natural widths per article. Dragging the splitter only compares the
    // observed width with these thresholds, never alternating writes and reads.
    let actions, thresholds, repeatedDate;
    const date = bar.querySelector(':scope > .date');
    function fit(width) {
      if (!width || !bar.isConnected) return;
      if (!thresholds) {
        const headerDate = content && content.querySelector(':scope > header .subtitle .date');
        repeatedDate = !!(headerDate && headerDate.offsetWidth && headerDate.textContent.trim() &&
          getComputedStyle(headerDate).visibility === 'visible');
        const style = getComputedStyle(bar);
        const gap = parseFloat(style.columnGap);
        const iconWidth = parseFloat(style.getPropertyValue('--action-size'));
        thresholds = [0, 0, 0, 0];
        for (const li of bar.children) {
          const w = li.getBoundingClientRect().width;
          if (!w) continue;
          const action = actions.get(li);
          for (let i = 0; i < thresholds.length; i++) {
            if (i && li === date && repeatedDate) continue;
            if (thresholds[i]) thresholds[i] += gap;
            thresholds[i] += action && i >= action.level ? iconWidth : w;
          }
        }
      }
      const index = thresholds.findIndex(w => width >= w + 12);
      const density = index < 0 ? 4 : index;
      if (bar.dataset.auroraDensity === String(density)) return;
      bar.dataset.auroraDensity = String(density);
      bar.classList.toggle('aurora-no-date', !date || (repeatedDate && density > 0));
      for (const { control, level } of actions.values()) {
        control.classList.toggle('aurora-compact', density >= level);
      }
      if (openDropdownWrapper()) syncOpenDropdownPosition();
    }

    function refresh() {
      const on = document.body.classList.contains('aurora-focus');
      button.setAttribute('aria-pressed', String(on));
      caption.textContent = labels[on ? 1 : 0];
      name(button, labels[on ? 3 : 2]);
      corners.setAttribute('d', on
        ? 'M3 7h4V3m6 0v4h4M3 13h4v4m6 0v-4h4'
        : 'M3 8V3h5m4 0h5v5M3 12v5h5m4 0h5v-5');
      bar.classList.remove('aurora-no-date');
      delete bar.dataset.auroraDensity;
      actions = new Map();
      for (const li of bar.children) {
        const control = li.querySelector(':scope > a, :scope > .dropdown > .dropdown-toggle, :scope > .aurora-reading-toggle');
        if (!control) continue;
        control.classList.remove('aurora-compact');
        if (li.classList.contains('mark-previous-as-read')) {
          // This extension replaces the link's contents with a count, then
          // restores them. Follow only this link, never the article subtree.
          changes.observe(control, { childList: true });
          name(control, control.textContent.trim());
        } else if (li.matches('.manage, .labels, .tags, .share, .link')) {
          name(control);
        } else if (control !== button && control !== outline.button) continue;
        if (!control.title || !control.querySelector(':scope > img.icon, :scope > svg')) continue;
        const level = control === button || control === outline.button || control === link ? 4 :
          li.matches('.labels, .tags, .share') ? 2 : 3;
        actions.set(li, { control, level });
      }
      syncManage();
      thresholds = null;
      fit(bar.clientWidth);
    }

    const changes = new MutationObserver(function (records) {
      if (!row.matches('.current.active')) return syncReadingActions();
      if (records.some(r => r.target === content)) progress.sync();
      if (records.some(r => r.type === 'childList' && r.target !== content)) refresh();
      else syncManage();
    });
    // Some extensions replace .text before streaming into the new node.
    // Watch only its parent, never mutations inside the body of the article.
    if (content) changes.observe(content, { childList: true });
    changes.observe(row, { attributes: true, attributeFilter: ['class'] });
    changes.observe(bar, { childList: true });
    // Wrapping can change the bar's height. Keep writes outside the observer
    // delivery and ignore height-only notifications.
    let frame = 0;
    let lastWidth = 0;
    const resize = new ResizeObserver(function (entries) {
      const width = entries[0].contentRect.width;
      if (width === lastWidth) return;
      lastWidth = width;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fit(width));
    });
    resize.observe(bar);
    refresh();
    const progress = mountReadingProgress(article, bar.parentElement, outline);
    progress.sync(true);

    function remove() {
      changes.disconnect();
      progress.remove();
      resize.disconnect();
      cancelAnimationFrame(frame);
      release();
      item.remove();
      original.remove();
      if (bar.contains(adjustedDropdownMenu)) resetAdjustedDropdownPosition();
      bar.classList.remove('aurora-actions', 'aurora-no-date');
      if (bar.parentElement) bar.parentElement.classList.remove('aurora-action-bar');
      delete bar.dataset.auroraDensity;
    }
    return { article, refresh, remove, closeOutline: outline.close, sync: progress.sync };
  }

  function syncReadingActions() {
    const article = typeof ResizeObserver === 'function' && typeof MutationObserver === 'function' &&
      readingDesktop.matches && isZeroClone3PaneContext() &&
      document.querySelector('#stream .flux.current.active > article.flux_content');
    if (reading && reading.article === article) {
      reading.sync();
      return;
    }
    if (reading) reading.remove();
    syncPhoneActions();
    const bar = article && article.querySelector(':scope > footer > ul.horizontal-list.bottom');
    reading = bar ? mountReadingActions(article, bar) : null;
    if (!reading && document.body.classList.contains('aurora-focus')) {
      document.body.classList.remove('aurora-focus');
      scheduleSyncSplitterAria();
    }
  }

  // FreshRSS can re-dispatch this event to enhance an already open article.
  document.addEventListener('freshrss:openArticle', function (ev) {
    closeLightbox(true);
    const content = ev.target && ev.target.querySelector && ev.target.querySelector('article.flux_content');
    if (!content) return;
    enhanceArticleContent(content);
    if (!reading || reading.article !== content) content.scrollTop = 0;
    syncReadingActions();

    if (!readingDesktop.matches || !isZeroClone3PaneContext()) return;
    const ae = document.activeElement;
    if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;

    focusArticle(content);
  });

  document.addEventListener('freshrss:load-more', enhanceVisibleStreamContent);
  document.addEventListener('freshrss:load-more', syncPhoneActions);

  // FreshRSS owns the current row, expansion, read state and previous/next
  // navigation. Remember only the screen position of a tap in this document.
  function initMobileReturn(phone, toolbar, resetScroll) {
    const stream = document.querySelector('body.normal main#stream');
    const nav = document.getElementById('nav_entries');
    const up = nav && nav.querySelector('.up');
    if (!stream || !up || document.getElementById('threepanesviewcontainer')) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'aurora-back-list';
    const lang = getDocLang();
    button.textContent = isZhHantLang(lang) ? '清單' : lang.startsWith('zh') ? '列表' : 'List';
    button.setAttribute('aria-label', isZhHantLang(lang) ? '返回清單' : lang.startsWith('zh') ? '返回列表' : 'Back to list');
    nav.addEventListener('keydown', function (ev) {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
      if (ev.target.closest('button') && (ev.key === ' ' || ev.key === 'Enter')) ev.stopPropagation();
    });
    up.before(button);

    const header = document.querySelector('header.header');
    const inset = () => (header ? header.offsetHeight : 0) + toolbar.offsetHeight;
    let origin = null;
    stream.addEventListener('click', function (ev) {
      if (!phone.matches || !stream.classList.contains('hide_posts')) return;
      // Mouseup on a headline dispatches a click on its parent before the
      // browser's own click. Only the first, still folded row is relevant.
      const row = ev.target.closest('.flux:not(.active) > .flux_header');
      if (row) origin = { id: row.parentElement.dataset.entry, top: row.getBoundingClientRect().top };
    }, true);

    stream.addEventListener('freshrss:openArticle', function (ev) {
      const row = ev.target;
      if (!phone.matches || !row.matches('#stream.hide_posts > .flux.current.active')) return;
      const top = row.getBoundingClientRect().top;
      // FreshRSS subtracts the secondary bar alone. When that leaves a
      // clipped duplicate headline, align the actual article below both bars.
      // Respect non-sticky rows and re-enhancement during reading.
      const edge = inset();
      if (top < 0 || top >= edge) return;
      const article = row.querySelector(':scope > article.flux_content');
      if (!article) return;
      window.scrollBy(0, article.getBoundingClientRect().top - edge);
      resetScroll();
    });

    button.addEventListener('click', function () {
      const row = stream.querySelector(':scope > .flux.current.active');
      const heading = row && row.querySelector(':scope > .flux_header');
      if (!heading || !phone.matches || !stream.classList.contains('hide_posts')) return;
      heading.click();
      if (!row.isConnected || row.classList.contains('active')) return;
      const title = heading.querySelector('a.title');
      if (title) title.focus({ preventScroll: true });
      const lower = nav.getBoundingClientRect().top - heading.offsetHeight;
      const preferred = origin && origin.id === row.dataset.entry ? origin.top : inset();
      window.scrollBy(0, heading.getBoundingClientRect().top - Math.max(inset(), Math.min(lower, preferred)));
      origin = null;
    });
  }

  // Mobile (<=840px) secondary toolbar (nav.nav_menu) scroll-away while reading downward;
  // immediately reveals on upward scroll (including single-frame wheel/flick), top-of-page,
  // open dropdown/drawer, or focus inside nav.
  function initMobileToolbarScrollAway() {
    const nav = document.querySelector('#global > nav.nav_menu, body > nav.nav_menu');
    if (!nav) return;

    const HIDDEN_CLS = 'aurora-mobile-nav-hidden';
    const mobileMq = window.matchMedia('(max-width: 840px)');
    let lastY = Math.max(0, window.scrollY || 0);
    let anchorY = lastY;
    let lastDir = 0;
    let scrollRaf = 0;

    function revealNav() {
      document.documentElement.classList.remove(HIDDEN_CLS);
    }

    initMobileReturn(mobileMq, nav, function () {
      revealNav();
      lastY = anchorY = Math.max(0, window.scrollY);
      lastDir = 0;
    });

    function updateMobileNav() {
      scrollRaf = 0;
      if (!mobileMq.matches) {
        revealNav();
        return;
      }
      const y = Math.max(0, window.scrollY || 0);
      if (
        y <= 48 ||
        openDropdownWrapper() ||
        nav.contains(document.activeElement) ||
        document.querySelector('.aside.visible')
      ) {
        revealNav();
        lastY = y;
        anchorY = y;
        lastDir = 0;
        return;
      }

      const prevY = lastY;
      const delta = y - prevY;
      lastY = y;
      if (delta > 0) {
        if (lastDir !== 1) {
          lastDir = 1;
          anchorY = prevY;
        }
        if (y - anchorY >= 16 && y > 72) {
          document.documentElement.classList.add(HIDDEN_CLS);
        }
      } else if (delta < 0) {
        if (lastDir !== -1) {
          lastDir = -1;
          anchorY = prevY;
        }
        if (anchorY - y >= 10) {
          revealNav();
        }
      }
    }

    window.addEventListener('scroll', function () {
      if (!mobileMq.matches) return;
      if (!scrollRaf) {
        scrollRaf = window.requestAnimationFrame(updateMobileNav);
      }
    }, { passive: true });

    nav.addEventListener('focusin', revealNav);
    window.addEventListener('hashchange', function () {
      const wrapper = openDropdownWrapper();
      if (wrapper) revealNav();
      if (mobileMq.matches && wrapper && wrapper.id === 'dropdown-search-wrapper') {
        const search = wrapper.querySelector('input[type="search"]');
        if (search) search.focus({ preventScroll: true });
      }
    });
    window.addEventListener('resize', function () {
      if (!mobileMq.matches) revealNav();
    });
  }

  function openDropdownWrapper() {
    const h = location.hash;
    if (!h || h.length < 2) return null;
    const target = document.getElementById(h.slice(1));
    if (!target || !target.classList.contains('dropdown-target')) return null;
    return target.closest('.dropdown');
  }

  let adjustedDropdownMenu = null;

  function resetAdjustedDropdownPosition() {
    if (!adjustedDropdownMenu) return;
    adjustedDropdownMenu.classList.remove('arrow-bottom', 'aurora-align-end');
    adjustedDropdownMenu.style.maxHeight = '';
    if (adjustedDropdownMenu.closest('.aurora-actions')) adjustedDropdownMenu.style.maxWidth = '';
    adjustedDropdownMenu.style.left = '';
    adjustedDropdownMenu.style.right = '';
    adjustedDropdownMenu = null;
  }

  function getDropdownClipBounds(wrapper) {
    let left = 8;
    let right = window.innerWidth - 8;
    let top = 54;
    let bottom = window.innerHeight - 12;
    const scroller = wrapper.closest('article.flux_content, #panel');
    if (scroller) {
      const st = getComputedStyle(scroller);
      const r = scroller.getBoundingClientRect();
      if (st.overflowX !== 'visible' && r.width > 0) {
        left = Math.max(left, r.left + 8);
        right = Math.min(right, r.right - 8);
      }
      if (st.overflowY !== 'visible' && r.height > 0) {
        top = Math.max(top, r.top + 8);
        bottom = Math.min(bottom, r.bottom - 8);
      }
    }
    return { left, right, top, bottom };
  }

  // Keep open :target dropdowns inside their clipping container and viewport:
  // 1) In-article `.tags` overflow menus clamp horizontally (left/right inside
  //    article.flux_content / #panel / viewport) and flip vertically when near bottom.
  // 2) Static-flow article footer dropdowns flip upward when opened near viewport bottom.
  function syncOpenDropdownPosition() {
    resetAdjustedDropdownPosition();
    const wrapper = openDropdownWrapper();
    if (!wrapper) return;
    if (reading) reading.closeOutline(false);
    const menu = wrapper.querySelector(':scope > .dropdown-menu');
    if (!menu) return;

    if (readingDesktop.matches && wrapper.closest('.aurora-actions')) {
      const bounds = getDropdownClipBounds(wrapper);
      const toggle = wrapper.getBoundingClientRect();
      menu.style.maxWidth = Math.floor(bounds.right - bounds.left) + 'px';
      // The footer menu opens 6px above its toggle, inside the article.
      menu.style.maxHeight = Math.max(0, Math.floor(toggle.top - bounds.top - 6)) + 'px';
      const left = Math.max(bounds.left, Math.min(toggle.left, bounds.right - menu.offsetWidth));
      menu.style.left = Math.floor(left - toggle.left) + 'px';
      menu.style.right = 'auto';
      adjustedDropdownMenu = menu;
      return;
    }

    const inArticleTags = !!wrapper.closest('article.flux_content > .content .list-tags');
    if (inArticleTags) {
      const bounds = getDropdownClipBounds(wrapper);
      const toggleRect = wrapper.getBoundingClientRect();
      let menuRect = menu.getBoundingClientRect();
      if (menuRect.width <= 0 && menuRect.height <= 0) return;

      // Horizontal: start-aligned by default; flip to end-aligned if overflowing,
      // and pixel-clamp within clip bounds if neither edge fits on narrow panes.
      if (menuRect.right > bounds.right || menuRect.left < bounds.left) {
        menu.classList.add('aurora-align-end');
        menuRect = menu.getBoundingClientRect();
        if (menuRect.left < bounds.left || menuRect.right > bounds.right) {
          menu.classList.remove('aurora-align-end');
          const menuW = menuRect.width;
          const availW = Math.max(120, bounds.right - bounds.left);
          const clampedLeft = Math.max(bounds.left, Math.min(bounds.right - Math.min(menuW, availW), toggleRect.left));
          menu.style.left = Math.round(clampedLeft - toggleRect.left) + 'px';
          menu.style.right = 'auto';
        }
      }

      // Vertical: flip upward if below space is too tight and above has more room.
      const menuH = menu.offsetHeight;
      const spaceBelow = Math.floor(bounds.bottom - toggleRect.bottom - 4);
      const spaceAbove = Math.floor(toggleRect.top - bounds.top - 4);
      if (menuH > 0 && spaceBelow < menuH && spaceAbove > spaceBelow) {
        menu.classList.add('arrow-bottom');
        if (spaceAbove < menuH) {
          menu.style.maxHeight = Math.max(120, Math.min(320, spaceAbove)) + 'px';
        }
      } else if (menuH > 0 && spaceBelow < menuH) {
        menu.style.maxHeight = Math.max(120, Math.min(320, spaceBelow)) + 'px';
      }
      adjustedDropdownMenu = menu;
      return;
    }

    if (!readingDesktop.matches) return;
    const panel = wrapper.closest('body.global #panel');
    if (!panel && (!document.body.classList.contains('normal') || document.getElementById('threepanesviewcontainer') || isZeroClone3PaneContext())) {
      return;
    }
    const footer = wrapper.closest(':is(main#stream, #panel) .flux > article.flux_content > footer');
    if (!footer || getComputedStyle(footer).position !== 'static') return;

    const toggleRect = wrapper.getBoundingClientRect();
    const menuH = menu.offsetHeight;
    if (menuH <= 0) return;

    // Dynamic AJAX menus (e.g. "My labels") open with a short placeholder (~51px)
    // before items stream in; reserve their scrollable ceiling (~360px) up front so
    // side selection and viewport maxHeight bound the populated menu on first open.
    const isDynamic = !!(wrapper.closest('li.item.labels') || menu.querySelector('.dropdown-menu-scrollable'));
    const effectiveH = isDynamic ? Math.max(menuH, 360) : menuH;
    const bounds = panel && panel.getBoundingClientRect();
    const bottom = bounds ? bounds.bottom - 8 : window.innerHeight - 12;
    const top = bounds ? bounds.top + 8 : 54;
    const spaceBelow = Math.floor(bottom - toggleRect.bottom - 6);
    const spaceAbove = Math.floor(toggleRect.top - top - 6);
    if (spaceBelow < effectiveH && spaceAbove > spaceBelow) {
      menu.classList.add('arrow-bottom');
      if (spaceAbove < effectiveH) {
        menu.style.maxHeight = Math.max(0, Math.min(480, spaceAbove)) + 'px';
      }
    } else if (spaceBelow < effectiveH) {
      menu.style.maxHeight = Math.max(0, Math.min(480, spaceBelow)) + 'px';
    }
    adjustedDropdownMenu = menu;
  }

  window.addEventListener('hashchange', syncOpenDropdownPosition);
  window.addEventListener('resize', syncOpenDropdownPosition);
  syncOpenDropdownPosition();

  // Re-click active dropdown toggle closes it
  document.addEventListener('click', function (ev) {
    const wrapper = openDropdownWrapper();
    if (!wrapper) return;
    const toggle = ev.target.closest('a.dropdown-toggle');
    if (toggle && wrapper.contains(toggle)) {
      ev.preventDefault();
      ev.stopPropagation();
      location.hash = '#close';
    }
  }, true);

  // Unified modal/overlay keyboard capture hierarchy:
  //   1. Image Lightbox (#aurora-lightbox) traps Tab, blocks background shortcuts, and closes first on Escape
  //   2. Close the contents list or native :target dropdown before leaving focus.
  //   3. Global #panel closes last via FreshRSS global_view.js bubble listener
  document.addEventListener('keydown', function (ev) {
    if (isLightboxOpen()) {
      const { stage, caption, close, prev, next } = lightbox;
      const focused = document.activeElement;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        closeLightbox();
        return;
      }
      if (ev.key === 'Tab') {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        const controls = [close];
        if (!prev.disabled) controls.push(prev);
        if (caption.scrollHeight > caption.clientHeight) controls.push(caption);
        if (!next.disabled) controls.push(next);
        const current = controls.indexOf(focused);
        const index = current < 0 ? 0 : (current + (ev.shiftKey ? -1 : 1) + controls.length) % controls.length;
        controls[index].focus({ preventScroll: true });
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey || /^F\d+$/.test(ev.key)) return;
      ev.stopImmediatePropagation();
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        moveLightbox((ev.key === 'ArrowRight' ? 1 : -1) * lightboxDirection());
      } else if ((ev.key === ' ' || ev.key === 'Enter') && [close, prev, next].includes(focused)) {
        ev.preventDefault();
        if (!ev.repeat) focused.click();
      } else {
        const scroller = focused === caption ? caption : stage;
        const page = Math.max(1, scroller.clientHeight - 40);
        const steps = { ArrowUp: -48, ArrowDown: 48, PageUp: -page, PageDown: page,
          Home: -scroller.scrollHeight, End: scroller.scrollHeight };
        if (typeof steps[ev.key] === 'number') {
          ev.preventDefault();
          scroller.scrollTop += steps[ev.key];
        }
      }
      return;
    }

    if (ev.key !== 'Escape') return;
    if (reading && reading.closeOutline(true)) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    } else if (openDropdownWrapper()) {
      ev.stopImmediatePropagation();
      location.hash = '#close';
    } else if (reading && document.body.classList.contains('aurora-focus') &&
               !ev.target.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) {
      ev.stopImmediatePropagation();
      setReadingFocus(false);
    }
  }, true);

  function mobileMoreLabels() {
    const lang = getDocLang();
    if (isZhHantLang(lang)) {
      return {
        more: '更多操作',
        views: '檢視模式',
        tools: '篩選與排序',
        readMore: '更多標記已讀選項',
        sort: '排序方式',
        queries: '我的查詢',
        nonStarred: '未收藏文章',
      };
    }
    if (lang.startsWith('zh')) {
      return {
        more: '更多操作',
        views: '视图模式',
        tools: '筛选与排序',
        readMore: '更多标记已读选项',
        sort: '排序方式',
        queries: '我的查询',
        nonStarred: '未收藏文章',
      };
    }
    return {
      more: 'More actions',
      views: 'View mode',
      tools: 'Filter & sort',
      readMore: 'More mark-read options',
      sort: 'Sort order',
      queries: 'User queries',
      nonStarred: 'Non-starred articles',
    };
  }

  // Inject mobile-only [⋯] native :target overflow dropdown inside primary nav.nav_menu so
  // <=840px stays a clean 8-icon single row while keeping every FreshRSS view/sort/query/read
  // option 1 tap away without moving native DOM nodes out of their host containers.
  function initMobileToolbarOverflow() {
    const nav = document.querySelector('#global > nav.nav_menu:not(.nav_mobile), body > nav.nav_menu:not(.nav_mobile)');
    if (!nav || document.getElementById('aurora-mobile-more-wrap')) return;

    const viewsBox = nav.querySelector('#nav_menu_views');
    const nonStarred = nav.querySelector('#toggle-non-starred');
    const readDrop = nav.querySelector('#nav_menu_read');
    const sortDrop = nav.querySelector('#nav_menu_sort .dropdown');
    const queriesDrop = nav.querySelector('#nav_menu_queries');
    if (!viewsBox && !nonStarred && !readDrop && !sortDrop && !queriesDrop) return;

    const readAllBtn = nav.querySelector('.mark-read-menu .read_all.btn');
    if (readAllBtn && !readAllBtn.getAttribute('title')) {
      const txt = (readAllBtn.textContent || '').trim();
      if (txt) readAllBtn.setAttribute('title', txt);
    }

    const labels = mobileMoreLabels();
    const wrap = document.createElement('div');
    wrap.id = 'aurora-mobile-more-wrap';
    wrap.className = 'dropdown only-mobile';

    const target = document.createElement('div');
    target.id = 'dropdown-aurora-more';
    target.className = 'dropdown-target';

    const toggle = document.createElement('a');
    toggle.id = 'toggle-aurora-more';
    toggle.className = 'dropdown-toggle btn';
    toggle.href = '#dropdown-aurora-more';
    toggle.setAttribute('title', labels.more);
    toggle.setAttribute('aria-label', labels.more);

    const menu = document.createElement('ul');
    menu.className = 'dropdown-menu';

    const addHeader = function (text) {
      const li = document.createElement('li');
      li.className = 'dropdown-header';
      li.textContent = text;
      menu.appendChild(li);
    };

    const addLinkItem = function (href, text, opts) {
      const li = document.createElement('li');
      li.className = 'item' + (opts && opts.separator ? ' separator' : '');
      const a = document.createElement('a');
      a.href = href;
      if (opts && opts.active) a.className = 'active';
      const span = document.createElement('span');
      span.textContent = text;
      a.appendChild(span);
      if (opts && opts.chevron) {
        const ch = document.createElement('span');
        ch.className = 'aurora-more-chevron';
        ch.setAttribute('aria-hidden', 'true');
        ch.textContent = '›';
        a.appendChild(ch);
      } else if (opts && opts.active) {
        const ck = document.createElement('span');
        ck.setAttribute('aria-hidden', 'true');
        ck.textContent = '✓';
        a.appendChild(ck);
      }
      li.appendChild(a);
      menu.appendChild(li);
    };

    const viewLinks = viewsBox ? viewsBox.querySelectorAll('a[href]') : [];
    if (viewLinks.length) {
      addHeader(labels.views);
      for (let i = 0; i < viewLinks.length; i++) {
        const v = viewLinks[i];
        const txt = (v.getAttribute('title') || v.textContent || '').trim();
        if (!txt) continue;
        addLinkItem(v.getAttribute('href'), txt, { active: v.classList.contains('active') });
      }
    }

    const hasTools = !!(nonStarred || sortDrop || readDrop || queriesDrop);
    if (hasTools) {
      addHeader(labels.tools);
      if (readDrop && readDrop.querySelector('#dropdown-read')) {
        addLinkItem('#dropdown-read', labels.readMore, { chevron: true });
      }
      if (sortDrop && sortDrop.querySelector('#dropdown-sort')) {
        const sortToggle = sortDrop.querySelector('.dropdown-toggle');
        const rawSort = (sortToggle && sortToggle.getAttribute('title') || '').trim();
        const useLocalizedSort = !rawSort || (getDocLang().startsWith('zh') && !/[\u4e00-\u9fff]/.test(rawSort));
        addLinkItem('#dropdown-sort', useLocalizedSort ? labels.sort : rawSort, { chevron: true });
      }
      if (queriesDrop && queriesDrop.querySelector('#dropdown-query')) {
        const qToggle = queriesDrop.querySelector('.dropdown-toggle');
        const txt = (qToggle && qToggle.getAttribute('title')) || labels.queries;
        addLinkItem('#dropdown-query', txt, { chevron: true });
      }
      if (nonStarred && nonStarred.getAttribute('href')) {
        const txt = (nonStarred.getAttribute('title') || labels.nonStarred).trim();
        addLinkItem(nonStarred.getAttribute('href'), txt, {
          active: nonStarred.classList.contains('active'),
        });
      }
    }

    const close = document.createElement('a');
    close.className = 'dropdown-close';
    close.href = '#close';
    close.textContent = '×';

    wrap.appendChild(target);
    wrap.appendChild(toggle);
    wrap.appendChild(menu);
    wrap.appendChild(close);
    nav.appendChild(wrap);
  }

  // Sync `.aurora-dropdown-open` onto open :target dropdown ancestors on hashchange
  // so hot desktop hover paths in #stream and #aside_feed stay 100% free of :has() selectors.
  // Row backgrounds highlight instantaneously via native CSS :hover (zero 1-frame lag,
  // zero main-thread layout), while clickable right-edge row actions and sidebar gears
  // activate after a brief 45ms hover-intent (.aurora-row-actions / .aurora-feed-actions).
  function initDesktopHoverIntentAndDropdownSync() {
    const openEls = [];
    const syncTargetDropdownParents = function () {
      for (let i = 0; i < openEls.length; i++) {
        openEls[i].classList.remove('aurora-dropdown-open');
      }
      openEls.length = 0;
      const hash = window.location.hash;
      if (!hash || hash.length < 2) return;
      let id = hash.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch (_) {}
      const target = document.getElementById(id);
      if (!target || !target.classList.contains('dropdown-target')) return;
      const selectors = [
        'li.item.labels, li.item.share',
        'ul.flux_header',
        '.flux',
        'li.item.feed',
        'ul.tree-folder-items',
        '#aside_feed',
      ];
      for (let i = 0; i < selectors.length; i++) {
        const el = target.closest(selectors[i]);
        if (el && !el.classList.contains('aurora-dropdown-open')) {
          el.classList.add('aurora-dropdown-open');
          openEls.push(el);
        }
      }
    };

    syncTargetDropdownParents();
    window.addEventListener('hashchange', syncTargetDropdownParents);
    document.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('a.dropdown-toggle, a.dropdown-close')) {
        window.setTimeout(syncTargetDropdownParents, 0);
      }
    });

    const desktopFineMq = window.matchMedia('(min-width: 841px) and (hover: hover) and (pointer: fine)');
    const INTENT_MS = 45;
    const SCROLL_IDLE_MS = 60;

    let activeHeader = null;
    let pendingHeader = null;
    let rowIntentTimer = 0;

    let activeAsideItem = null;
    let pendingAsideItem = null;
    let asideIntentTimer = 0;

    const clearRowActions = function () {
      if (rowIntentTimer) {
        window.clearTimeout(rowIntentTimer);
        rowIntentTimer = 0;
      }
      pendingHeader = null;
      if (activeHeader) {
        activeHeader.classList.remove('aurora-row-actions');
        activeHeader = null;
      }
    };

    const clearAsideActions = function () {
      if (asideIntentTimer) {
        window.clearTimeout(asideIntentTimer);
        asideIntentTimer = 0;
      }
      pendingAsideItem = null;
      if (activeAsideItem) {
        activeAsideItem.classList.remove('aurora-feed-actions');
        activeAsideItem = null;
      }
    };

    const clearAllHover = function () {
      clearRowActions();
      clearAsideActions();
    };

    const activateRow = function (header) {
      if (activeHeader === header) return;
      if (activeHeader) activeHeader.classList.remove('aurora-row-actions');
      activeHeader = header;
      activeHeader.classList.add('aurora-row-actions');
    };

    const activateAsideItem = function (item) {
      if (activeAsideItem === item) return;
      if (activeAsideItem) activeAsideItem.classList.remove('aurora-feed-actions');
      activeAsideItem = item;
      activeAsideItem.classList.add('aurora-feed-actions');
    };

    let isScrolling = false;
    let scrollIdleTimer = 0;
    let lastClientX = -1;
    let lastClientY = -1;
    const markScrollIdle = function () {
      scrollIdleTimer = 0;
      isScrolling = false;
      if (!desktopFineMq.matches) return;
      const hoveredHeader = document.querySelector('#stream .flux > ul.flux_header:hover, #panel .flux > ul.flux_header:hover');
      if (hoveredHeader) {
        activateRow(hoveredHeader);
        return;
      }
      const hoveredAside = document.querySelector('#aside_feed li.item.feed:hover');
      if (hoveredAside) {
        activateAsideItem(hoveredAside);
      }
    };

    document.addEventListener('pointerover', function (ev) {
      if (ev.pointerType === 'touch' || !desktopFineMq.matches) return;
      if (isScrolling) {
        if (Math.abs(ev.clientX - lastClientX) < 3 && Math.abs(ev.clientY - lastClientY) < 3) {
          return;
        }
        isScrolling = false;
        if (scrollIdleTimer) {
          window.clearTimeout(scrollIdleTimer);
          scrollIdleTimer = 0;
        }
      }
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      const t = ev.target;
      if (!t || !t.closest) return;

      const header = t.closest('#stream .flux > ul.flux_header, #panel .flux > ul.flux_header');
      if (header) {
        if (activeAsideItem || pendingAsideItem) clearAsideActions();
        if (header === activeHeader || header === pendingHeader) return;
        if (activeHeader) {
          activeHeader.classList.remove('aurora-row-actions');
          activeHeader = null;
        }
        if (rowIntentTimer) window.clearTimeout(rowIntentTimer);
        pendingHeader = header;
        rowIntentTimer = window.setTimeout(function () {
          rowIntentTimer = 0;
          if (pendingHeader === header && header.isConnected && desktopFineMq.matches) {
            activateRow(header);
          }
        }, INTENT_MS);
        return;
      }

      if (activeHeader || pendingHeader) clearRowActions();

      const asideItem = t.closest('#aside_feed li.item.feed');
      if (asideItem) {
        if (asideItem === activeAsideItem || asideItem === pendingAsideItem) return;
        if (activeAsideItem) {
          activeAsideItem.classList.remove('aurora-feed-actions');
          activeAsideItem = null;
        }
        if (asideIntentTimer) window.clearTimeout(asideIntentTimer);
        pendingAsideItem = asideItem;
        asideIntentTimer = window.setTimeout(function () {
          asideIntentTimer = 0;
          if (pendingAsideItem === asideItem && asideItem.isConnected && desktopFineMq.matches) {
            activateAsideItem(asideItem);
          }
        }, INTENT_MS);
        return;
      }

      if (activeAsideItem || pendingAsideItem) clearAsideActions();
    });

    document.documentElement.addEventListener('pointerleave', clearAllHover);
    window.addEventListener('blur', clearAllHover);
    window.addEventListener('scroll', function (ev) {
      // Scrolling the fixed reader (or a nested code block) cannot move
      // the list or sidebar under a stationary pointer.
      if (desktopFineMq.matches && reading && ev.target instanceof Element &&
          reading.article.contains(ev.target)) return;
      // Keep clearing stale hover state when crossing into touch layouts.
      isScrolling = desktopFineMq.matches;
      if (scrollIdleTimer) window.clearTimeout(scrollIdleTimer);
      scrollIdleTimer = isScrolling ? window.setTimeout(markScrollIdle, SCROLL_IDLE_MS) : 0;
      if (activeHeader || pendingHeader) clearRowActions();
      if (activeAsideItem || pendingAsideItem) clearAsideActions();
    }, { passive: true, capture: true });
  }

  function boot() {
    initRootLayoutAndEmptyPrompt();
    syncReadingActions();
    readingDesktop.addEventListener('change', syncReadingActions);
    initSplitter();
    initMobileToolbarOverflow();
    initRelativeTime();
    enhanceVisibleStreamContent();
    initImageLightbox();
    initGlobalPanelAccessibility();
    initMobileToolbarScrollAway();
    initDesktopHoverIntentAndDropdownSync();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
