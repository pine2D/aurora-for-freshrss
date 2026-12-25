import { chromium, firefox, webkit } from '@playwright/test';
import { createReporter, login, BASE } from './v3-test-helpers.mjs';
import { setSandboxLanguage } from './sandbox/sandbox.mjs';
import { checkForms, checkTools } from './v3-settings.mjs';

const { check, finish } = createReporter('MOBILE SETTINGS');
async function verify(engine, locale) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 },
      isMobile: engine !== firefox, hasTouch: true, reducedMotion: 'reduce' });
    await page.route('**/*', route => new URL(route.request().url()).origin === BASE
      ? route.continue() : route.abort());
    await login(page);
    const label = engine.name() + ' ' + locale;
    const language = await page.locator('html').getAttribute('lang');
    check(label + ' loaded the requested translation', language?.toLowerCase() === locale, language);
    const widths = engine === chromium ? [320, 360, 375, 390, 414, 568, 840] : [320, 375];
    await checkForms(page, check, label, widths);
    if (engine === chromium) await checkTools(page, check, label);
  } finally {
    await browser.close();
  }
}

// FreshRSS chooses the language before rendering the form. Restore the seed
// even if a navigation, a browser launch or an assertion fails.
try {
  setSandboxLanguage('en');
  for (const engine of [chromium, firefox, webkit]) await verify(engine, 'en');
} finally {
  setSandboxLanguage('zh-cn');
}
await verify(chromium, 'zh-cn');
finish();
