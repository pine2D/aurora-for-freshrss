import { chromium, firefox, webkit } from '@playwright/test';
import { createReporter, login, BASE } from './v3-test-helpers.mjs';
import { setSandboxLanguage } from './sandbox/sandbox.mjs';
import { checkRtl } from './v3-rtl.mjs';
import { checkForms, checkTools, handleSettingsSignals, waitForSettingsLanguage } from './v3-settings.mjs';

const launchOptions = handleSettingsSignals();
const { check, finish } = createReporter('MOBILE SETTINGS');
async function verify(engine, locale) {
  const browser = await engine.launch(launchOptions);
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 },
      isMobile: engine !== firefox, hasTouch: true, reducedMotion: 'reduce' });
    await page.route('**/*', route => new URL(route.request().url()).origin === BASE
      ? route.continue() : route.abort());
    await login(page);
    await waitForSettingsLanguage(page, locale);
    const label = engine.name() + ' ' + locale;
    const language = await page.locator('html').getAttribute('lang');
    check(label + ' loaded the requested translation', language?.toLowerCase() === locale, language);
    if (locale === 'ar') {
      await checkRtl(page, check);
      return;
    }
    const widths = engine === chromium ? [320, 360, 375, 390, 414, 568, 840] : [320, 375];
    await checkForms(page, check, label, widths);
    await checkTools(page, check, label);
  } finally {
    await browser.close();
  }
}

// FreshRSS chooses the language before rendering the form. Restore the seed
// even if a navigation, a browser launch or an assertion fails.
try {
  setSandboxLanguage('en');
  for (const engine of [chromium, firefox, webkit]) await verify(engine, 'en');
  setSandboxLanguage('ar');
  await verify(chromium, 'ar');
} finally {
  setSandboxLanguage('zh-cn');
}
await verify(chromium, 'zh-cn');
finish();
