import { chromium, createReporter, login, BASE } from './v3-test-helpers.mjs';
import { setSandboxLanguage } from './sandbox/sandbox.mjs';
import { checkForms, checkTools } from './v3-settings.mjs';

const { check, finish } = createReporter('MOBILE SETTINGS');
const browser = await chromium.launch();
try {
  for (const locale of ['en', 'zh-cn']) {
    setSandboxLanguage(locale);
    const page = await browser.newPage({ viewport: { width: 375, height: 812 },
      isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    try {
      await page.route('**/*', route => new URL(route.request().url()).origin === BASE
        ? route.continue() : route.abort());
      await login(page);
      const language = await page.locator('html').getAttribute('lang');
      check('FreshRSS loaded ' + locale, language?.toLowerCase() === locale, language);
      await checkForms(page, check, locale, [375, 320]);
      if (locale === 'en') await checkTools(page, check, locale);
    } finally {
      await page.close();
    }
  }
  finish();
} finally {
  try { setSandboxLanguage('zh-cn'); } finally { await browser.close(); }
}
