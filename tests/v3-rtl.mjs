import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, getOutDir } from './v3-test-helpers.mjs';
import { waitForStream } from './v3-reading-navigation.mjs';
import { checkForms } from './v3-settings.mjs';

const { files } = JSON.parse(readFileSync(new URL('../theme/metadata.json', import.meta.url)));
const expected = files.filter(file => file.endsWith('.css')).map(file => file.replace(/\.css$/, '.rtl.css'));

// Changing dir on a loaded document misses FreshRSS's server-side URL rewrite.
// Test the same contract on source imports and self-contained ZIP styles.
export async function checkRtl(page, check) {
  const out = getOutDir('tests/.shots/settings');
  // The driver's same-origin route disables HTTP caching for these request checks.
  const responses = new Map();
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.includes('/themes/Aurora/')) responses.set(path.split('/').pop(), response.status());
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const name of ['normal', 'reading', 'archiving']) {
    responses.clear();
    const path = name === 'normal' ? 'state=3' : 'c=configure&a=' + name;
    await page.goto(BASE + '/i/?' + path);
    const state = await page.evaluate(() => {
      const html = document.documentElement;
      const sheets = [...document.styleSheets].filter(sheet => sheet.href?.includes('/themes/Aurora/'));
      const loaded = sheets.every(sheet => {
        const first = sheet.cssRules[0];
        return first instanceof CSSImportRule ? first.styleSheet?.cssRules.length > 0 : !!first;
      });
      return {
        rtl: html.dir === 'rtl' && html.lang === 'ar',
        active: !!getComputedStyle(html).getPropertyValue('--bg-canvas') && loaded,
        order: sheets.map(sheet => new URL(sheet.href).pathname.split('/').pop()),
      };
    });
    const missing = expected.filter(file => responses.get(file) !== 200);
    check('Arabic ' + name + ' loads all RTL styles in manifest order', state.rtl && state.active &&
      !missing.length && state.order.join() === expected.join(), JSON.stringify({ ...state, missing }));
    if (name === 'normal') {
      await waitForStream(page);
      await page.screenshot({ path: join(out, 'ar-list.png') });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('#stream .flux_header').first().click();
      await page.locator('.flux.current.active article').first().waitFor();
      const single = await page.evaluate(() => !document.documentElement.classList.contains('aurora-3pane') &&
        !document.querySelector('#aurora-splitter')?.offsetWidth &&
        getComputedStyle(document.querySelector('.flux.current.active article')).position !== 'fixed');
      check('Arabic desktop opens the article inline', single);
      await page.screenshot({ path: join(out, 'ar-desktop.png') });
      await page.setViewportSize({ width: 375, height: 812 });
    } else {
      const target = name === 'archiving' ? '#keep_period_unit' : '#read_when_same_title_in_feed';
      await page.locator(target).evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await page.screenshot({ path: join(out, 'ar-' + name + '.png') });
    }
  }
  await checkForms(page, check, 'Chromium ar', [320, 375]);
}
