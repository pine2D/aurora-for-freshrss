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
