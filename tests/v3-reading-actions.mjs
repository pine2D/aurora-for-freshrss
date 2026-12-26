import { BASE } from './v3-test-helpers.mjs';

const active = '#stream .flux.current.active > article.flux_content';
const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

// The live article retains its original :target menus, links and extensions.
export async function checkReadingActions(page, check, engine) {
  const art = page.locator(active);
  const bar = art.locator('footer > ul.bottom');
  const toggle = bar.locator('.aurora-focus-toggle');
  const focused = () => page.locator('body.aurora-focus').count();
  const escape = () => page.keyboard.press('Escape');
  const size = async (width) => {
    await page.setViewportSize({ width, height: 900 });
    await settle(page);
  };

  const widths = [];
  for (const width of [1680, 1440, 1280, 1024, 841]) {
    await size(width);
    const fallback = await page.evaluate(() => !matchMedia('(min-width: 841px)').matches);
    if (fallback) {
      // WebKit may subtract its classic scrollbar from the media query width.
      const mobile = await toggle.count() === 0;
      const scrollbar = await page.evaluate(() => innerWidth - document.documentElement.clientWidth);
      check(`${engine}: native mobile footer at the media breakpoint`, mobile && scrollbar > 0);
      await size(841 + scrollbar);
    }
    // The footer schedules its density update from ResizeObserver. WebKit
    // can still show the previous width's date state after two frames.
    try {
      await bar.locator(':scope > .date').waitFor({
        state: width === 1680 ? 'visible' : 'hidden', timeout: 5000,
      });
    } catch (error) {
      // A screenshot cannot show how much space the hidden date needed.
      const sizes = await bar.evaluate(ul => {
        const hidden = ul.classList.contains('aurora-no-date');
        try {
          ul.classList.remove('aurora-no-date');
          const items = [...ul.children].map(li => [li.className, li.getBoundingClientRect().width]);
          return { available: ul.clientWidth, density: ul.dataset.auroraDensity,
            gap: getComputedStyle(ul).columnGap, items };
        } finally {
          ul.classList.toggle('aurora-no-date', hidden);
        }
      });
      console.error(engine, width, JSON.stringify(sizes));
      throw error;
    }
    widths.push(await bar.evaluate(ul => {
      const controls = [...ul.querySelectorAll(':scope > li > :is(a, button), :scope > li > .dropdown > .dropdown-toggle')];
      const bounds = ul.getBoundingClientRect();
      return {
        width: innerWidth, height: ul.parentElement.offsetHeight,
        date: !!ul.querySelector(':scope > .date')?.offsetWidth,
        icons: controls.filter(el => el.classList.contains('aurora-compact')).length,
        named: controls.every(el => el.title && el.getAttribute('aria-label')),
        fits: controls.every(el => {
          const r = el.getBoundingClientRect();
          return r.width >= 32 && r.height >= 32 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1;
        }),
      };
    }));
  }
  check(`${engine}: desktop actions hide the date first, then labels, retaining named 32px targets on one line`,
    widths.every(w => w.height <= 46 && w.named && w.fits) && widths[0].date &&
    !widths[1].date && widths[1].icons === 0 && widths.at(-1).icons > widths[1].icons, JSON.stringify(widths));

  await bar.locator('.labels .dropdown-toggle').focus();
  await page.keyboard.press('Tab');
  const hint = await bar.locator('.tags .dropdown-toggle').evaluate(el => {
    const tip = getComputedStyle(el, '::after');
    return document.activeElement === el && el.matches(':focus-visible') &&
      !!el.title && (tip.content === 'attr(title)' || tip.content.includes(el.title)) && parseFloat(tip.fontSize) > 0;
  });
  await bar.locator('.share .dropdown-toggle').click();
  const menu = bar.locator('.share > .dropdown > .dropdown-menu');
  await menu.waitFor({ state: 'visible' });
  await settle(page);
  const inside = await menu.evaluate(el => {
    const a = el.closest('article').getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return b.left >= a.left && b.right <= a.right && b.bottom < a.bottom;
  });
  await escape();
  check(`${engine}: Narrow desktop keyboard hint and share menu stay within the article`, hint && inside, JSON.stringify({ hint, inside }));

  await size(1280);
  const splitter = page.locator('#aurora-splitter');
  await splitter.press('ArrowRight');
  await settle(page);
  const before = await art.boundingBox();
  const position = () => art.evaluate(a => a.querySelector('.text h2:nth-of-type(2)').getBoundingClientRect().top);
  await art.evaluate(a => {
    a.scrollTop += a.querySelector('.text h2:nth-of-type(2)').getBoundingClientRect().top - a.getBoundingClientRect().top - 30;
  });
  const y = await position();
  const node = await art.elementHandle();
  await page.evaluate(() => {
    window.__openBeforeFocus = window.open;
    window.open = () => { window.__openedBySpace = true; return null; };
  });
  await toggle.press('Space');
  await settle(page);
  const opened = await page.evaluate(() => {
    window.open = window.__openBeforeFocus;
    delete window.__openBeforeFocus;
    return !!window.__openedBySpace;
  });
  const reading = await art.evaluate((a, original) => {
    const text = a.querySelector('.text');
    const rect = text.getBoundingClientRect();
    return {
      same: a === original, center: Math.abs(rect.left + rect.right - a.clientWidth),
      font: getComputedStyle(text).fontSize, width: a.querySelector('.content').offsetWidth,
      left: a.getBoundingClientRect().left, nav: !!document.querySelector('nav.nav_menu').offsetHeight,
      hidden: !document.querySelector('#aside_feed').offsetWidth &&
        getComputedStyle(document.querySelector('#stream .flux_header')).visibility === 'hidden',
    };
  }, node);
  const enterDrift = Math.abs(y - await position());
  check(`${engine}: Space centers the same article at the selected width and keeps the current section in view`,
    reading.same && reading.center <= 2 && reading.width === 900 && reading.font === '16px' &&
    reading.left === 0 && reading.nav && reading.hidden && enterDrift <= 3 &&
    await toggle.getAttribute('aria-pressed') === 'true' && !opened,
    JSON.stringify({ reading, enterDrift }));

  await bar.locator('.share .dropdown-toggle').click();
  await menu.waitFor({ state: 'visible' });
  await escape();
  await menu.waitFor({ state: 'hidden' });
  const afterMenu = await focused();
  await escape();
  await settle(page);
  const after = await art.boundingBox();
  const exitDrift = Math.abs(y - await position());
  check(`${engine}: Escape dismisses menu before focus and restores the custom splitter and section`,
    afterMenu && !(await focused()) && Math.abs(after.x - before.x) <= 1 && exitDrift <= 3 && await splitter.isVisible(),
    JSON.stringify({ before, after, afterMenu, exitDrift }));

  await toggle.click();
  const title = art.locator('h1.title');
  const first = await title.innerText();
  await page.keyboard.press('j');
  await settle(page);
  const next = (await title.innerText()) !== first && await focused() && await page.locator('.aurora-focus-toggle').count() === 1;
  await page.keyboard.press('k');
  await settle(page);
  const prev = (await title.innerText()) === first && await focused();
  await size(900);
  await toggle.click();
  await settle(page);
  check(`${engine}: j/k keep temporary focus across host article switches and the same button restores the list`,
    next && prev && !(await focused()) && await splitter.isVisible(), JSON.stringify({ next, prev }));
  const limits = await splitter.evaluate(el => ({
    max: Number(el.getAttribute('aria-valuemax')), current: Number(el.getAttribute('aria-valuenow')),
    expected: Math.floor(innerWidth - document.querySelector('#aside_feed').getBoundingClientRect().width - 376),
    list: Math.round(document.querySelector('#stream').getBoundingClientRect().width),
  }));
  check(`${engine}: resizing in focus restores the splitter range for the visible sidebar`,
    limits.max === limits.expected && limits.current === Math.min(limits.list, limits.max), JSON.stringify(limits));
  await node.dispose();
  await splitter.press('Home');
  await size(1440);
}

export async function checkReadingFallbacks(page, check) {
  const art = page.locator(active);
  const bar = art.locator('footer > ul.bottom');
  const toggle = bar.locator('.aurora-focus-toggle');
  await page.setViewportSize({ width: 841, height: 900 });
  await bar.evaluate(ul => {
    for (const name of ['稍后阅读', '发送到笔记本']) {
      const li = document.createElement('li');
      li.className = 'item extra';
      const a = document.createElement('a');
      a.href = '#custom';
      a.textContent = name;
      a.onclick = ev => { ev.preventDefault(); a.dataset.clicked = 'yes'; };
      li.appendChild(a);
      ul.insertBefore(li, ul.querySelector('.date'));
    }
  });
  await settle(page);
  await bar.locator('.extra a').last().click();
  const extra = await bar.evaluate(ul => ({
    rows: ul.offsetHeight > 46,
    fits: ul.scrollWidth <= ul.clientWidth && [...ul.querySelectorAll('.extra a')].every(a => parseFloat(getComputedStyle(a).fontSize) > 0),
    clicked: !!ul.querySelector('.extra a[data-clicked="yes"]'),
  }));
  check('Late text-only extensions wrap and retain their own click handlers', extra.rows && extra.fits && extra.clicked, JSON.stringify(extra));

  await toggle.click();
  const renamed = bar.locator('.manage > .read');
  await renamed.evaluate(el => { el.title = 'Extension read'; });
  const native = bar.locator('.manage > .bookmark');
  await native.evaluate(el => {
    el.title = 'Extension title';
    el.setAttribute('aria-label', 'Extension label');
  });
  await page.setViewportSize({ width: 840, height: 900 });
  await settle(page);
  check('Desktop teardown preserves title and accessible label updated by the host',
    await native.evaluate(el => el.title === 'Extension title' && el.getAttribute('aria-label') === 'Extension label'));
  const titleIsKept = () => renamed.evaluate(el =>
    el.title === 'Extension read' && el.getAttribute('aria-label') === el.title);
  const phoneTitle = await titleIsKept();
  await native.evaluate(el => el.removeAttribute('aria-label'));
  const clean = () => page.locator('body.aurora-focus, .aurora-focus-toggle, .aurora-actions, .aurora-compact').count();
  const mobile = await clean();
  await page.setViewportSize({ width: 1440, height: 900 });
  await toggle.waitFor();
  check('A host title-only rename survives a round trip through the phone footer', phoneTitle && await titleIsKept());
  const back = await toggle.getAttribute('aria-pressed');
  await toggle.click();
  await page.locator('#stream').evaluate(el => el.classList.remove('hide_posts'));
  const expanded = await clean();
  check('Crossing 840px or expanding the stream removes the desktop controls and clears focus',
    mobile === 0 && back === 'false' && expanded === 0, JSON.stringify({ mobile, back, expanded }));

  await bar.evaluate(ul => {
    document.documentElement.lang = 'fr';
    ul.querySelector('.manage > .bookmark').title = 'Retirer des favoris';
    document.querySelector('#stream').classList.add('hide_posts');
  });
  await toggle.waitFor();
  const local = await bar.locator('.manage > .bookmark').evaluate(el =>
    el.title === 'Retirer des favoris' && el.getAttribute('aria-label') === el.title);
  check('Native action titles in other languages retain the FreshRSS translation', local);
  await native.evaluate(el => {
    el.title = 'Ajouter aux favoris';
    el.closest('.flux').classList.toggle('favorite');
  });
  await settle(page);
  check('A translated title change replaces the old generated accessible label after the state changes',
    await native.evaluate(el => el.title === 'Ajouter aux favoris' && el.getAttribute('aria-label') === el.title));
  await toggle.click();
  await page.locator('#nav_menu_toggle_aside button').click();
  await settle(page);
  const visibleList = await page.locator('#stream .flux_header').first().isVisible();
  await page.locator('#nav_menu_toggle_aside button').click();
  check('Toggling the native sidebar while focused reveals the list', visibleList && await toggle.getAttribute('aria-pressed') === 'false');
}

export async function checkSeededReading(page, check) {
  await page.goto(`${BASE}/i/?state=3&search=${encodeURIComponent('精读样文')}`, { waitUntil: 'networkidle' });
  const rows = page.locator('#stream .flux .flux_header');
  const art = page.locator(active);
  await rows.first().click();
  const note = await art.evaluate(a => !!(a.querySelector('.text details[open] summary') &&
    a.querySelector('.text .enclosure a[download]') && a.querySelector('#river-note a') && a.querySelector('#river-ref a')));
  await art.locator('details:not([open]) summary').click();
  const poster = await art.locator('.enclosure video').evaluate(el =>
    el.hasAttribute('poster') && el.offsetHeight > el.offsetWidth && el.offsetHeight <= innerHeight * 0.8 + 1);
  check('Stored disclosure reveals the portrait enclosure within the viewport', note && poster);
  await rows.nth(1).click();
  await art.locator('.aurora-focus-toggle').click();
  const tall = art.locator('.text figure img').nth(1);
  await tall.click();
  const count = await page.locator('.aurora-lightbox-count').textContent();
  await page.keyboard.press('Escape');
  const restored = await tall.evaluate(img => document.body.classList.contains('aurora-focus') && document.activeElement === img);
  await page.keyboard.press('Escape');
  check('Both reusable stories load, the long map is 2 of 3 and Escape closes preview before focus',
    await rows.count() === 2 && note && count === '2 / 3' && restored && !(await page.locator('body.aurora-focus').count()),
    JSON.stringify({ note, count, restored }));
}
