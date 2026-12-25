// Recreate the mobile settings study on the original release and current checkout.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BASE, chromium, login } from '../v3-test-helpers.mjs';
import { openSettings } from '../v3-settings.mjs';
import { setSandboxLanguage } from '../sandbox/sandbox.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const study = read('settings.css');
const assets = new Map(JSON.parse(read('../../theme/metadata.json')).files.map(file =>
  [file, execFileSync('git', ['show', 'v3.2.1:theme/' + file])]));
const review = {
  title: '手机设置与管理页面',
  version: '3.2.1',
  info: '同一份合成数据，依次展示原版、上轮试排和当前实现。点击截图放大。',
  footer: 'Chromium 手机视口 · 合成数据 · 尺寸为 CSS 像素。滚动位置随字段高度略有变化。',
  scenes: [],
};

async function capture(browser, version) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 },
    isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const served = new Set();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== BASE) return route.abort();
      const file = basename(url.pathname);
      if (version === 'current' || !url.pathname.includes('/themes/Aurora/') || !assets.has(file)) return route.continue();
      served.add(file);
      return route.fulfill({ body: assets.get(file), contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript' });
    });
    await login(page);
    for (const [name, label, note, field, width, colorScheme] of [
      ['archiving', '归档', '数值和月份应留在同一行。', 'keep_period_unit', 375, 'dark'],
      ['reading', '阅读', '斜体 n 和前后文字应组成连续的句子。', 'read_when_same_title_in_feed', 375, 'dark'],
      ['category', '分类过滤', '标题和 GUID 两条规则都应能连贯阅读。', 'read_when_same_title_in_category', 375, 'light'],
      ['feed', '订阅源归档', '取消默认归档后，单位框仍应完整可见。', 'keep_period_unit', 320, 'light'],
    ]) {
      await page.setViewportSize({ width, height: 812 });
      await page.emulateMedia({ colorScheme });
      await openSettings(page, name);
      if (await page.locator('html').getAttribute('lang') !== 'en') throw Error('Expected English');
      if (version === 'study') await page.evaluate(css => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }, study);
      await page.locator('#' + field).evaluate(el => el.closest('.group-controls').scrollIntoView({ block: 'center', inline: 'start' }));
      const bytes = await page.screenshot({ animations: 'disabled' });
      let scene = review.scenes.find(s => s.label === label);
      if (!scene) {
        scene = { label, note, views: [] };
        review.scenes.push(scene);
      }
      scene.views.push({ size: width + ' × 812', src: 'data:image/png;base64,' + bytes.toString('base64') });
    }
    if (version !== 'current' && served.size !== assets.size) throw Error('Incomplete baseline assets');
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch();
try {
  setSandboxLanguage('en');
  for (const version of ['before', 'study', 'current']) await capture(browser, version);
  mkdirSync('tests/_artifacts', { recursive: true });
  const output = join(mkdtempSync('tests/_artifacts/settings-'), 'review.html');
  writeFileSync(output, read('review.html').replace('__REVIEW__', () => JSON.stringify(review)));
  console.log(output);
} finally {
  try { setSandboxLanguage('zh-cn'); } finally { await browser.close(); }
}
