import { BASE } from './v3-test-helpers.mjs';
import { waitForStream } from './v3-reading-navigation.mjs';

// Even the last fraction of a pixel of the sliding drawer can change the
// measured gap between a title and its unread dot.
async function waitForOpen(control) {
  await control.waitFor();
  await control.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => {}))));
}

// A fixed sheet should intercept touches outside itself, including both
// fixed bars. An inline tag menu keeps its transparent dismissal link.
async function checkPhoneSheet(menu, check, label) {
  await waitForOpen(menu);
  const state = await menu.evaluate(el => {
    const shade = el.parentElement.querySelector(':scope > .dropdown-close');
    const rect = el.getBoundingClientRect();
    const owner = (x, y) => shade.contains(document.elementFromPoint(x, y));
    // The More button lies behind one end of the first row. Its own
    // stacking context must not intercept the sheet or the gap above it.
    const edges = [rect.left + 16, rect.right - 16].every(x =>
      el.contains(document.elementFromPoint(x, rect.top + 16)) && owner(x, rect.top - 4));
    return { fixed: getComputedStyle(el).position === 'fixed', edges,
      color: getComputedStyle(shade).backgroundColor,
      top: owner(16, 20) && owner(innerWidth - 24, 20), bottom: owner(30, innerHeight - 20), side: owner(4, innerHeight / 2),
      visible: rect.top >= 0 && rect.bottom <= innerHeight };
  });
  check(label, state.fixed && state.visible && state.top && state.bottom && state.side && state.edges &&
    state.color !== 'rgba(0, 0, 0, 0)', JSON.stringify(state));
}

// Check the edges as well as the centres. A target can be large enough
// and still steal the last few pixels of a neighbouring title or feed.
async function checkPhoneTargets(page, check, engine, size) {
  const samples = [];
  for (const width of [320, 375, 430]) {
    await size(width, 812);
    samples.push(await page.evaluate(() => {
      const nav = document.querySelector('#global > nav.nav_menu');
      const buttons = [...nav.querySelectorAll('.btn:not(.dropdown-menu .btn)')].filter(b => b.offsetWidth);
      const hit = (el, x, y) => el.contains(document.elementFromPoint(x, y));
      const gear = document.querySelector('header.header .item.configure .dropdown-toggle');
      const fits = () => {
        const area = nav.getBoundingClientRect();
        const min = Math.min(44, (innerWidth - 32) / 8, (nav.clientWidth - 26) / 8);
        return buttons.every((b, i) => {
          const r = b.getBoundingClientRect();
          return Math.abs(r.width - min) < .5 && r.height >= 40 && r.left >= area.left &&
            r.right <= area.right && (!i || r.left >= buttons[i - 1].getBoundingClientRect().right) &&
            hit(b, r.x + r.width / 2, r.y + r.height / 2);
        });
      };
      const icons = [...nav.querySelectorAll('.btn > img.icon'), ...document.querySelectorAll('#nav_entries button > img.icon')]
        .filter(el => el.offsetWidth);
      let toolbar = fits() && gear.offsetWidth >= 40 && gear.offsetHeight >= 40 &&
        icons.length >= 8 && icons.every(icon => icon.offsetWidth >= 18 && icon.offsetHeight >= 18);
      // Simulate a classic scrollbar even on overlay-scrollbar platforms.
      const width = nav.style.width;
      try {
        nav.style.width = 'calc(100vw - 16px)';
        toolbar &&= fits();
      } finally {
        nav.style.width = width;
      }
      const row = document.querySelectorAll('#stream .flux_header')[2];
      const title = row.querySelector('a.title').getBoundingClientRect();
      const source = row.querySelector('.website a');
      const star = row.querySelector('a.bookmark');
      const name = source.querySelector('.websiteName');
      const feed = source.getBoundingClientRect();
      const mark = star.getBoundingClientRect();
      const clear = (el, r) => r.top >= title.bottom - .5 && r.bottom <= row.getBoundingClientRect().bottom &&
        [r.top + 2, r.bottom - 2].every(y => hit(el, r.x + r.width / 2, y)) &&
        [r.left + 2, r.right - 2].every(x => hit(el, x, r.y + r.height / 2));
      const time = row.querySelector('time');
      const old = time.textContent, oldName = name.textContent;
      const long = [];
      try {
        name.textContent = 'A long feed name '.repeat(5);
        time.textContent = 'Wednesday, December 23, 2026 18:30:45';
        for (const dir of ['ltr', 'rtl']) {
          row.dir = dir;
          const a = source.getBoundingClientRect(), b = time.getBoundingClientRect(), c = star.getBoundingClientRect();
          // Measure capacity with overflowing text. A complete feed name can be
          // narrower than 110px on systems with different fallback fonts.
          long.push(clear(source, a) && clear(star, c) && name.clientWidth >= 110 && name.scrollWidth > name.clientWidth &&
            b.width >= 48 && time.scrollWidth > time.clientWidth && Math.abs(b.y + b.height / 2 - c.y - c.height / 2) < 1 &&
            (dir === 'ltr' ? a.right <= b.left && b.right <= c.left : a.left >= b.right && b.left >= c.right));
        }
      } finally {
        time.textContent = old;
        name.textContent = oldName;
        row.removeAttribute('dir');
      }
      return { width: innerWidth, toolbar, actions: buttons.length, bar: nav.offsetHeight,
        source: feed.height, name: name.clientWidth, full: name.scrollWidth, star: [mark.width, mark.height],
        clear: clear(source, feed) && clear(star, mark), long,
        // WebKit can reserve 6px for the scrollbar after scrolling a long story.
        row: row.offsetWidth, title: title.width, height: row.offsetHeight };
    }));
  }
  check(engine + ': eight mobile tools share a 42px bar without clipping',
    samples.every(s => s.actions === 8 && s.toolbar && s.bar === 42), JSON.stringify(samples));
  check(engine + ': source and star targets clear the full title and long dates in both directions',
    samples.every(s => s.clear && s.long.every(Boolean) && s.title >= s.row - 29 && s.height <= 94 && s.source >= 36 &&
      s.star.every(n => n >= 40) && (s.name === s.full || (s.width === 320 && s.name >= 110))), JSON.stringify(samples));

  await size(375, 812);
  await page.locator('#nav_menu_toggle_aside button').click();
  await waitForOpen(page.locator('#aside_feed.visible'));
  const drawer = await page.locator('#aside_feed').evaluate(el => {
    const toggle = el.querySelector('.tree-folder.category > a.tree-folder-title > button');
    const folder = toggle.closest('a'), title = folder.querySelector('.title');
    const items = folder.closest('.tree-folder').querySelector('.tree-folder-items');
    const link = items.querySelector('li.feed > a.item-title');
    const directions = ['ltr', 'rtl'].every(dir => {
      el.dir = dir;
      const row = folder.getBoundingClientRect(), btn = toggle.getBoundingClientRect();
      const label = title.getBoundingClientRect();
      const dot = getComputedStyle(folder, '::after');
      const rtl = dir === 'rtl';
      const edge = rtl ? row.right - 2 : row.left + 2;
      const room = rtl ? label.left - row.left : row.right - label.right;
      return toggle.contains(document.elementFromPoint(edge, btn.y + btn.height / 2)) &&
        (rtl ? label.right <= btn.left : label.left >= btn.right) &&
        dot.content !== 'none' && room >= parseFloat(dot.insetInlineEnd) + parseFloat(dot.width) &&
        parseFloat(getComputedStyle(items).paddingInlineStart) > 0 && link.getBoundingClientRect().top >= row.bottom;
    });
    el.removeAttribute('dir');
    return directions && toggle.offsetWidth >= 36 && toggle.offsetHeight >= 40 && folder.offsetHeight >= 42 &&
      link.offsetHeight >= 42 && el.querySelector('#btn-subscription').offsetHeight >= 40 &&
      el.querySelector('#btn-add').offsetWidth >= 40;
  });
  await page.locator('#aside_feed + a.close-aside').click({ position: { x: 350, y: 400 } });
  check(engine + ': drawer arrows, unread dots and feed links stay separate in both directions', drawer);
}

// Exercise real FreshRSS toggles and their read-state side effects. No DOM
// changes to the active row, article, dropdown or navigation.
export async function checkPhoneList(page, check, engine) {
  const rows = page.locator('#stream .flux_header');
  const active = page.locator('#stream .flux.current.active');
  const nav = page.locator('#nav_entries');
  const back = nav.locator('.aurora-back-list');
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  const size = async (width, height) => {
    await page.setViewportSize({ width, height });
    await settle();
  };
  await size(375, 812);
  await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
  await waitForStream(page);
  await checkPhoneTargets(page, check, engine, size);
  const hidden = await back.isHidden();
  await page.locator('#toggle-search').click();
  await settle();
  check(`${engine}: opening phone search focuses the field and exposes the full submit target`,
    await page.evaluate(() => {
      const form = document.querySelector('#dropdown-search-wrapper .stick.search');
      const button = form.querySelector('button.btn');
      return document.activeElement === form.querySelector('input[type="search"]') &&
        form.offsetHeight >= 42 && button.offsetWidth >= 42 && button.offsetHeight >= 40;
    }));
  await checkPhoneSheet(page.locator('#dropdown-search-wrapper .dropdown-menu'), check,
    engine + ': search dims the whole page and blocks both navigation bars');
  await page.keyboard.press('Escape');
  await settle();
  await page.locator('#toggle-aurora-more').click();
  const moreMenu = page.locator('#aurora-mobile-more-wrap .dropdown-menu');
  await checkPhoneSheet(moreMenu, check, engine + ': More covers both navigation bars');
  await page.mouse.click(24, page.viewportSize().height - 20);
  await moreMenu.waitFor({ state: 'hidden' });
  check(engine + ': tapping the backdrop above the previous button keeps the list in view',
    !await active.count() && await rows.first().isVisible());
  for (const target of ['sort', 'read', 'query']) {
    await page.locator('#toggle-aurora-more').click();
    await moreMenu.locator(`a[href="#dropdown-${target}"]`).click();
    const sub = page.locator(`#dropdown-${target} ~ .dropdown-menu`);
    await checkPhoneSheet(sub, check, engine + ': the ' + target + ' submenu covers More and owns its first row');
    await page.keyboard.press('Escape');
    await sub.waitFor({ state: 'hidden' });
  }
  await rows.first().locator('a.title').click();
  await back.waitFor();
  const gap = await active.evaluate(el => el.querySelector('article').getBoundingClientRect().top
    - document.querySelector('header.header').offsetHeight - document.querySelector('#global > nav.nav_menu').offsetHeight);
  check(`${engine}: the first phone story opens clear of both bars`, Math.abs(gap) <= 1, String(gap));
  await back.click();
  await settle();
  const row = rows.nth(8);
  await row.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 290));
  await settle();
  const start = await row.boundingBox();
  const title = row.locator('a.title');
  const tap = el => engine === 'Chromium' ? el.tap() : el.click();
  await tap(title);
  await back.waitFor({ timeout: 3000 });
  const targets = await nav.locator('button:visible').evaluateAll(nodes => nodes.map(el => [el.offsetWidth, el.offsetHeight]));
  const entry = await active.getAttribute('data-entry');
  await page.waitForFunction(() => document.querySelector('#stream .flux.current.active:not(.not_read)'), undefined, { timeout: 5000 });
  await row.evaluate(el => {
    el.addEventListener('click', event => { window.__hostHeadingClick = event.target === el; }, { once: true });
  });
  await page.evaluate(() => window.scrollBy(0, 320));
  await settle();
  await tap(back);
  await settle();
  const after = await row.boundingBox();
  const native = await row.evaluate(el => window.__hostHeadingClick && el.parentElement.matches('.current:not(.not_read)'));
  check(`${engine}: one tap returns to the same folded row and focus without losing the list position`,
    native && hidden && await back.isHidden() && !await active.count() && await title.evaluate(el => document.activeElement === el)
    && start.y > 180 && Math.abs(start.y - after.y) <= 2 && targets.length === 4
    && targets.every(([w, h]) => w >= 48 && h >= 40), JSON.stringify({ start, after, targets }));
  await title.click();
  await nav.locator('.next_entry').click();
  await settle();
  const next = await active.getAttribute('data-entry');
  await nav.locator('.previous_entry').click();
  await settle();
  const rect = await active.evaluate(el => ({
    article: el.querySelector('article').getBoundingClientRect().top,
    chrome: document.querySelector('header.header').offsetHeight + document.querySelector('#global > nav.nav_menu').offsetHeight,
    heading: el.querySelector('article h1.title').getBoundingClientRect().bottom,
  }));
  check(`${engine}: phone Next and Previous keep the current title clear of both sticky bars`,
    next !== entry && await active.getAttribute('data-entry') === entry && Math.abs(rect.article - rect.chrome) <= 1
    && rect.heading < 768, JSON.stringify(rect));
  await size(840, 700);
  const atEdge = await back.isVisible();
  await size(841, 700);
  const mobile = await page.evaluate(() => matchMedia('(max-width: 840px)').matches);
  // Reuse the tags fixture. Opening the second article of feed 1 here
  // would consume the unread entry used by the real MarkPreviousAsRead test.
  const tagsTitle = rows.filter({ hasText: '13 标签' }).locator('a.title');
  await tagsTitle.click();
  await settle();
  const focus = await page.evaluate(() => document.activeElement.matches('article.flux_content'));
  check(`${engine}: the return action and article focus follow the CSS viewport`,
    atEdge && await back.isVisible() === mobile && focus !== mobile, JSON.stringify({ atEdge, mobile, focus }));

  await size(667, 375);
  await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
  await waitForStream(page);
  await tagsTitle.click();
  const foot = active.locator(':scope > article > footer');
  await foot.locator('.tags .dropdown-toggle').click();
  const menu = foot.locator('.tags .dropdown-menu');
  await menu.waitFor();
  await settle();
  const bounds = await menu.evaluate(el => {
    const r = el.getBoundingClientRect();
    const items = [...el.querySelectorAll('a')];
    const visible = a => {
      const item = a.getBoundingClientRect();
      return a.contains(document.elementFromPoint(item.x + item.width / 2, item.y + item.height / 2));
    };
    el.scrollTop = 0;
    const first = visible(items[0]);
    el.scrollTop = el.scrollHeight;
    return { first, last: visible(items.at(-1)), count: items.length, top: r.top, bottom: r.bottom };
  });
  check(`${engine}: all 13 tags are reachable on a short landscape screen`,
    bounds.count === 13 && bounds.first && bounds.last && bounds.top >= 88 && bounds.bottom <= 331, JSON.stringify(bounds));
  await page.keyboard.press('Escape');
  await size(568, 320);
  await foot.locator('.labels .dropdown-toggle').click();
  const labels = foot.locator('.labels .dropdown-menu');
  await labels.locator('input.newTag').waitFor();
  await waitForOpen(labels);
  const landscape = await labels.evaluate(el => {
    const list = el.querySelector('.dropdown-menu-scrollable');
    const options = list.querySelectorAll('li.item:not(.addItem) > label');
    const hit = a => {
      const r = a.getBoundingClientRect();
      return a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    };
    el.scrollTop = 0;
    const first = hit(list.querySelector('input.newTag'));
    el.scrollTop = el.scrollHeight;
    return { first, last: hit(options[options.length - 1]), outer: el.scrollTop, inner: list.scrollHeight - list.clientHeight };
  });
  check(engine + ': one scroll area reaches the new label field and the last option in landscape',
    landscape.first && landscape.last && landscape.outer > 0 && landscape.inner <= 1, JSON.stringify(landscape));
  await page.keyboard.press('Escape');
  await size(320, 640);
  const fits = await nav.evaluate(el => el.scrollWidth <= innerWidth && document.documentElement.scrollWidth <= innerWidth);
  check(`${engine}: four phone controls fit at 320px`, fits && await back.isVisible());
  const pages = page.context().pages().length;
  await page.evaluate(() => {
    window.__nativeOpen = window.open;
    window.__openCount = 0;
    window.open = () => { window.__openCount++; return null; };
  });
  try {
    await nav.locator('.up').press('Space');
    await settle();
    await back.press('Space');
    await settle();
    check(`${engine}: Space on Up and List never opens an article website`,
      !await active.count() && page.context().pages().length === pages
      && await page.evaluate(() => !window.__openCount && document.activeElement.matches('.flux.current .flux_header a.title')));
    await size(1440, 900);
    await rows.first().locator('a.title').click();
    await active.waitFor();
    await nav.locator('.up').press('Space');
    await settle();
    check(`${engine}: Space on the desktop Up button leaves the article website closed`,
      page.context().pages().length === pages && await page.evaluate(() => !window.__openCount));
  } finally {
    await page.evaluate(() => {
      window.open = window.__nativeOpen;
      delete window.__nativeOpen;
      delete window.__openCount;
      delete window.__hostHeadingClick;
    });
  }
  await checkPhoneFooters(page, check, engine, size, settle);
}

// The footer belongs to the article, not the separate bottom navigation.
// Exercise its native targets, including the delayed MarkPreviousAsRead link.
async function checkPhoneFooters(page, check, engine, size, settle) {
  await size(320, 640);
  await page.goto(BASE + '/i/?state=3', { waitUntil: 'networkidle' });
  await waitForStream(page);
  const row = page.locator('#stream > .flux').first();
  await row.locator('.flux_header').click();
  const bar = row.locator('article > footer > ul.bottom');
  const mark = bar.locator('.mark-previous-as-read > a');
  await mark.waitFor();
  const code = row.locator('.aurora-code-block').first();
  await code.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await settle();
  const copy = await code.evaluate(el => {
    const btn = el.querySelector('button.aurora-copy-btn');
    const pre = el.querySelector('pre');
    const rect = btn.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(pre);
    pre.scrollLeft = pre.scrollWidth;
    const result = { height: rect.height, moved: pre.scrollLeft > 0,
      gap: range.getBoundingClientRect().top - rect.bottom, fixed: rect.x === btn.getBoundingClientRect().x,
      visible: getComputedStyle(btn).opacity === '1' &&
        btn.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
    pre.scrollLeft = 0;
    return result;
  });
  check(engine + ': a visible copy button clears the first line even after horizontal scrolling',
    copy.height >= 36 && copy.moved && copy.gap >= 0 && copy.fixed && copy.visible, JSON.stringify(copy));
  try {
    await page.emulateMedia({ media: 'print' });
    const print = await code.evaluate(el => {
      const pre = getComputedStyle(el.querySelector('pre'));
      return { top: pre.paddingTop, bottom: pre.paddingBottom, start: pre.paddingInlineStart,
        end: pre.paddingInlineEnd, button: getComputedStyle(el.querySelector('button')).display };
    });
    check(engine + ': narrow print pages omit the copy button and its extra space',
      print.button === 'none' && print.top === print.bottom && print.start === print.end, JSON.stringify(print));
  } finally {
    await page.emulateMedia({ media: 'screen' });
  }
  const report = async ul => {
    await ul.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await settle();
    return ul.evaluate(el => {
      const links = [...el.querySelectorAll(':scope > li > a, :scope > li > .dropdown > a.dropdown-toggle')]
        .filter(a => a.offsetWidth);
      const hit = links.every(a => {
        const r = a.getBoundingClientRect();
        return r.width >= 39.9 && r.height >= 44 && a.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
      });
      return { height: el.parentElement.offsetHeight, mode: el.dataset.auroraPhone, count: links.length, hit,
        fit: el.scrollWidth <= el.clientWidth, date: !!el.querySelector(':scope > .date')?.offsetWidth,
        mark: parseFloat(getComputedStyle(el.querySelector('.mark-previous-as-read > a')).fontSize) };
    });
  };
  const widths = [];
  for (const w of [320, 375, 390, 430, 667, 768, 840]) {
    await size(w, w === 667 ? 375 : 812);
    widths.push(await report(bar));
  }
  check(engine + ': seven touch targets fit a single row and labels return when wide',
    widths.every((r, i) => r.height === 55 && r.count === 7 && r.hit && r.fit && !r.date &&
      (i < 4 ? r.mode === 'compact' && r.mark === 0 : r.mode === 'full' && r.mark > 0)), JSON.stringify(widths));
  // Fractional panel widths can round up to the next CSS pixel in clientWidth.
  await bar.evaluate(ul => {
    const link = ul.querySelector(':scope > .link');
    const used = [...ul.children].reduce((n, li) => n + li.getBoundingClientRect().width, 0);
    link.style.width = (link.getBoundingClientRect().width + Math.ceil(used) + .75 - used) + 'px';
    ul.style.width = (Math.ceil(used) + .5) + 'px';
  });
  const fractional = await report(bar);
  check(engine + ': a quarter-pixel shortage still triggers a single compact row',
    fractional.mode === 'compact' && fractional.height === 55 && fractional.fit, JSON.stringify(fractional));
  await bar.evaluate(ul => {
    ul.style.removeProperty('width');
    ul.querySelector(':scope > .link').style.removeProperty('width');
  });

  await size(320, 640);
  const label = await mark.textContent();
  const named = await bar.getByRole('link', { name: label.trim() }).count();
  const allNamed = await bar.getByRole('link', { name: /\S/ }).count();
  await bar.locator('.share .dropdown-toggle').click();
  const menu = bar.locator('.share .dropdown-menu');
  await checkPhoneSheet(menu, check, engine + ': sharing at 320px covers the sticky bars');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  check(engine + ': compact controls retain seven accessible names and a working Share menu',
    allNamed === 7 && named === 1, JSON.stringify({ allNamed, named }));
  const header = row.locator('article > .content > header .subtitle .date');
  await header.evaluate(el => { el.hidden = true; });
  const unique = await report(bar);
  await header.evaluate(el => { el.hidden = false; });
  await mark.evaluate(el => { el.lastChild.textContent = '12 marked as read'; });
  const feedback = await report(bar);
  await mark.evaluate((el, text) => {
    context.extensions.MarkPreviousAsRead.enable_warning_popup = false;
    el.lastChild.textContent = text;
  }, label);
  const unsafe = await report(bar);
  await mark.evaluate(el => {
    delete context.extensions.MarkPreviousAsRead.enable_warning_popup;
    el.replaceChildren(...el.childNodes);
  });
  const unknown = await report(bar);
  check(engine + ': retain the only timestamp, accessible action, result and unconfirmed bulk text',
    unique.date && unique.height > 55 &&
    [feedback, unsafe, unknown].every(r => !r.date && r.mark > 0 && r.hit && r.fit && r.height === 100),
    JSON.stringify({ named, unique, feedback, unsafe, unknown }));

  const scaled = [];
  for (const sparse of [false, true]) {
    await bar.evaluate((ul, sparse) => {
      document.documentElement.style.fontSize = '26px';
      if (sparse) {
        const actions = ul.querySelectorAll(':scope > :is(.manage,.labels,.tags,.share)');
        for (const li of [...actions].slice(1)) li.hidden = true;
      }
      ul.querySelector('.mark-previous-as-read a').lastChild.textContent = 'Marcar todas las entradas anteriores como leídas';
    }, sparse);
    const state = await report(bar);
    scaled.push({ ...state, ...await bar.evaluate(ul => {
      const mark = ul.querySelector('.mark-previous-as-read');
      const style = getComputedStyle(mark.querySelector('a'));
      const first = ul.querySelector('.manage').getBoundingClientRect();
      const bulk = mark.getBoundingClientRect();
      const link = ul.querySelector(':scope > .link').getBoundingClientRect();
      return { dpr: devicePixelRatio, font: parseFloat(style.fontSize), line: parseFloat(style.lineHeight),
        second: bulk.top >= first.bottom - 1, aligned: Math.abs(bulk.top - link.top) < 1 &&
          Math.abs(bulk.bottom - link.bottom) < 1 && link.left >= bulk.right - 1 };
    }) });
  }
  check(engine + ': large multiline labels share a level divider with the original link even after a single icon',
    scaled.every((r, i) => r.count === (i ? 3 : 7) && r.height > 100 && r.second && r.aligned && r.hit && r.fit &&
      r.dpr >= 2 && r.font > 20 && r.line >= 1.3 * r.font), JSON.stringify(scaled));

  await bar.evaluate(el => {
    document.documentElement.style.removeProperty('font-size');
    context.extensions.MarkPreviousAsRead.enable_warning_popup = true;
    for (const li of el.querySelectorAll(':scope > :is(.manage,.labels,.tags,.share)')) li.hidden = false;
    el.querySelector('.mark-previous-as-read').remove();
    el.dir = 'rtl';
  });
  await settle();
  const six = await bar.evaluate(el => el.offsetHeight === 44 && el.scrollWidth <= el.clientWidth);
  await bar.evaluate(el => {
    const li = document.createElement('li');
    li.className = 'item addon';
    const a = document.createElement('a');
    a.href = '#local-action';
    a.textContent = 'TextOnly'.repeat(18);
    a.onclick = ev => { ev.preventDefault(); a.dataset.activated = 'yes'; };
    li.append(a);
    el.append(li);
  });
  const extra = bar.locator('.addon > a');
  await extra.click();
  const wrapped = await extra.evaluate(a => a.dataset.activated === 'yes' && parseFloat(getComputedStyle(a).fontSize) > 0 &&
    a.offsetHeight > 44 && a.closest('ul').scrollWidth <= a.closest('ul').clientWidth);
  check(engine + ': RTL without bulk action and late text-only links stay usable', six && wrapped);

  await page.locator('#stream').evaluate(s => s.classList.remove('hide_posts'));
  await settle();
  const second = page.locator('#stream .flux > article > footer > ul.bottom').nth(1);
  await second.locator('.mark-previous-as-read').waitFor();
  const expanded = await report(second);
  const removed = await second.evaluateHandle(ul => {
    ul.closest('.flux').remove();
    return ul;
  });
  await settle();
  const released = await removed.evaluate(ul => !ul.hasAttribute('data-aurora-phone'));
  await removed.dispose();
  check(engine + ': removing an expanded article releases its phone controls', released);
  await size(375, 812);
  await page.goto(BASE + '/i/?a=reader&state=3', { waitUntil: 'networkidle' });
  const reader = page.locator('#stream article > footer > ul.bottom').first();
  await reader.locator('.mark-previous-as-read').waitFor();
  const reading = await report(reader);
  await page.goto(BASE + '/i/?a=global&state=3', { waitUntil: 'networkidle' });
  const feeds = page.locator('main.global .box .item-title.open-panel');
  const targets = await feeds.evaluateAll(links => links.filter(a => a.offsetWidth).map(a => {
    const link = a.getBoundingClientRect(), row = a.parentElement.getBoundingClientRect();
    return link.height >= 40 && link.top >= row.top && link.bottom <= row.bottom;
  }));
  check(engine + ': Global feed targets fit inside their own rows', targets.length >= 2 && targets.every(Boolean));
  // Use the already-read first article, leaving the batch-read fixture intact.
  await page.locator('main.global .box.category').filter({ hasText: '少数派精选' }).first().locator('.box-title a.open-panel').click();
  await page.locator('#panel .flux').filter({ hasText: '深入打磨 CSS 单引擎主题' }).first().locator('.flux_header').click();
  const panel = page.locator('#panel .flux.current.active > article > footer > ul.bottom');
  await panel.locator('.mark-previous-as-read').waitFor();
  const global = await report(panel);
  await panel.locator('.labels .dropdown-toggle').click();
  const labels = panel.locator('.labels .dropdown-menu');
  await labels.locator('input.newTag').waitFor();
  await labels.locator('li.item:not(.addItem) > label').first().waitFor();
  await checkPhoneSheet(labels, check, engine + ': the Global label sheet also covers the panel close control');
  const controls = await labels.evaluate(el => {
    const gear = el.querySelector('.dropdown-header a');
    const add = el.querySelector('.addItem button.btn');
    const input = el.querySelector('input.newTag');
    const option = el.querySelector('li.item:not(.addItem) > label');
    return gear.offsetWidth >= 36 && gear.offsetHeight >= 36 && option.offsetHeight >= 42 &&
      input.offsetHeight >= 40 && add.offsetHeight >= 40 && add.offsetWidth >= 40;
  });
  await page.keyboard.press('Escape');
  await labels.waitFor({ state: 'hidden' });
  check(engine + ': mobile label controls grow and Escape leaves the Global article open',
    controls && await panel.isVisible());
  check(engine + ': expanded entries, Reader and Global fit their own footers without desktop tools',
    expanded.mode === 'compact' && expanded.count === 7 && reading.count >= 3 && global.count === 7 &&
    [expanded, reading, global].every(r => !r.date && r.height === 55 && r.fit && r.hit) && !await page.locator('.aurora-focus-toggle').count(),
    JSON.stringify({ expanded, reading, global }));
}
