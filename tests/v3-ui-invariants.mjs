/**
 * Aurora v3 — Reusable Playwright Visual & Geometric Invariant Assertions.
 * Shared across Batch 1–5 verification scripts so interactive state collisions
 * (hover overlays vs pseudo-element dots) and micro-alignment drifts (inline-flex
 * descender struts) are caught automatically before human screenshot review.
 */

export async function checkGlobalPanelTags(page, check, engine) {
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
  check(`${engine}: Global panel keeps all 13 footer tags reachable within its own bounds`,
    reach.count === 13 && reach.first && reach.last && reach.scroll > 0 && reach.inside, JSON.stringify(reach));
  await page.setViewportSize({ width: 1440, height: 900 });
}

export async function checkRowShareBackdrop(page, check, engine) {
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
  check(`${engine}: a desktop share backdrop intercepts clicks over the reading pane, splitter and toolbar`, coversReading);
  await page.keyboard.press('Escape');
  await deskShare.locator('.dropdown-menu').waitFor({ state: 'hidden' });
}

/** Exercise the default pane widths, independently of saved splitter tests. */
export async function checkReaderContinuity(page) {
  const original = page.viewportSize();
  const samples = [];
  try {
    for (const width of [1139, 1140, 1141, 1180, 1239, 1240, 1241]) {
      await page.setViewportSize({ width, height: original.height });
      samples.push(await page.evaluate(() => {
        const reader = document.querySelector('.flux.current.active > article.flux_content');
        const text = reader.querySelector('.text');
        return {
          width: innerWidth,
          reader: reader.getBoundingClientRect().width,
          prose: text.getBoundingClientRect().width,
          font: getComputedStyle(text).fontSize,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      }));
    }
  } finally {
    await page.setViewportSize(original);
  }
  const ok = samples.every((sample, i) => {
    const prev = samples[i - 1] || sample;
    const delta = sample.width - prev.width;
    return sample.font === '16px' && sample.overflow <= 0 && sample.prose > 400
      && ['reader', 'prose'].every((key) =>
        sample[key] >= prev[key] - 1 && sample[key] <= prev[key] + delta + 1);
  });
  return { ok, samples };
}

/** Check actual link activation. A geometry-only scroll misses FreshRSS's _blank rewrite. */
export async function checkFootnoteRoundTrip(page, text = page.locator('.flux.current.active .text')) {
  const original = page.url();
  const pages = page.context().pages().length;
  const reference = text.locator('#fnref1 a');
  const note = text.locator('#fn1 a');
  const inspect = (link) => link.evaluate((a) => {
    // A wrapped link's bounding box can have empty space at its centre.
    const lines = [...a.getClientRects()].filter(r => r.width && r.height);
    const visible = lines.length > 0 && lines.every(r =>
      a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)));
    return { top: a.getBoundingClientRect().top, visible, focused: document.activeElement === a };
  });
  const variants = [];
  const roundTrip = async (mode, ref, backlink, keyboard = false) => {
    if (keyboard) await ref.press('Enter');
    else await ref.click();
    const there = await inspect(backlink);
    if (there.focused) await page.keyboard.press('Enter');
    const here = await inspect(ref);
    variants.push({ mode, there, here });
  };

  // These links came through the sandbox's RSS parser. Even a regression
  // that opens a new tab must never contact the fixture website.
  const block = route => route.abort();
  const site = 'https://sandbox.aurora.local/**';
  const details = text.locator('details[data-sanitized-id="fn-%E6%B3%A8"]');
  const inline = text.locator('[data-sanitized-id="inline-ref"]');
  const inlineNote = inline.locator('details[data-sanitized-id="inline-note"]');
  const separateNote = text.locator('[data-sanitized-id="separate-ref"] + details[data-sanitized-id="separate-note"]');
  const multi = text.locator('[data-sanitized-id="multi-ref"]');
  const multiNote = multi.locator('details[data-sanitized-id="multi-note"]');
  let ignoredGroup, sharedReturn, emptyForward, ambiguousReturn;
  await page.context().route(site, block);
  try {
    await roundTrip('RSS nested IDs', text.locator('sup[data-sanitized-id="rss-ref"] a[data-sanitized-id="rss-link"]'),
      text.locator('[data-sanitized-id="rss-note"] a[data-sanitized-id="rss-back"]'));
    await roundTrip('RSS disclosure', text.locator('a[data-sanitized-id="ref-%E6%B3%A8"]'),
      details.locator('a'));
    await roundTrip('RSS inline note', inline.locator('sup a'), inlineNote.locator('a'), true);
    await roundTrip('RSS separate note', text.locator('[data-sanitized-id="separate-ref"] sup a'),
      separateNote.locator('a'));

    // The note IDs are on empty spans. Both return links point to the same
    // wrapper, so the second must not move keyboard focus to the first.
    const second = text.locator('[data-sanitized-id="empty-ref"] span[data-sanitized-id="empty-two"] + a');
    const emptyRef = text.locator('[data-sanitized-id="empty-ref"] sup a').last();
    await emptyRef.press('Enter');
    emptyForward = await inspect(second);
    await second.press('Enter');
    sharedReturn = await inspect(second);

    // Both citations point at this note, but only one belongs directly to
    // the outer reference. Check the actual destination of each return.
    await roundTrip('RSS shared inner reference', multi.locator('sup[data-sanitized-id="earlier-ref"] a'),
      multiNote.locator('a[href$="#earlier-ref"]'), true);
    await roundTrip('RSS shared outer reference', multi.locator('sup:not([data-sanitized-id]) a'),
      multiNote.locator('a[href$="#multi-ref"]'), true);
    // Some feeds also give each backlink its own ID. Both references now
    // name an ancestor of the backlink, but only one belongs to its target.
    const namedBack = multiNote.locator('a[href$="#multi-ref"]');
    await namedBack.evaluate(a => { a.dataset.sanitizedId = 'test-return-id'; });
    try {
      await roundTrip('RSS shared note with named backlink', multi.locator('sup:not([data-sanitized-id]) a'),
        namedBack, true);
    } finally {
      await namedBack.evaluate(a => { delete a.dataset.sanitizedId; });
    }

    // Moving the shared note outside its group makes the group a valid
    // destination even when both citation links carry their own IDs.
    await multi.evaluate(group => {
      group.querySelectorAll('sup a').forEach((link, i) => { link.id = 'shared-citation-' + i; });
      group.after(group.querySelector('details'));
    });
    const detached = text.locator('details[data-sanitized-id="multi-note"]');
    try {
      await roundTrip('RSS shared note outside both named citations', multi.locator('sup a').last(),
        detached.locator('a[href$="#multi-ref"]'), true);
      // Without the inner target both citations now have the same rank.
      await multi.locator('sup').first().evaluate(el => el.removeAttribute('data-sanitized-id'));
      const onlyBack = detached.locator('a[href$="#multi-ref"]');
      await multi.locator('sup a').last().press('Enter');
      const reached = await inspect(onlyBack);
      if (reached.focused) await page.keyboard.press('Enter');
      ambiguousReturn = reached.focused && (await inspect(onlyBack)).focused;
    } finally {
      await multi.evaluate(group => {
        group.querySelector('sup').dataset.sanitizedId = 'earlier-ref';
        group.querySelectorAll('sup a').forEach(link => link.removeAttribute('id'));
        group.append(group.nextElementSibling);
      });
    }

    // With its own reference ID, the same link now has only a group backlink.
    // The note should still open, but that broader link must not take focus.
    ignoredGroup = await inline.evaluate(group => {
      const ref = group.querySelector('sup a');
      const note = group.querySelector('details');
      note.open = false;
      ref.id = 'test-specific-ref';
      try {
        ref.focus();
        ref.click();
        return note.open && document.activeElement === ref;
      } finally {
        ref.removeAttribute('id');
      }
    });
  } finally {
    await page.context().unroute(site, block);
    for (const note of [details, inlineNote, separateNote, multiNote]) {
      await note.evaluate(el => { el.open = false; });
    }
  }

  // Some feeds encode only href, others put the literal percent escapes
  // in both IDs as well. A disclosure can itself be the destination.
  for (const mode of ['decoded', 'literal', 'collision', 'disclosure', 'shared']) {
    await reference.evaluate((a, mode) => {
      const ref = document.createElement('sup');
      const details = document.createElement('details');
      const refId = 'ref-正文';
      const noteId = 'fn-注1';
      const id = value => mode === 'literal' || mode === 'collision' ? encodeURIComponent(value) : value;
      ref.className = 'test-reference';
      ref.id = id(refId);
      ref.innerHTML = `<a href="#${encodeURIComponent(noteId)}">[2]</a>`;
      details.className = 'footnotes test-notes';
      details.innerHTML = `<summary>Notes</summary><p><a href="#${encodeURIComponent(refId)}">↩</a></p>`;
      const target = mode === 'disclosure' ? details : details.querySelector('p');
      target.id = id(noteId);
      if (mode === 'collision') {
        // An exact literal match takes priority over a different decoded ID.
        details.insertAdjacentHTML('beforeend', `<span id="${noteId}"></span><span id="${refId}"></span>`);
      }
      a.closest('sup').after(ref);
      if (mode === 'shared') {
        // A group link and a sibling reference both precede the right backlink.
        const group = document.createElement('span');
        group.id = 'ref-group';
        ref.replaceWith(group);
        group.innerHTML = `<sup id="other-ref"><a href="#${encodeURIComponent(noteId)}">[1b]</a></sup>`;
        group.append(ref);
        ref.querySelector('a').id = 'inner-ref';
        const p = details.querySelector('p');
        p.querySelector('a').id = 'inner-back';
        p.insertAdjacentHTML('afterbegin', '<a href="#ref-group">Group</a> <a href="#other-ref">↩1</a> ');
      }
      a.closest('.text').append(details);
    }, mode);
    const ref = text.locator('.test-reference a');
    const note = text.locator('.test-notes a').last();
    try {
      await roundTrip(mode, ref, note);
    } finally {
      await ref.evaluate(a => {
        a.closest('.text').querySelector('.test-notes').remove();
        (a.closest('#ref-group') || a.closest('sup')).remove();
      });
    }
  }
  await reference.click();
  const forward = await inspect(note);
  await page.keyboard.press('Enter');
  const back = await inspect(reference);
  const samePage = page.url() === original && page.context().pages().length === pages;
  const ok = samePage && ignoredGroup && ambiguousReturn && emptyForward.visible && sharedReturn.visible && sharedReturn.focused &&
    forward.visible && forward.focused && back.visible && back.focused &&
    variants.every(({ there, here }) => there.focused && there.visible && here.focused && here.visible);
  return { ok, forward, back, samePage, ignoredGroup, ambiguousReturn, emptyForward, sharedReturn, variants };
}

/** Reader renders all rows together, including the same anchor IDs in different articles. */
export async function checkReaderFootnotes(page, check, engine) {
  const rows = page.locator('body.reader #stream .flux');
  const first = rows.filter({ has: page.locator('[data-sanitized-id="rss-ref"]') });
  const original = await first.getAttribute('data-link');
  const trip = await checkFootnoteRoundTrip(page, first.locator('article.flux_content .text'));
  check(`${engine}: Reader keeps parsed footnotes and keyboard focus in the same article`,
    original === 'https://sandbox.aurora.local/articles/001' && trip.ok, JSON.stringify({ original, trip }));

  for (const [format, id] of [['RSS', '010'], ['Atom', '016']]) {
    const url = `https://sandbox.aurora.local/articles/${id}?p=1&id=42`;
    const result = await page.locator(`body.reader #stream .flux[data-link="${url}"] .text`).evaluate(text => {
      // Observe Aurora's decision at window, then cancel navigation even on failure.
      function handled(link) {
        let intercepted;
        window.addEventListener('click', event => {
          intercepted = event.defaultPrevented;
          event.preventDefault();
        }, { once: true });
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return intercepted;
      }
      const links = [...text.querySelectorAll('sup a')];
      const back = text.querySelector('[data-sanitized-id="query-note"] a');
      const forward = handled(links[0]) && document.activeElement === back;
      const returned = handled(back) && document.activeElement === links[0];
      return {
        hrefs: links.map(a => a.getAttribute('href')),
        forward, returned, intercepted: links.slice(1).map(handled),
      };
    });
    // FreshRSS 1.31 expands a relative fragment exactly like a different key named "amp;id".
    const exact = url + '#query-note';
    const ambiguous = exact.replace('&', '&amp;');
    check(`${engine}: Reader ${format} query links require an exact match in both directions`,
      result.forward && result.returned && result.hrefs.length === 4 && result.hrefs[0] === exact &&
      result.hrefs[1] === ambiguous && result.hrefs[2] === ambiguous && result.hrefs[3] === exact.replace('42', '43') &&
      result.intercepted.every(value => value === false), JSON.stringify(result));
  }
}

function parsePx(val) {
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Inspects a hovered/active row to confirm that an overlay control (e.g. hover gear)
 * does NOT visually collide with any visible ::before / ::after pseudo-element on a
 * sibling/child host (e.g. unread status dot).
 */
export async function checkPseudoOverlayMutualExclusion(page, {
  rowSelector,
  pseudoHostSelector,
  overlaySelector,
  pseudo = '::after',
}) {
  return page.evaluate(({ rowSelector, pseudoHostSelector, overlaySelector, pseudo }) => {
    const row = document.querySelector(rowSelector);
    if (!row) return { ok: false, reason: `row not found: ${rowSelector}` };
    const host = row.querySelector(pseudoHostSelector);
    const overlay = row.querySelector(overlaySelector);
    if (!host || !overlay) {
      return { ok: false, reason: `missing host(${!!host}) or overlay(${!!overlay})` };
    }

    const pStyle = getComputedStyle(host, pseudo);
    const oStyle = getComputedStyle(overlay);
    const pOpacity = parseFloat(pStyle.opacity || '0');
    const oOpacity = parseFloat(oStyle.opacity || '0');
    const pContent = pStyle.content;
    const pVisible = pContent && pContent !== 'none' && pContent !== 'normal'
      && pStyle.display !== 'none' && pStyle.visibility !== 'hidden' && pOpacity > 0.05;
    const oVisible = oStyle.display !== 'none' && oStyle.visibility !== 'hidden' && oOpacity > 0.05;

    if (!oVisible) {
      return { ok: false, reason: 'overlay did not become visible on interaction', oOpacity, pOpacity };
    }
    if (!pVisible) {
      return { ok: true, pOpacity, oOpacity, collision: false };
    }

    // Both pseudo-element and overlay are simultaneously visible — compute bounding boxes
    const hostRect = host.getBoundingClientRect();
    const oRect = overlay.getBoundingClientRect();
    const pW = parseFloat(pStyle.width) || 0;
    const pH = parseFloat(pStyle.height) || 0;

    let pLeft = hostRect.left;
    let pTop = hostRect.top;
    if (pStyle.position === 'absolute') {
      const right = parseFloat(pStyle.right);
      const left = parseFloat(pStyle.left);
      const top = parseFloat(pStyle.top);
      if (Number.isFinite(right) && pStyle.right !== 'auto') {
        pLeft = hostRect.right - right - pW;
      } else if (Number.isFinite(left)) {
        pLeft = hostRect.left + left;
      }
      if (Number.isFinite(top)) {
        pTop = hostRect.top + top - (pStyle.transform !== 'none' ? pH / 2 : 0);
      }
    }

    const pRight = pLeft + pW;
    const pBottom = pTop + pH;
    const ix = Math.max(0, Math.min(pRight, oRect.right) - Math.max(pLeft, oRect.left));
    const iy = Math.max(0, Math.min(pBottom, oRect.bottom) - Math.max(pTop, oRect.top));
    const collision = ix > 0.5 && iy > 0.5;

    return {
      ok: !collision,
      collision,
      pOpacity,
      oOpacity,
      pseudoBox: { x: Math.round(pLeft), y: Math.round(pTop), w: Math.round(pW), h: Math.round(pH) },
      overlayBox: { x: Math.round(oRect.left), y: Math.round(oRect.top), w: Math.round(oRect.width), h: Math.round(oRect.height) },
    };
  }, { rowSelector, pseudoHostSelector, overlaySelector, pseudo });
}

/**
 * Verifies that all specified visible elements within a horizontal row share
 * the same vertical center line within `maxDeltaPx` (catches inline-flex descender
 * struts, mismatched line-heights, and icon baseline offsets).
 */
export async function checkRowVerticalAlignment(page, {
  rowSelector,
  childSelectors,
  maxDeltaPx = 1.5,
}) {
  return page.evaluate(({ rowSelector, childSelectors, maxDeltaPx }) => {
    const row = document.querySelector(rowSelector);
    if (!row) return { ok: false, reason: `row not found: ${rowSelector}` };

    const items = [];
    for (const sel of childSelectors) {
      const el = row.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      items.push({
        sel,
        cy: Number((r.top + r.height / 2).toFixed(2)),
        top: Number(r.top.toFixed(2)),
        h: Number(r.height.toFixed(2)),
      });
    }

    if (items.length < 2) {
      return { ok: false, reason: 'fewer than 2 visible items to compare', items };
    }

    const cys = items.map((i) => i.cy);
    const delta = Number((Math.max(...cys) - Math.min(...cys)).toFixed(2));
    return { ok: delta <= maxDeltaPx, delta, maxDeltaPx, items };
  }, { rowSelector, childSelectors, maxDeltaPx });
}

/**
 * Verifies that visible sibling interactive controls within a container never overlap
 * and that the expected controls are actually present and visible (preventing false
 * greens when selectors match 0 elements).
 */
export async function checkNoControlOverlap(page, containerSelector, itemSelector, {
  minCount = 2,
  requiredSelectors = [],
} = {}) {
  return page.evaluate(({ containerSelector, itemSelector, minCount, requiredSelectors }) => {
    const container = document.querySelector(containerSelector);
    if (!container) return { ok: false, reason: `container not found: ${containerSelector}` };
    const boxes = [...container.querySelectorAll(itemSelector)]
      .map((el) => ({ el, r: el.getBoundingClientRect(), style: getComputedStyle(el) }))
      .filter(({ r, style }) =>
        r.width > 1 && r.height > 1 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity || '1') > 0.05
      );

    // Every requiredSelector MUST match at least one element inside the measured
    // `boxes` set so a DOM wrapper change cannot pass presence while escaping
    // overlap geometry measurement.
    const measuredSet = new Set(boxes.map((b) => b.el));
    const missingRequired = [];
    for (const reqSel of requiredSelectors) {
      const found = [...container.querySelectorAll(reqSel)].some((el) => measuredSet.has(el));
      if (!found) missingRequired.push(reqSel);
    }

    if (boxes.length < minCount) {
      return {
        ok: false,
        reason: `expected at least ${minCount} visible controls, found ${boxes.length}`,
        checked: boxes.length,
        minCount,
        missingRequired,
        overlaps: [],
      };
    }

    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const ix = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
        const iy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
        if (ix > 1 && iy > 1) {
          overlaps.push({
            a: a.el.tagName + (a.el.id ? '#' + a.el.id : '.' + a.el.className),
            b: b.el.tagName + (b.el.id ? '#' + b.el.id : '.' + b.el.className),
            ix: Math.round(ix),
            iy: Math.round(iy),
          });
        }
      }
    }
    return {
      ok: overlaps.length === 0 && missingRequired.length === 0,
      checked: boxes.length,
      minCount,
      missingRequired,
      overlaps,
    };
  }, { containerSelector, itemSelector, minCount, requiredSelectors });
}

/**
 * Verifies that focusing a control (e.g. input inside a composite .stick shell)
 * produces EXACTLY ONE visual focus-ring owner (no double/inner green border
 * leaking from a global input:focus rule inside a :focus-within wrapper, while
 * ignoring static elevation drop-shadows on ancestor modals/cards).
 */
export async function checkSingleFocusRing(page, focusSelector) {
  const before = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    if (document.activeElement && el.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    const shadows = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      const s = getComputedStyle(cur);
      shadows.push({ boxShadow: s.boxShadow, outline: `${s.outlineWidth} ${s.outlineStyle}` });
      cur = cur.parentElement;
      depth++;
    }
    return shadows;
  }, focusSelector);

  if (!before) return { ok: false, reason: `element not found: ${focusSelector}` };

  await page.locator(focusSelector).first().focus();
  await page.waitForTimeout(80);

  return page.evaluate(({ sel, before }) => {
    const el = document.querySelector(sel);
    if (!el) return { ok: false, reason: `element not found: ${sel}` };
    const ringOwners = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      const s = getComputedStyle(cur);
      const prev = before[depth] || { boxShadow: 'none', outline: '0px none' };
      const curOutline = `${s.outlineWidth} ${s.outlineStyle}`;
      const shadowAdded = s.boxShadow && s.boxShadow !== 'none' && s.boxShadow !== prev.boxShadow;
      const outlineAdded = s.outlineStyle && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth || '0') > 0 && curOutline !== prev.outline;
      if (shadowAdded || outlineAdded) {
        ringOwners.push({
          tag: cur.tagName.toLowerCase(),
          id: cur.id || '',
          cls: typeof cur.className === 'string' ? cur.className : '',
          boxShadow: s.boxShadow,
          outline: outlineAdded ? curOutline : 'none',
        });
      }
      cur = cur.parentElement;
      depth++;
    }
    return { ok: ringOwners.length === 1, count: ringOwners.length, ringOwners };
  }, { sel: focusSelector, before });
}
