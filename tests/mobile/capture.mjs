// Run with the synthetic Chinese sandbox. Baseline requests are served
// from the release tag without switching the checkout or changing the mount.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BASE, chromium, login } from '../v3-test-helpers.mjs';
import { waitForStream } from '../v3-reading-navigation.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const reference = read('reference.css') + '\n' + read('controls.css');
const assets = new Map(JSON.parse(read('../../theme/metadata.json')).files.map(file =>
  [file, execFileSync('git', ['show', 'v3.2.0:theme/' + file])]));
const versions = ['before', 'design', 'after'];
const batch = process.argv[2] ?? '2';
const titles = {
  2: '第二批 · 文章底栏',
  3: '第三批 · 列表与导航',
  4: '第四批 · 菜单与正文',
  both: '第三、四批 · 手机列表、菜单与正文',
};
if (!Object.hasOwn(titles, batch)) throw Error('Unknown comparison batch');
const review = { title: titles[batch], scenes: [] };

// Recreate the transient A/B study using the unmodified 3.2.0 markup.
async function sketch(page, detail) {
  await page.evaluate(({ css, detail }) => {
    if (!document.adoptedStyleSheets.length) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [sheet];
    }
    document.documentElement.classList.add('mobile-study');
    for (const f of document.querySelectorAll('article.flux_content > footer')) {
      const ul = f.querySelector(':scope > ul.bottom');
      if (!ul || !f.offsetWidth) continue;
      const d = f.parentElement.querySelector('.content header .subtitle .date');
      const stamp = el => el?.innerText.trim().replace(/\s+/g, ' ');
      const dup = d?.offsetWidth && stamp(d) && stamp(d) === stamp(ul.querySelector('li.date time'));
      f.classList.add('mready');
      f.classList.toggle('dup', !!dup);
      f.classList.toggle('detail', detail);
      f.classList.toggle('wide', ul.clientWidth >= 640);
      for (const li of ul.children) {
        const ctl = li.querySelector(':scope > a, :scope > .dropdown > .dropdown-toggle');
        if (!ctl?.querySelector('img,svg') || !li.matches('.manage,.tags,.labels,.share,.link,.mark-previous-as-read')) continue;
        if (ctl.getAttribute('aria-label') || ctl.title || ctl.textContent.trim()) li.classList.add('m-action');
      }
    }
  }, { css: reference, detail });
}

async function scanScenes(page, go, snap) {
  await snap('390 · 列表', '对比来源名称、收藏按钮和顶部工具栏。两行标题保留原有宽度。', 390, 844);
  await snap('320 · 窄屏', '窄屏保留八个工具，检查长来源和时间是否挤在一起。', 320, 640);
  await snap('375 · 深色', '查看深色背景上的来源、日期和未收藏星标。', 375, 812, null, true);
  await page.locator('#nav_menu_toggle_aside button').click();
  await page.locator('#aside_feed.visible').waitFor();
  await snap('订阅抽屉', '文件夹展开按钮和订阅行扩大了点击范围。', 375, 812);
  await page.locator('#aside_feed').evaluate(drawer => {
    drawer.dir = 'rtl';
    drawer.querySelector('.tree-folder.category > a.tree-folder-title:has(> button) > .title').textContent =
      'تصميم واجهات المستخدم وقراءة المقالات على الشاشات الصغيرة';
  });
  await snap('抽屉 · 从右到左', '模拟从右到左的抽屉和长分类名。查看右侧展开箭头、左侧未读圆点和子项缩进。', 375, 812);
  await page.locator('#aside_feed + a.close-aside').click({ position: { x: 350, y: 400 } });
  await page.locator('#toggle-search').click();
  await page.locator('#dropdown-search-wrapper input[type="search"]').waitFor();
  await snap('搜索', '检查输入框、提交按钮和焦点。', 375, 812);
  await go('&a=global');
  await page.locator('main.global .item-title.open-panel').first().waitFor();
  await snap('全局视图', '订阅名称可以整行点按。相邻两条链接的点击范围互不重叠。', 390, 844);
}

async function controlScenes(page, go, snap) {
  await page.setViewportSize({ width: 390, height: 844 });
  await go();
  await waitForStream(page);
  await page.locator('#toggle-aurora-more').click();
  await page.locator('#aurora-mobile-more-wrap .dropdown-menu').waitFor();
  await snap('更多菜单', '查看顶栏和翻篇栏所在区域。点菜单外的遮罩即可关闭。', 390, 844);
  await page.locator('#aurora-mobile-more-wrap a[href="#dropdown-sort"]').click();
  await page.locator('#nav_menu_sort .dropdown-menu').waitFor();
  await snap('二级菜单 · 排序', '查看排序面板右上角。「更多」按钮应完全被遮住，首行可正常点按。', 390, 844);
  await page.keyboard.press('Escape');
  const row = page.locator('#stream > .flux').first();
  await row.locator('.flux_header').click();
  const footer = row.locator('article > footer');
  const center = el => el.scrollIntoView({ block: 'center' });
  await footer.locator('.mark-previous-as-read').waitFor();
  const copy = row.locator('.aurora-copy-btn').first();
  await copy.evaluate(center);
  await snap('复制代码', '检查长代码第一行及其右上方的复制按钮。', 390, 844);
  await footer.evaluate(center);
  await footer.locator('.labels .dropdown-toggle').click();
  await footer.locator('.labels input.newTag').focus();
  await snap('我的标签', '检查背景遮罩、输入框、加号按钮和可勾选的标签。', 390, 844);
  await snap('标签 · 深色', '暗色遮罩随主题配色切换，焦点保留在输入框。', 390, 844, null, true);
  await snap('横屏 · 我的标签', '在 320 像素高的横屏上，输入框和所有标签共用面板内的一条滚动区域。', 568, 320);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await go();
  await waitForStream(page);
  const short = page.locator('#stream .flux').filter({ hasText: '13 标签' }).first();
  await short.locator('.flux_header').click();
  const tags = short.locator('article .content .list-tags');
  await tags.evaluate(center);
  await snap('文章标签', '比较标签文字、点按范围与换行间距。', 390, 844);
  await tags.locator('.dropdown-toggle').click();
  await snap('文内弹出菜单', '文内弹出菜单继续贴近标签，背景保持透明。', 390, 844);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 667, height: 375 });
  await short.locator('article > footer .tags .dropdown-toggle').click();
  await short.locator('article > footer .tags .dropdown-menu').waitFor();
  await snap('横屏 · 长菜单', '横屏下可在菜单内滚动，首尾两项都能点到。', 667, 375);
  await page.setViewportSize({ width: 390, height: 844 });
  await go('&a=global');
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
    await page.locator('main.global .box.category .box-title a.open-panel').first().click();
    await page.locator('#panel.visible .flux').first().waitFor();
    await snap('全局面板', '在 Chromium 中模拟底部 34 像素安全区，比较面板下缘。', 390, 844);
  } finally {
    await session.detach();
  }
}

async function capture(browser, version) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  try {
    const served = new Set();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== BASE) return route.abort();
      const name = basename(url.pathname);
      if (version === 'after' || !url.pathname.includes('/themes/Aurora/') || !assets.has(name)) return route.continue();
      served.add(name);
      return route.fulfill({ body: assets.get(name), contentType: name.endsWith('.css') ? 'text/css' : 'text/javascript' });
    });
    await login(page);
    const go = (path = '') => page.goto(BASE + '/i/?state=3' + path, { waitUntil: 'networkidle' });
    await go();
    await waitForStream(page);
    if (version !== 'after' && served.size !== assets.size) throw Error('Incomplete release assets: ' + [...served]);
    const settle = () => page.evaluate(() => new Promise(r =>
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    async function snap(label, note, width, height, footer, dark = false, detail = false) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
      if (version === 'design') await sketch(page, detail);
      await settle();
      if (footer) await footer.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await settle();
      let scene = review.scenes.find(s => s.label === label);
      if (!scene) {
        scene = { label, note, views: [] };
        review.scenes.push(scene);
      }
      const size = footer ? '底栏 ' + await footer.evaluate(el => el.offsetHeight) + ' px' : width + ' × ' + height;
      const src = 'data:image/png;base64,' + (await page.screenshot({ animations: 'disabled', scale: 'css' })).toString('base64');
      scene.views.push({ size, src });
    }

    if (batch !== '2') {
      // Opening an entry changes its read state on the server. Prime the
      // two samples first so all three columns show the same unread counts.
      if (version === 'before' && batch !== '3') {
        for (const sample of [page.locator('#stream > .flux').first(),
          page.locator('#stream > .flux').filter({ hasText: '13 标签' }).first()]) {
          if (!await sample.evaluate(row => row.classList.contains('not_read'))) continue;
          await sample.locator('.flux_header').click();
          await page.waitForSelector('#stream .current.active:not(.not_read)');
        }
        await go();
        await waitForStream(page);
      }
      if (batch !== '4') await scanScenes(page, go, snap);
      if (batch !== '3') await controlScenes(page, go, snap);
      return;
    }

    const row = page.locator('#stream > .flux').first();
    await row.locator('.flux_header').click();
    const footer = row.locator('article > footer');
    const mark = footer.locator('.mark-previous-as-read a');
    await mark.waitFor();
    await page.waitForSelector('#stream .current.active:not(.not_read)');
    await snap('390 · 文末', '对照七个原生操作的排列，底部翻篇导航保持常驻。', 390, 844, footer);
    await snap('320 · 窄屏', '重点查看最小宽度下的热区和最后一个原文链接。', 320, 640, footer);
    await snap('390 · 深色', '保持深色阅读背景、分隔线和按钮层次。', 390, 844, footer, true);
    await snap('667 · 横屏', '有足够空间时重新显示标签、分享和扩展文字。', 667, 375, footer);
    await footer.evaluate(f => {
      const labels = ['My labels', 'Article tags', 'Share'];
      f.querySelectorAll('ul.bottom > li > .dropdown > .dropdown-toggle > .dropdown-label')
        .forEach((el, i) => { el.textContent = labels[i]; });
    });
    await snap('423 · 英文标签', '在中文模板上替换三处菜单文案，复现来图的英文长度。', 423, 898, footer);
    await mark.evaluate(a => {
      context.extensions.MarkPreviousAsRead.enable_warning_popup = false;
      a.replaceChildren(...a.childNodes);
    });
    await snap('确认关闭', '在本页模拟扩展关闭确认。批量已读留字，避免和回顶箭头混淆。', 390, 844, footer, false, true);
    await footer.evaluate(f => { f.closest('article').querySelector('.subtitle .date').hidden = true; });
    await snap('唯一日期', '模拟文首时间不可见，文末保留完整时间。', 390, 844, footer, false, true);
    await footer.evaluate(f => {
      f.closest('article').querySelector('.subtitle .date').hidden = false;
      document.documentElement.style.fontSize = '26px';
      f.querySelector('.mark-previous-as-read a').lastChild.textContent = 'Marcar todas las entradas anteriores como leídas';
    });
    await snap('320 · 大字', '模拟西语长文案和放大字号，检查分行后的行距与分隔线。', 320, 640, footer, false, true);
    await footer.evaluate(f => {
      const actions = f.querySelectorAll('ul.bottom > :is(.manage,.labels,.tags,.share)');
      for (const li of [...actions].slice(1)) li.hidden = true;
    });
    await snap('320 · 精简操作', '模拟只剩一个前置按钮。批量已读和原文链接仍应并排。', 320, 640, footer, false, true);
    await go('&a=reader');
    const first = page.locator('#stream article > footer').first();
    await first.locator('.mark-previous-as-read').waitFor();
    await snap('阅读视图', '四个操作能排下时，实际版本保留完整的批量已读文字。', 375, 812, first);
    await go('&a=global');
    await page.locator('main.global .box.category').filter({ hasText: '少数派精选' }).first().locator('.box-title a.open-panel').click();
    await page.locator('#panel .flux').filter({ hasText: '深入打磨 CSS 单引擎主题' }).first().locator('.flux_header').click();
    const panel = page.locator('#panel .flux.current.active > article > footer');
    await panel.locator('.mark-previous-as-read').waitFor();
    await snap('全局面板', '底栏按面板里的可用宽度排列。', 375, 812, panel);
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch();
try {
  for (const version of versions) await capture(browser, version);
  const base = 'tests/_artifacts';
  mkdirSync(base, { recursive: true });
  const output = join(mkdtempSync(join(base, 'mobile-')), 'review.html');
  const html = read('review.html').replace('__REVIEW__', () => JSON.stringify(review));
  writeFileSync(output, html);
  for (const s of review.scenes) console.log(s.label, s.views.map(v => v.size).join(' / '));
  console.log(output);
} finally {
  await browser.close();
}
