import { BASE } from './v3-test-helpers.mjs';

const routes = {
  category: 'subscription&a=index',
  feed: 'subscription&a=index',
  tag: 'tag&a=index',
  search: 'search&a=index',
  transfer: 'importExport&a=index',
  stats: 'stats&a=repartition&id=1',
  add: 'subscription&a=add',
};

export async function openSettings(page, name) {
  await page.goto(BASE + '/i/?c=' + (routes[name] ?? 'configure&a=' + name));
  if (name === 'tag') {
    await page.locator('a.open-slider[href*="c=tag"]').first().click();
    await page.locator('#slider.active button[formaction*="viewFilter"]').first().waitFor();
  } else if (name === 'feed' || name === 'category') {
    const href = name === 'category' ? 'c=category&a=update' : 'c=subscription&a=feed';
    await page.locator('.drop-section a.open-slider[href*="' + href + '"]').first().click();
    await page.locator('#slider.active #use_default_purge_options').uncheck();
    await page.locator('#slider #keep_period_unit').waitFor();
  } else if (name === 'add') {
    const picker = page.locator('#feed_kind');
    await picker.evaluate(el => { el.closest('details').open = true; });
    const json = await picker.locator('option[data-show~="xPathToJsonGroup"]').getAttribute('value');
    await picker.selectOption(json);
    await page.locator('#xPathToJsonGroup code').first().waitFor();
  }
}

// FreshRSS leaves parts of the translated sentence as bare text around <i>.
// Measure those fragments rather than assuming the label itself is readable.
function compoundLayout(number) {
  const label = number.parentElement;
  const group = label.closest('.group-controls').getBoundingClientRect();
  const parts = [...label.childNodes].filter(n => n.textContent.trim() && n.nodeName !== 'SELECT');
  const text = parts.flatMap(n => {
    const range = document.createRange();
    range.selectNodeContents(n);
    return [...range.getClientRects()];
  });
  const count = number.getBoundingClientRect();
  const unit = label.querySelector('select')?.getBoundingClientRect();
  const inside = r => r.width > 0 && r.left >= Math.max(0, group.left) - 1 &&
    r.right <= Math.min(document.documentElement.clientWidth, group.right) + 1;
  return text.length > 0 && text.every(r => inside(r) && r.bottom <= count.top + 1) &&
    inside(count) && (!unit || (inside(unit) && Math.abs(count.top - unit.top) <= 1 &&
      (count.right < unit.left || unit.right < count.left)));
}

export async function checkForms(page, check, locale, widths) {
  const archive = ['keep_max', 'keep_period_count'];
  const fields = {
    archiving: [...archive, 'keep_min_default'],
    reading: ['read_when_same_title_in_feed', 'keep_max_n_unread'],
    category: [...archive, 'keep_min', 'read_when_same_title_in_category', 'read_when_same_guid_in_category'],
    feed: [...archive, 'keep_min'],
  };
  for (const [name, ids] of Object.entries(fields)) {
    await openSettings(page, name);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 812 });
      const broken = [];
      for (const id of ids) {
        if (!await page.locator('#' + id).evaluate(compoundLayout)) broken.push(id);
      }
      check(`${locale} ${width}px ${name} sentences above fields and units alongside`,
        !broken.length, broken.join(', '));
    }
  }
}

export async function openPreview(page) {
  // Exercise feed.js, but never fetch a source or ask FreshRSS to fetch one.
  let intercepted = false;
  await page.route('**/*contentSelectorPreview*', route => {
    intercepted = true;
    return route.fulfill({ contentType: 'text/html', body: '<p>Sample article</p>' });
  }, { times: 1 });
  await page.locator('#popup-preview-selector').click();
  await page.frameLocator('#popup-iframe').getByText('Sample article').waitFor();
  if (!intercepted) throw Error('Expected the local preview fixture');
}

export async function checkTools(page, check, locale) {
  await page.setViewportSize({ width: 320, height: 812 });
  await openSettings(page, 'search');
  const dates = page.locator('label input[type="number"][id$="date_number"]');
  check(locale + ' all four relative dates keep their units', await dates.count() === 4 &&
    (await Promise.all((await dates.all()).map(el => el.evaluate(compoundLayout)))).every(Boolean));

  for (const [name, selector] of Object.entries({
    reading: '#default_view',
    transfer: 'select[name=sqlite]',
    add: '#xPathToJsonGroup',
    stats: '#feed_select + a.btn',
    tag: '#slider button[formaction*="viewFilter"]',
    category: '#slider button[formaction*="viewFilter"]',
    feed: '#slider button[formaction*="viewFilter"]',
  })) {
    await openSettings(page, name);
    await page.locator(selector).first().waitFor();
    const broken = await page.evaluate(selector => {
      const root = document.documentElement;
      const elements = document.querySelectorAll(selector + ', .post button[formaction*="viewFilter"], ' +
        '.post select:not([multiple]):not([size]), #feed_select, #slider.active');
      const failures = [];
      if (root.scrollWidth > root.clientWidth + 1) failures.push('page');
      for (const el of elements) {
        if (!el.offsetWidth) continue;
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.right > root.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1 ||
            (el.matches('select,button') && el.scrollHeight > el.clientHeight + 1)) {
          failures.push(el.id || el.name || el.localName);
        }
      }
      return failures;
    }, selector);
    check(locale + ' narrow ' + name + ' fields and labels fit', !broken.length, broken.join(', '));
  }

  await openPreview(page);
  for (const [width, height] of [[375, 812], [568, 320]]) {
    await page.setViewportSize({ width, height });
    const fits = await page.locator('#popup').evaluate(box => {
      const frame = box.querySelector('iframe').getBoundingClientRect();
      const close = box.querySelector('#popup-close').getBoundingClientRect();
      return box.scrollWidth <= box.clientWidth + 1 && box.scrollHeight <= box.clientHeight + 1 &&
        close.top >= 0 && close.bottom <= frame.top + 1 && frame.bottom <= box.clientHeight + 1 &&
        frame.width > box.clientWidth * 0.7 && frame.height > box.clientHeight * 0.5;
    });
    check(`${locale} ${width}×${height} selector preview fits the overlay`, fits);
  }
  await page.locator('#popup-close img').tap();
  check(locale + ' close returns to the open feed editor', !await page.locator('#popup').isVisible() &&
    await page.locator('#slider.active #feed_update').isVisible());
}
