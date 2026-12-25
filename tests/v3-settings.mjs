import { BASE } from './v3-test-helpers.mjs';

export async function openSettings(page, name) {
  const editor = name === 'category' || name === 'feed';
  await page.goto(BASE + '/i/?c=' + (editor ? 'subscription&a=index' : 'configure&a=' + name));
  if (!editor) return;
  const href = name === 'category' ? 'c=category&a=update' : 'c=subscription&a=feed';
  await page.locator('.drop-section a.open-slider[href*="' + href + '"]').first().click();
  const toggle = page.locator('#slider.active #use_default_purge_options');
  await toggle.uncheck();
  await page.locator('#slider #keep_period_unit').waitFor();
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
