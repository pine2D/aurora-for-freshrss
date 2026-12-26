// Recreate the mobile settings study on the original release and current checkout.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BASE, chromium, login } from '../v3-test-helpers.mjs';
import { handleSettingsSignals, openSettings, openPreview, useLongCaption, waitForSettingsLanguage } from '../v3-settings.mjs';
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
    await waitForSettingsLanguage(page, 'en');
    for (const [name, label, note, field, width, colorScheme, height = 812] of [
      ['archiving', '归档', '数值和月份应留在同一行。', '#keep_period_unit', 375, 'dark'],
      ['reading', '阅读', '斜体 n 和前后文字应组成连续的句子。', '#read_when_same_title_in_feed', 375, 'dark'],
      ['category', '分类过滤', '标题和 GUID 两条规则都应能连贯阅读。', '#read_when_same_title_in_category', 375, 'light'],
      ['feed', '订阅源归档', '取消默认归档后，单位框仍应完整可见。', '#keep_period_unit', 320, 'light'],
      ['search', '相对日期', '四种日期的数字和单位均应对齐。', '#date_number', 320, 'light'],
      ['tag', '过滤预览', '长按钮在标签抽屉中可以换行。', '#slider button[formaction*="viewFilter"]', 375, 'dark'],
      ['reading', '阅读选项', '已选内容需要两行时，文字仍完整可见。', '#default_view', 320, 'light'],
      ['transfer', '导入导出', '备份选项应能显示文件名、大小和日期。', '[name=sqlite]', 320, 'dark'],
      ['add', '高级订阅', '长 XPath 示例可以换行。', '#xPathToJsonGroup', 320, 'light'],
      ['stats', '统计工具栏', '长订阅源名应留出管理按钮所需的宽度。', '#feed_select', 320, 'dark'],
      ['integration', '分享方式', '选项换行后，外框和添加按钮要一起增高。', '.stick > select', 320, 'light'],
      ['feed', '横屏预览', '标题栏和预览框同时可见。内页为本地示例。', '#popup', 568, 'light', 320],
    ]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      await openSettings(page, name);
      if (name === 'stats' || name === 'integration') await useLongCaption(page, name);
      if (await page.locator('html').getAttribute('lang') !== 'en') throw Error('Expected English');
      if (version === 'study') await page.evaluate(css => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }, study);
      if (field === '#popup') await openPreview(page);
      else await page.locator(field).first().evaluate(el =>
        (el.closest('.group-controls') || el).scrollIntoView({ block: 'center', inline: 'nearest' }));
      const bytes = await page.screenshot({ animations: 'disabled' });
      let scene = review.scenes.find(s => s.label === label);
      if (!scene) {
        scene = { label, note, views: [] };
        review.scenes.push(scene);
      }
      scene.views.push({ size: width + ' × ' + height, src: 'data:image/png;base64,' + bytes.toString('base64') });
    }
    if (version !== 'current' && served.size !== assets.size) throw Error('Incomplete baseline assets');
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch(handleSettingsSignals());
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
