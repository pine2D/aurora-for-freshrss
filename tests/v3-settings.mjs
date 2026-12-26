import { expect } from '@playwright/test';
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

// Let both entry points restore the seed language on ordinary interruptions.
// Playwright otherwise exits the process before the caller's finally block.
export function handleSettingsSignals() {
  process.on('SIGINT', () => { process.exitCode = 130; });
  process.on('SIGTERM', () => { process.exitCode = 143; });
  return { handleSIGINT: false, handleSIGTERM: false };
}

// A CLI update writes the user configuration immediately, but PHP's web
// workers may still render the previous language from their opcode cache.
export async function waitForSettingsLanguage(page, locale) {
  const language = async () => (await page.locator('html').getAttribute('lang'))?.toLowerCase();
  if (await language() === locale) return;
  await expect.poll(async () => {
    await page.reload();
    return language();
  }, { timeout: 7000 }).toBe(locale);
}

export async function openSettings(page, name) {
  if (process.exitCode) throw new Error('Settings run interrupted');
  await page.goto(BASE + '/i/?c=' + (routes[name] ?? 'configure&a=' + name));
  if (name === 'tag' || name === 'feed' || name === 'category') {
    // extra.js can retry initialization after load. An early click follows
    // the link to a standalone edit page instead of opening the slider.
    await page.waitForFunction(() => window.context && typeof window.open_slider_listener === 'function' &&
      window.onclick === window.open_slider_listener);
  }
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
    return [...range.getClientRects()].filter(r => r.width);
  });
  const count = number.getBoundingClientRect();
  const select = label.querySelector('select');
  const unit = select?.getBoundingClientRect();
  const box = label.querySelector('input[type="checkbox"]')?.getBoundingClientRect();
  const inside = r => r.width > 0 && r.left >= Math.max(0, group.left) - 1 &&
    r.right <= Math.min(document.documentElement.clientWidth, group.right) + 1;
  const usable = el => el.clientWidth >= 64 && parseFloat(getComputedStyle(el).fontSize) >= 16 &&
    el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
  const separate = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  // Split text columns restart at the top of a previous fragment. A normal
  // inline sentence stays on the same line or moves down. Compare against
  // the prior midpoint to allow mixed fonts to have different ascents.
  return text.length > 0 && text.every((r, i) => inside(r) && r.bottom <= count.top + 1 &&
    (!i || r.bottom > text[i - 1].top + text[i - 1].height / 2) && (!box || separate(r, box))) &&
    (!box || (inside(box) && separate(box, count))) && inside(count) &&
    usable(number) &&
    (number.id === 'keep_period_count' || number.id.endsWith('date_number')
      ? !!unit && usable(select) && inside(unit) && separate(count, unit) &&
        Math.abs(count.top + count.bottom - unit.top - unit.bottom) <= 2
      : !unit);
}

async function exercise(page, check, label, name) {
  const reading = name === 'reading';
  const field = page.locator(reading ? '#read_when_same_title_in_feed' : '#keep_period_count');
  const toggle = page.locator(reading ? '#enable_read_when_same_title_in_feed' : '#enable_keep_period');
  if (!await toggle.isChecked()) await toggle.tap();
  await field.tap();
  await field.fill('37');
  const unit = page.locator('#keep_period_unit');
  if (!reading) {
    await unit.tap();
    await page.keyboard.press('Escape');
    await unit.selectOption('P1W');
  }
  check(label + ' ' + name + ' editable controls', await toggle.isChecked() &&
    await field.inputValue() === '37' && (reading || await unit.inputValue() === 'P1W'));
  if (name === 'category' || name === 'feed') {
    await page.locator('#use_default_purge_options').tap();
    check(label + ' ' + name + ' restores defaults', !await unit.isVisible());
  }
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
      await page.setViewportSize({ width, height: width === 568 ? 320 : 812 });
      const broken = [];
      for (const id of ids) {
        if (!await page.locator('#' + id).evaluate(compoundLayout)) broken.push(id);
      }
      check(`${locale} ${width}px ${name} sentences above fields and units alongside`,
        !broken.length, broken.join(', '));
    }
    if (name === 'archiving' && widths.includes(840)) {
      await page.setViewportSize({ width: 841, height: 812 });
      check(locale + ' 841px restores the desktop form columns', await page.locator('#keep_max').evaluate(el => {
        const group = el.closest('.form-group');
        const title = group.querySelector('.group-name').getBoundingClientRect();
        const fields = group.querySelector('.group-controls').getBoundingClientRect();
        return title.right <= fields.left && title.top < fields.bottom;
      }));
    }
    await page.setViewportSize({ width: 320, height: 812 });
    await exercise(page, check, locale, name);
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

export async function useLongCaption(page, name) {
  // Only change the displayed caption. A selection change would navigate.
  const select = page.locator(name === 'stats' ? '#feed_select' : '.stick > select').first();
  await select.evaluate(el => {
    el.selectedOptions[0].textContent = 'Browser Engineering Weekly Reports and Technology';
  });
  return select;
}

export async function checkTools(page, check, locale) {
  await page.setViewportSize({ width: 320, height: 812 });
  await openSettings(page, 'search');
  const dates = page.locator('label input[type="number"][id$="date_number"]');
  check(locale + ' all four relative dates keep their units', await dates.count() === 4 &&
    (await Promise.all((await dates.all()).map(el => el.evaluate(compoundLayout)))).every(Boolean));

  for (const [name, selector] of Object.entries({
    display: '#language',
    integration: '.stick > select',
    shortcut: 'input[list="keys"]',
    queries: '#new_name',
    privacy: '#retrieve_extension_list',
    system: 'select[data-name="max-registrations"]',
    reading: '#default_view',
    transfer: 'select[name=sqlite]',
    add: '#xPathToJsonGroup',
    stats: '#feed_select + a.btn',
    tag: '#slider button[formaction*="viewFilter"]',
    category: '#slider button[formaction*="viewFilter"]',
    feed: '#slider button[formaction*="viewFilter"]',
  })) {
    await openSettings(page, name);
    await page.locator(selector).first().waitFor({ timeout: 5000 });
    if (name === 'system') await page.locator(selector).selectOption('2');
    if (name === 'stats' || name === 'integration') {
      const select = await useLongCaption(page, name);
      const fits = await select.evaluate(el => {
        const box = el.parentElement.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const buttons = [...el.parentElement.querySelectorAll('.btn')];
        return parseFloat(getComputedStyle(el).fontSize) >= 16 &&
          r.top >= box.top - 1 && r.bottom <= box.bottom + 1 &&
          buttons.length > 0 && buttons.every(button => {
            const rect = button.getBoundingClientRect();
            return rect.width >= 32 && (rect.right <= r.left || rect.left >= r.right) &&
              button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1;
          });
      });
      check(locale + ' ' + name + ' long selection and adjacent actions fit', fits);
    }
    const broken = await page.evaluate(selector => {
      const root = document.documentElement;
      const elements = document.querySelectorAll(selector + ', #feed_select, #slider.active, ' +
        '.post :is(input, textarea, select, button, a.btn, .help code)');
      const failures = [];
      if (!document.querySelector(selector)?.offsetWidth) failures.push('missing field');
      if (root.scrollWidth > root.clientWidth + 1) failures.push('page');
      for (const el of elements) {
        if (!el.offsetWidth) continue;
        // The article icon matrix scrolls within one field. Bring each
        // checkbox into view and check it against that field as well.
        const scroll = el.closest('table.config-articleicons')?.parentElement;
        if (scroll && getComputedStyle(scroll).overflowX === 'auto') {
          el.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'instant' });
        }
        const bounds = scroll?.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const editable = el.matches('textarea, select, input:not([type=checkbox],[type=radio],[type=file],[type=submit],[type=button])');
        const action = el.matches('button, a.btn, select:not([multiple]):not([size])');
        // Long values can scroll inside a text field. The field itself must fit.
        if (r.left < Math.max(0, bounds?.left ?? 0) - 1 ||
            r.right > Math.min(root.clientWidth, bounds?.right ?? root.clientWidth) + 1 ||
            (editable && parseFloat(getComputedStyle(el).fontSize) < 16) ||
            (action && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) ||
            (el.matches('#slider, fieldset') && el.scrollWidth > el.clientWidth + 1)) {
          failures.push(el.id || el.name || el.localName);
        }
      }
      return failures;
    }, selector);
    check(locale + ' narrow ' + name + ' fields and labels fit', !broken.length, broken.join(', '));
    if (name === 'add') {
      const picker = page.locator('#feed_kind');
      await picker.selectOption(await picker.locator('option[data-show="html_xpath"]').first().getAttribute('value'));
      const xpath = page.locator('#html_xpath');
      await xpath.waitFor();
      check(locale + ' HTML/XML XPath examples fit', await xpath.evaluate(el =>
        el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= document.documentElement.clientWidth + 1));
    }
  }

  await openPreview(page);
  for (const [width, height] of [[320, 812], [375, 812], [568, 320]]) {
    await page.setViewportSize({ width, height });
    const fits = await page.locator('#popup').evaluate(box => {
      const content = box.querySelector('#popup-content').getBoundingClientRect();
      const frame = box.querySelector('iframe').getBoundingClientRect();
      const close = box.querySelector('#popup-close').getBoundingClientRect();
      return box.scrollWidth <= box.clientWidth + 1 && box.scrollHeight <= box.clientHeight + 1 &&
        close.top >= 0 && close.bottom <= frame.top + 1 && frame.bottom <= content.bottom + 1 &&
        frame.left >= content.left - 1 && frame.right <= content.right + 1 &&
        frame.width > box.clientWidth * 0.7 && frame.height > box.clientHeight * 0.5;
    });
    check(`${locale} ${width}×${height} selector preview fits the overlay`, fits);
  }
  await page.locator('#popup-close img').tap();
  check(locale + ' close returns to the open feed editor', !await page.locator('#popup').isVisible() &&
    await page.locator('#slider.active #feed_update').isVisible());
}
