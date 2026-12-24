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
  await page.evaluate(() => window.scrollBy(0, 320));
  await settle();
  await tap(back);
  await settle();
  const after = await row.boundingBox();
  check(`${engine}: one tap returns to the same folded row and focus without losing the list position`,
    hidden && await back.isHidden() && !await active.count() && await title.evaluate(el => document.activeElement === el)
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
  await back.press('Space');
  await settle();
  check(`${engine}: Space on the return action closes only the current article`,
    !await active.count() && await page.evaluate(() => document.activeElement.matches('.flux.current .flux_header a.title')));
}
