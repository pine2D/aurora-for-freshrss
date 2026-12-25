import { BASE } from './v3-test-helpers.mjs';
import { waitForStream } from './v3-reading-navigation.mjs';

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
  const hidden = await back.isHidden();
  await page.locator('#toggle-search').click();
  await settle();
  check(`${engine}: opening phone search focuses the search field`,
    await page.evaluate(() => document.activeElement.matches('#dropdown-search-wrapper input[type="search"]')));
  await page.keyboard.press('Escape');
  await settle();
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
  await size(320, 640);
  await settle();
  const label = await mark.textContent();
  const named = await bar.getByRole('link', { name: label.trim() }).count();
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
    named === 1 && unique.date && unique.height > 55 &&
    [feedback, unsafe, unknown].every(r => !r.date && r.mark > 0 && r.hit && r.fit && r.height === 100),
    JSON.stringify({ named, unique, feedback, unsafe, unknown }));

  await bar.evaluate(el => {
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
  const expanded = await page.locator('#stream .flux > article > footer [data-aurora-phone]').count();
  await size(375, 812);
  await page.goto(BASE + '/i/?a=reader&state=3', { waitUntil: 'networkidle' });
  const reader = page.locator('#stream article > footer > ul.bottom').first();
  await reader.locator('.mark-previous-as-read').waitFor();
  const reading = await report(reader);
  await page.goto(BASE + '/i/?a=global&state=3', { waitUntil: 'networkidle' });
  // Use the already-read first article, leaving the batch-read fixture intact.
  await page.locator('main.global .box.category').filter({ hasText: '少数派精选' }).first().locator('.box-title a.open-panel').click();
  await page.locator('#panel .flux').filter({ hasText: '深入打磨 CSS 单引擎主题' }).first().locator('.flux_header').click();
  const panel = page.locator('#panel .flux.current.active > article > footer > ul.bottom');
  await panel.locator('.mark-previous-as-read').waitFor();
  const global = await report(panel);
  check(engine + ': expanded entries, Reader and Global fit their own footers without desktop tools',
    expanded > 1 && reading.count >= 3 && global.count === 7 &&
    [reading, global].every(r => r.height === 55 && r.fit && r.hit) && !await page.locator('.aurora-focus-toggle').count(),
    JSON.stringify({ expanded, reading, global }));
}
