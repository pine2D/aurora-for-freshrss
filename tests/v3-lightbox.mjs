/** Use the live FreshRSS article and its normal enhancement event. No external images. */
async function withGallery(page, run) {
  const article = page.locator('.flux.current.active > article.flux_content').first();
  const originalDir = await page.locator('html').getAttribute('dir');
  await article.evaluate(async (art) => {
    const text = art.querySelector('.text');
    const sample = document.createElement('div');
    sample.id = 'gallery-test';
    sample.className = 'text';
    text.hidden = true;
    text.before(sample);
    const svg = (w, h) => 'data:image/svg+xml,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%"/></svg>`);
    const photo = svg(900, 500);
    sample.innerHTML = `
      <figure><img id="gallery-tall" alt="Portrait" src="${svg(1000, 3000)}"><figcaption>Route map</figcaption></figure>
      <a href="#gallery-test"><img src="${photo}"></a><img class="icon" src="${photo}">
      <img src="${svg(16, 16)}"><img width="20" src="${photo}"><img hidden src="${photo}">
      <img class="small-preview" src="${photo}">
      <div><img class="small-preview" src="${photo}"></div>
      <details><summary>Photo</summary><img alt="Ferry" src="${photo}"></details>
      <img id="gallery-last" alt="Sunset" src="${photo}">`;
    const [thumb, nested] = sample.querySelectorAll('.small-preview');
    thumb.style.maxWidth = '24px';
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 200;
    nested.src = canvas.toDataURL();
    nested.setAttribute('role', 'img');
    nested.parentElement.tabIndex = -1;
    nested.parentElement.style.width = '24px';
    await Promise.all([...sample.querySelectorAll('img')].map((img) => img.decode()));
    art.closest('.flux').dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
    sample.querySelector('#gallery-tall').scrollIntoView({ block: 'start' });
  });
  try {
    await run(page.locator('#gallery-tall'));
  } finally {
    await article.evaluate((art, dir) => {
      if (dir === null) document.documentElement.removeAttribute('dir');
      else document.documentElement.dir = dir;
      const sample = art.querySelector('#gallery-test');
      sample.nextElementSibling.hidden = false;
      sample.remove();
      art.closest('.flux').dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
    }, originalDir);
  }
}

async function checkResponsiveImage(page, check, engine) {
  const original = page.viewportSize();
  const img = page.locator('#gallery-test .small-preview').last();
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const inspect = () => img.evaluate(el => ({
    width: el.offsetWidth, cursor: getComputedStyle(el).cursor, focused: document.activeElement === el,
    active: el.matches('[data-aurora-zoomable][role="button"][tabindex="0"][aria-haspopup="dialog"]'),
    restored: el.matches('[role="img"]') && !el.matches('[data-aurora-zoomable],[data-aurora-zoom-focus],[tabindex],[aria-haspopup],[aria-label]'),
  }));
  const tabToNext = async () => {
    await img.evaluate(el => el.parentElement.focus());
    await page.keyboard.press('Tab');
    return inspect();
  };
  await img.evaluate(el => { el.parentElement.style.width = '10%'; });
  await settle();
  const large = await tabToNext();
  check(`${engine}: a thumbnail that grows with its parent gains a working Tab stop`,
    large.width >= 48 && large.active && large.focused && large.cursor === 'zoom-in', JSON.stringify(large));

  // Shrink, activate, then restore the exact previous size in one task.
  // No intermediate resize notification can rescue stale control attributes.
  const suppressed = await img.evaluate(el => {
    el.parentElement.style.width = '24px';
    const key = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    el.dispatchEvent(key);
    const retired = key.defaultPrevented && el.tabIndex === -1 && el.getAttribute('role') === 'img';
    el.parentElement.style.width = '10%';
    return retired;
  });
  await settle();
  const rebound = await inspect();
  check(`${engine}: an image restored before the next paint regains its focused button and Tab stop`,
    suppressed && rebound.active && rebound.focused && rebound.width === large.width
    && !await page.locator('#aurora-lightbox').isVisible(), JSON.stringify({ suppressed, rebound }));

  // Put this check on a known large image even if the previous assertion failed.
  // Resize during capture so the key reaches Aurora before ResizeObserver runs.
  await img.evaluate(el => {
    el.closest('.flux').dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
    el.focus();
    window.__originalOpen = window.open;
    window.__hostOpens = 0;
    window.open = () => { window.__hostOpens++; return null; };
    window.addEventListener('keydown', () => { el.parentElement.style.width = '24px'; }, { capture: true, once: true });
  });
  try {
    await page.keyboard.press('Space');
    const calls = await page.evaluate(() => window.__hostOpens);
    const preview = await page.locator('#aurora-lightbox').isVisible();
    check(`${engine}: Space during a resize opens neither the article website nor a thumbnail preview`,
      !calls && !preview && (await inspect()).width === 24, JSON.stringify({ calls, preview }));
    if (preview) await page.keyboard.press('Escape');

    await img.evaluate(el => { el.parentElement.style.width = '10%'; });
    await settle();
    const wide = await tabToNext();
    await page.setViewportSize({ width: 1024, height: original.height });
    await settle();
    const retained = await img.evaluate(el => el === document.activeElement && el.tabIndex === -1 &&
      el.getAttribute('role') === 'img' && !el.hasAttribute('aria-haspopup'));
    await page.keyboard.press('Space');
    const attempts = await page.evaluate(() => window.__hostOpens);
    const openedSmall = await page.locator('#aurora-lightbox').isVisible();
    check(`${engine}: a focused image that shrinks keeps focus and absorbs Space until Tab leaves it`,
      wide.focused && retained && !attempts && !openedSmall, JSON.stringify({ wide, retained, attempts, openedSmall }));
    if (openedSmall) await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    const left = await inspect();
    const narrow = await tabToNext();
    check(`${engine}: narrowing the reader retires the image button, Tab stop, label and zoom cursor`,
      wide.active && wide.width >= 48 && left.restored && !left.focused && narrow.width < 48 && narrow.restored &&
      !narrow.focused && narrow.cursor !== 'zoom-in', JSON.stringify({ wide, left, narrow }));
    await page.setViewportSize(original);
    await settle();
    const grown = await inspect();
    await img.evaluate(el => { el.parentElement.hidden = true; });
    await settle();
    const hidden = await inspect();
    await img.evaluate(el => { el.parentElement.hidden = false; });
    await settle();
    const shown = await tabToNext();
    if (shown.focused) await page.keyboard.press('Space');
    const opened = await page.locator('#aurora-lightbox').isVisible();
    check(`${engine}: after resizing and revealing the parent, Space opens the preview again`,
      grown.active && hidden.restored && shown.active && shown.focused && opened && !await page.evaluate(() => window.__hostOpens),
      JSON.stringify({ grown, hidden, shown, opened }));
    if (opened) await page.keyboard.press('Escape');
  } finally {
    await img.evaluate(el => {
      window.open = window.__originalOpen;
      delete window.__originalOpen;
      delete window.__hostOpens;
      el.parentElement.style.width = '24px';
    });
    await page.setViewportSize(original);
    await settle();
  }
}

async function preview(page) {
  return page.locator('#aurora-lightbox').evaluate(async (box) => {
    const img = box.querySelector('img');
    await img.decode();
    const stage = img.parentElement;
    const prev = box.querySelector('.aurora-lightbox-prev');
    const next = box.querySelector('.aurora-lightbox-next');
    const count = box.querySelector('.aurora-lightbox-count');
    return {
      pos: count.textContent, caption: box.querySelector('.aurora-lightbox-caption').textContent,
      first: prev.disabled, last: next.disabled, single: [prev, next, count].every(el => !el.getClientRects().length),
      width: img.getBoundingClientRect().width, top: stage.scrollTop,
      remaining: stage.scrollHeight - stage.scrollTop - stage.clientHeight,
      overflow: stage.scrollWidth - stage.clientWidth,
    };
  });
}

export async function checkGallery(page, check, engine) {
  await withGallery(page, async (tall) => {
    const small = await page.locator('#gallery-test .small-preview').evaluateAll(imgs => imgs.map(img => ({
      width: img.offsetWidth, active: img.matches('[data-aurora-zoomable], [tabindex], [role="button"], [aria-haspopup]'),
      cursor: getComputedStyle(img).cursor,
    })));
    check(`${engine}: images constrained by CSS or a narrow parent have no inactive zoom controls`,
      small.length === 2 && small.every(img => img.width === 24 && !img.active && img.cursor !== 'zoom-in'), JSON.stringify(small));
    await checkResponsiveImage(page, check, engine);
    const disclosed = await page.locator('#gallery-test details').evaluate(async details => {
      const img = details.querySelector('img');
      const hidden = !img.hasAttribute('data-aurora-zoomable');
      const toggled = new Promise(resolve => details.addEventListener('toggle', () => resolve(), { once: true }));
      details.open = true;
      await toggled;
      const active = img.matches('[data-aurora-zoomable][role="button"][tabindex="0"]');
      details.open = false;
      return hidden && active;
    });
    check(`${engine}: opening a disclosure enables its newly visible photo for keyboard preview`, disclosed);
    await tall.focus();
    const before = await tall.evaluate(img => ({ width: img.getBoundingClientRect().width, y: img.getBoundingClientRect().y }));
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowLeft');
    const first = await preview(page);
    await page.keyboard.press('End');
    const end = await preview(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const last = await preview(page);
    await page.keyboard.press('Escape');
    const back = await tall.evaluate(img => ({ focused: document.activeElement === img, y: img.getBoundingClientRect().y }));
    check(`${engine}: tall image scrolls to the end, skips decorations and links, stops at both ends and returns to the opener`,
      first.pos === '1 / 2' && first.first && !first.last && first.caption === 'Route map'
      && first.width > before.width && first.overflow <= 1 && first.top === 0 && end.top > 1000 && end.remaining <= 1
      && last.pos === '2 / 2' && !last.first && last.last && last.caption === 'Sunset' && last.top === 0
      && back.focused && Math.abs(before.y - back.y) <= 1, JSON.stringify({ before, first, end, last, back }));

    await tall.press('Enter');
    await page.keyboard.press('End');
    // Reflow both inline images without a load event or arrow key.
    const resize = async small => {
      const height = await tall.evaluate((img, small) => {
        document.getElementById('gallery-last').style.width = small ? '22px' : '';
        img.style.width = small ? '200px' : '';
        return img.getBoundingClientRect().height;
      }, small);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
      const inline = await page.locator('#aurora-lightbox img').evaluate(img =>
        parseFloat(img.style.getPropertyValue('--inline-image-height')));
      const state = await preview(page);
      return { height, inline, top: state.top, single: state.single, pos: state.pos };
    };
    const one = await resize(true);
    const two = await resize(false);
    check(`${engine}: resizing inline photos refreshes the open preview size and count before navigation`,
      one.single && !two.single && one.pos === '' && two.pos === '1 / 2' && two.height > one.height
      && one.top > 1000 && two.top === one.top
      && Math.abs(one.inline - one.height) < 1 && Math.abs(two.inline - two.height) < 1,
      JSON.stringify({ one, two }));
    await page.locator('.aurora-lightbox-img').click();
    const byImage = await tall.evaluate(img => document.activeElement === img);
    await tall.press('Enter');
    const reopened = await preview(page);
    await page.locator('.aurora-lightbox-next').click();
    await page.locator('.aurora-lightbox-caption').click();
    const button = await preview(page);
    await page.locator('.aurora-lightbox-stage').click({ position: { x: 5, y: 5 } });
    const byBackdrop = await tall.evaluate(img => document.activeElement === img);
    check(`${engine}: reopens at the top, buttons change images, caption stays open, image and backdrop dismiss`,
      byImage && reopened.top === 0 && button.pos === '2 / 2' && byBackdrop, JSON.stringify({ byImage, reopened, button, byBackdrop }));

    await tall.press('Enter');
    const caption = await page.locator('.aurora-lightbox-caption').evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return { x: r.left + 1, y: r.top + r.height / 2, end: el.getBoundingClientRect().right + 6 };
    });
    await page.mouse.move(caption.x, caption.y);
    await page.mouse.down();
    await page.mouse.move(caption.end, caption.y, { steps: 8 });
    await page.mouse.up();
    const selected = await page.evaluate(() => getSelection().toString());
    const open = await page.locator('#aurora-lightbox').isVisible();
    check(`${engine}: dragging a selection beyond the caption keeps the preview and selected text`,
      open && selected.includes('map'), JSON.stringify({ open, selected }));
    if (open) await page.keyboard.press('Escape');

    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    await tall.press('Enter');
    await page.keyboard.press('ArrowLeft');
    const rtl = await preview(page);
    await page.keyboard.press('ArrowRight');
    await page.locator('#gallery-last').evaluate(img => { img.hidden = true; });
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Tab');
    const single = await preview(page);
    const onClose = await page.locator('.aurora-lightbox-close').evaluate(btn => btn === document.activeElement);
    await page.keyboard.press('End');
    await tall.evaluate((img) => {
      const extra = new Image();
      extra.alt = 'A very long caption. '.repeat(100);
      extra.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="300"/>');
      img.closest('.text').append(extra);
    });
    await page.waitForFunction(() => document.querySelector('.aurora-lightbox-count').textContent === '1 / 2',
      undefined, { timeout: 3000 });
    const settled = await preview(page);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('End');
    const captionScrolled = await page.locator('.aurora-lightbox-caption').evaluate(el =>
      el === document.activeElement && el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1);
    await page.keyboard.press('Escape');
    check(`${engine}: RTL arrows follow reading order and a single image hides navigation and traps Tab on Close`,
      rtl.pos === '2 / 2' && single.single && single.pos === '' && onClose, JSON.stringify({ rtl, single, onClose }));
    check(`${engine}: a late image joins the open gallery without resetting the current scroll position`,
      settled.pos === '1 / 2' && settled.top > 1000 && settled.remaining <= 1, JSON.stringify(settled));
    check(`${engine}: a long caption is reachable by Shift+Tab and scrolls independently`, captionScrolled);
  });
}

// Chromium touch input exercises native scrolling and the passive swipe listeners together.
export async function checkGalleryTouch(page, check) {
  await withGallery(page, async (tall) => {
    await tall.tap({ position: { x: 140, y: 200 } });
    const start = await preview(page);
    const cdp = await page.context().newCDPSession(page);
    async function swipe(x, y, dx, dy) {
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', [{ x, y }]);
      for (let i = 1; i <= 10; i++) {
        await touch('touchMove', [{ x: x + dx * i / 10, y: y + dy * i / 10 }]);
        await page.waitForTimeout(20);
      }
      await page.waitForTimeout(100);
      await touch('touchEnd', []);
    }
    try {
      await swipe(180, 600, -20, -350);
      await page.waitForFunction(() => document.querySelector('.aurora-lightbox-stage').scrollTop > 0);
      const down = await preview(page);
      await swipe(310, 400, -245, 12);
      const next = await preview(page);
      await swipe(60, 400, 245, 0);
      const prev = await preview(page);
      check('Mobile 375px: vertical scrolling stays on the long image and horizontal swipes switch in both directions',
        start.width >= 343 && start.overflow <= 1 && down.pos === '1 / 2' && down.top > 100
        && next.pos === '2 / 2' && prev.pos === '1 / 2' && prev.top === 0, JSON.stringify({ start, down, next, prev }));
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
      await swipe(310, 400, -240, 0);
      const scale = await page.evaluate(() => visualViewport.scale);
      const pan = await preview(page);
      check('Mobile 375px: horizontal panning while zoomed keeps the current image',
        scale > 1 && pan.pos === '1 / 2', JSON.stringify({ scale, pan }));
    } finally {
      await cdp.send('Emulation.resetPageScaleFactor');
      await cdp.detach();
    }
  });
}
