import { BASE } from './v3-test-helpers.mjs';

const active = '#stream .flux.current.active > article.flux_content';
const positions = 'aurora_v3_positions:';
const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));

async function openFirst(page, query = '') {
  await page.goto(`${BASE}/i/?state=3${query}`, { waitUntil: 'networkidle' });
  await page.locator('#stream .flux .flux_header').first().click();
  await page.locator(active).waitFor();
  await settle(page);
}

async function section(page) {
  return page.locator(active).evaluate(a => {
    const line = a.querySelector('.aurora-reading-progress');
    const rect = a.getBoundingClientRect();
    const heading = a.querySelector('.text h2:nth-of-type(3)');
    return {
      id: a.parentElement.dataset.entry,
      top: a.scrollTop,
      section: heading && heading.getBoundingClientRect().top - rect.top,
      bar: line && !line.hidden ? line.getBoundingClientRect().width / a.clientWidth : null,
      ratio: a.scrollTop / Math.max(1, a.scrollHeight - a.clientHeight),
      toc: !!a.querySelector('.aurora-toc-toggle'),
    };
  });
}

export async function checkReadingNavigation(page, check, engine) {
  const art = page.locator(active);
  const toggle = art.locator('.aurora-toc-toggle');
  const panel = art.locator('#aurora-toc');
  const focus = art.locator('.aurora-focus-toggle');
  const key = async name => { await page.keyboard.press(name); await settle(page); };
  await openFirst(page);
  await art.evaluate(a => { a.scrollTop = 0; });
  await settle(page);
  const initial = await section(page);
  const original = await art.evaluate(a => [location.href, history.length, ...[...a.querySelectorAll('.text h2')].map(h => h.id)]);
  await toggle.press('Space');
  await panel.waitFor();
  const entries = await panel.locator('button').count();
  await key('Home');
  await key('ArrowDown');
  await key('ArrowDown');
  await key('Enter');
  const jumped = await section(page);
  const after = await art.evaluate(a => [location.href, history.length, ...[...a.querySelectorAll('.text h2')].map(h => h.id)]);
  check(`${engine}: real heading buttons jump in place without rewriting IDs, hash or history`,
    entries === 4 && initial.bar === 0 && Math.abs(jumped.section - 20) <= 2 && await panel.isHidden() &&
    JSON.stringify(original) === JSON.stringify(after) && jumped.bar > 0 && Math.abs(jumped.bar - jumped.ratio) < 0.002,
    JSON.stringify({ entries, initial, jumped, original, after }));

  await focus.click();
  await settle(page);
  await toggle.click();
  const current = await panel.locator('button').nth(2).getAttribute('aria-current');
  await key('Escape');
  const returned = await toggle.evaluate(b => b === document.activeElement && b.getAttribute('aria-expanded') === 'false');
  const inFocus = await section(page);
  check(`${engine}: focused contents mark the current section and Escape returns to the toggle before exiting focus`,
    current === 'location' && returned && await focus.getAttribute('aria-pressed') === 'true' &&
    inFocus.bar > 0 && Math.abs(inFocus.bar - inFocus.ratio) < 0.002, JSON.stringify({ current, returned, inFocus }));
  await key('Escape');
  await key('j');
  const short = await section(page);
  await key('k');
  const back = await section(page);
  check(`${engine}: short articles omit navigation and j/k resumes the previous article at its heading`,
    short.id !== initial.id && short.bar === null && !short.toc && back.id === initial.id &&
    Math.abs(back.section - jumped.section) < 3, JSON.stringify({ short, back }));

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload({ waitUntil: 'networkidle' });
  if (!await art.count()) await page.locator('#stream .flux .flux_header').first().click();
  await settle(page);
  const reload = await section(page);
  await art.evaluate(a => a.parentElement.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true })));
  const repeated = await section(page);
  check(`${engine}: re-opening at a different width restores the same heading and repeated open events keep it there`,
    Math.abs(reload.section - jumped.section) < 3 && Math.abs(repeated.section - reload.section) <= 1 &&
    await toggle.count() === 1, JSON.stringify({ reload, repeated }));

  // Disable the browser's own scroll anchoring so it cannot mask a missed
  // late-media correction, then verify that a deliberate scroll takes over.
  await art.evaluate(async a => {
    a.style.overflowAnchor = 'none';
    const img = document.createElement('img');
    img.id = 'late-picture';
    a.querySelector('.text > p').appendChild(img);
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="380" height="220"/>');
    await img.decode();
  });
  await settle(page);
  const late = await section(page);
  await art.evaluate(a => { a.scrollTop = 130; });
  await settle(page);
  await art.evaluate(a => a.querySelector('#late-picture').remove());
  await settle(page);
  const manual = await section(page);
  check(`${engine}: late media above a restored paragraph keeps it in view until manual scrolling`,
    late.top > reload.top + 120 && Math.abs(late.section - reload.section) < 3 && Math.abs(manual.top - 130) < 2,
    JSON.stringify({ late, manual }));
  await art.evaluate(a => { a.style.overflowAnchor = ''; a.scrollTop = a.scrollHeight; });
  await settle(page);
  const end = await section(page);
  await key('j');
  await key('k');
  const restart = await section(page);
  check(`${engine}: full progress clears the saved location so completed articles reopen at the top`,
    Math.abs(end.bar - 1) < 0.002 && restart.top === 0 && restart.bar === 0, JSON.stringify({ end, restart }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
}

// A centred button box can still have visibly high label ink. Measure the
// actual foreground bounds of each icon and text run in the browser PNG.
async function footerInk(page, art) {
  const footer = art.locator(':scope > footer');
  const boxes = await footer.evaluate(f => {
    const base = f.getBoundingClientRect();
    const spans = [];
    for (const li of f.querySelectorAll('ul.bottom > li.item')) {
      const el = li.querySelector('a,button,time');
      if (!el || !el.offsetWidth) continue;
      const icon = el.querySelector('img,svg');
      const label = el.querySelector('span') || el.lastChild;
      const range = document.createRange();
      range.selectNodeContents(label);
      function x(rect) { return [rect.left - base.left, rect.right - base.left]; }
      spans.push([li.classList[1], icon && x(icon.getBoundingClientRect()), x(range.getBoundingClientRect())]);
    }
    return { width: base.width, height: base.height, spans };
  });
  const png = await footer.screenshot({ animations: 'disabled' });
  return page.evaluate(async ({ boxes, image }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(image), c => c.charCodeAt(0))], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    const scale = c.height / boxes.height;
    function center(bounds) {
      if (!bounds || bounds[0] === bounds[1]) return null;
      let top = c.height, bottom = 0;
      for (let y = Math.round(4 * scale); y < c.height - 4 * scale; y++) {
        for (let x = Math.round(bounds[0] * scale); x < Math.round(bounds[1] * scale); x++) {
          if (Math.abs(pixels[(y * c.width + x) * 4 + 1] - pixels[(y * c.width + 3) * 4 + 1]) > 80) {
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
            break;
          }
        }
      }
      return bottom ? (top + bottom + 1) / (2 * scale) : null;
    }
    return boxes.spans.map(([id, icon, label]) => [id, center(icon), center(label)]);
  }, { boxes, image: png.toString('base64') });
}

export async function checkActionAlignment(page, check) {
  const art = page.locator(active);
  await page.setViewportSize({ width: 1680, height: 900 });
  await openFirst(page);
  await art.locator('footer .mark-previous-as-read a').waitFor();
  await settle(page);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(180);
    const centers = await footerInk(page, art);
    const expected = ['labels', 'tags', 'share', 'mark-previous-as-read', 'aurora-toc-item', 'aurora-focus-item', 'link'];
    const paired = expected.every(name => centers.some(([id, icon, label]) =>
      name === id && icon && label && Math.abs(icon - label) <= 1));
    const date = centers.find(([id]) => id === 'date');
    const dpr = await page.evaluate(() => devicePixelRatio);
    check(`Footer icon and label ink align within 1 CSS px (${dpr}x, ${colorScheme})`,
      paired && !!date && Math.abs(date[2] - centers[0][1]) <= 1, JSON.stringify(centers));
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
}

export async function checkReadingEdges(page, check) {
  const art = page.locator(active);
  const toggle = art.locator('.aurora-toc-toggle');
  // Exercise pagehide independently of switching with j/k, including a tiny
  // scroll storm. Only a block address and numerical position may be saved.
  const feed = await art.evaluate(a => a.parentElement.dataset.feed);
  await art.evaluate(async a => {
    const host = Storage.prototype.setItem;
    window.positionWrites = 0;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('aurora_v3_positions:')) window.positionWrites++;
      return host.call(this, key, value);
    };
    for (let i = 1; i <= 12; i++) {
      a.scrollTop = i * 60;
      await new Promise(requestAnimationFrame);
    }
    Storage.prototype.setItem = host;
  });
  const writes = await page.evaluate(() => window.positionWrites);
  const old = await section(page);
  await openFirst(page, '&search=' + encodeURIComponent('深入打磨'));
  const search = await section(page);
  const stored = await page.evaluate(prefix => sessionStorage.getItem(prefix + location.pathname), positions);
  await openFirst(page, '&get=f_' + feed);
  const single = await section(page);
  check('Search and feed routes resume the same entry without per-frame storage or article text',
    writes === 0 && !!stored && !/https?:|深入打磨|宽表格/.test(stored) &&
    [search, single].every(s => s.id === old.id && Math.abs(s.top - old.top) <= 2),
    JSON.stringify({ old, search, single, writes }));
  await page.locator('#stream .flux_header').first().click();
  await page.locator(active).waitFor({ state: 'hidden' });
  await page.locator('#stream .flux_header').first().click();
  await settle(page);
  const reopened = await section(page);
  check('Closing and reopening the same row restores the block', Math.abs(reopened.top - old.top) <= 2, JSON.stringify(reopened));

  await openFirst(page, '&search=' + encodeURIComponent('精读样文'));
  const hidden = !(await toggle.count());
  const details = art.locator('details:not([open]) summary');
  await details.click();
  await toggle.waitFor({ timeout: 3500 });
  await toggle.click();
  const count = await art.locator('#aurora-toc button').count();
  await art.locator('.text > p').first().click({ position: { x: 2, y: 8 } });
  const closed = await art.locator('#aurora-toc').isHidden();
  await art.locator('details summary').last().click();
  await settle(page);
  check('Collapsed headings stay out of the outline, opening the disclosure reveals all six and outside click closes it',
    hidden && count === 6 && closed && !(await toggle.count()), JSON.stringify({ hidden, count, closed }));

  await openFirst(page);
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    text.innerHTML = '<h2 id="same">Same</h2><strong>Bold</strong><h3 hidden>Hidden</h3><h3> </h3>' +
      '<h3>Same</h3><p>Body</p><h4 hidden>Last</h4>';
    a.parentElement.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
  });
  const two = await section(page);
  await art.evaluate(a => {
    const h = a.querySelector('h4');
    h.hidden = false;
    for (const p of a.querySelectorAll('.text > h2, .text > h3:not([hidden])')) {
      if (p.textContent.trim()) p.style.marginBottom = '1250px';
    }
  });
  await toggle.waitFor({ timeout: 3500 });
  await settle(page);
  const three = await section(page);
  await toggle.click();
  const actual = await art.locator('#aurora-toc button').allTextContents();
  await art.locator('#aurora-toc button').nth(1).click();
  await settle(page);
  const second = await art.evaluate(a => a.querySelector('.text h3:not([hidden]):nth-of-type(3)').getBoundingClientRect().top - a.getBoundingClientRect().top);
  check('Three semantic headings and three screens enable separate controls, even with duplicate text',
    !two.toc && two.bar === null && three.toc && three.bar === 0 &&
    actual.join('/') === 'Same/Same/Last' && Math.abs(second - 20) <= 2,
    JSON.stringify({ two, three, actual, second }));

  await page.evaluate(() => {
    const host = Storage.prototype;
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const orig = host[method];
      host[method] = function (key, ...args) {
        if (key.startsWith('aurora_v3_positions:')) throw new Error('Storage disabled for test');
        return orig.call(this, key, ...args);
      };
    }
  });
  await page.keyboard.press('j');
  await settle(page);
  await page.keyboard.press('k');
  await settle(page);
  const fallback = await section(page);
  check('Blocked session storage leaves section navigation and top-of-article fallback usable',
    fallback.id === three.id && fallback.top === 0 && fallback.toc, JSON.stringify(fallback));
}
