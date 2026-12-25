import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStaticCheck, STATIC_RULE_COUNT } from './v3-static-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REAL_THEME = join(ROOT, 'theme');
const REAL_TOKENS = readFileSync(join(REAL_THEME, '02-tokens.css'), 'utf8');

function withTempTheme(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'aurora-static-test-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content, 'utf8');
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function makeManifest(fileNames) {
  return JSON.stringify({ name: 'Test', version: '3.0.0', files: fileNames }, null, 2);
}

test('real theme/ passes all 17 static gate rules with 0 errors', () => {
  const res = runStaticCheck(REAL_THEME, { requireTokensContrast: true, requireHostContracts: true });
  assert.deepEqual(res.errors, []);
  assert.equal(res.filesChecked, 8);
});

test('Rule 1: rejects existing _frss.css, missing manifest files, and malformed metadata roots', () => {
  // Real _frss.css file present -> triggers explicit _frss.css disallow rule (not merely missing file)
  withTempTheme({
    'metadata.json': makeManifest(['_frss.css', 'missing.css']),
    '_frss.css': 'body { margin: 0; }',
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('_frss.css must NOT be loaded')));
    assert.ok(errors.some((e) => e.includes('listed file missing: theme/missing.css')));
  });

  // Null root and object-typed files return structured errors instead of throwing TypeError
  withTempTheme({ 'metadata.json': 'null' }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('JSON object')));
  });

  withTempTheme({ 'metadata.json': JSON.stringify({ files: {} }) }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('files array missing or empty')));
  });
});

test('Rule 1: Aurora needs current RTL entries even when the manifest lists only LTR files', () => {
  withTempTheme({
    'metadata.json': JSON.stringify({ name: 'Aurora', files: ['a.css', 'b.css'] }),
    'a.css': 'body { color: teal; }',
    'a.rtl.css': '@import "a.css?v=000000000000";\n',
    'b.css': 'body { margin: 0; }',
  }, dir => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some(e => e.includes('a.rtl.css')));
    assert.ok(errors.some(e => e.includes('b.rtl.css')));
  });
});

test('Rule 2: catches broken CSS syntax via PostCSS parse error', () => {
  withTempTheme({
    'metadata.json': makeManifest(['broken.css']),
    'broken.css': 'body { color: #111;',
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('CSS parse error in theme/broken.css'));
  });
});

test('Rule 3 & 4 & 5: rejects dead non-darkMode_auto classes, ambiguous starred.svg, external @import', () => {
  withTempTheme({
    'metadata.json': makeManifest(['a.css']),
    'a.css': `
      @import url("https://fonts.example.com/a.css");
      html.darkMode_on body { color: #000; }
      html.darkMode_dark body { color: #000; }
      img[src$="starred.svg"] { opacity: 1; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('external @import')));
    assert.ok(errors.some((e) => e.includes('darkMode_on')));
    assert.ok(errors.some((e) => e.includes('darkMode_dark')));
    assert.ok(errors.some((e) => e.includes('starred.svg')));
  });

  withTempTheme({
    'metadata.json': makeManifest(['a.css']),
    'a.css': `
      html.darkMode_auto body { color: #000; }
      img[src$="/starred.svg"] { opacity: 1; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.deepEqual(errors, []);
  });
});

test('Rule 6: rejects disallowed !important (incl. not print, screen/print, MQ4 or/not reduced-motion, :not(.no-mobile)) while permitting print-only, mobile hooks & reduced-motion: reduce', () => {
  withTempTheme({
    'metadata.json': makeManifest(['01-mechanics.css', '04-components.css']),
    '01-mechanics.css': `
      .btn:not(.no-mobile) { color: red !important; }
      .only-mobile { display: none !important; }
    `,
    '04-components.css': `
      .btn { color: #111 !important; }
      @media not print { .btn { background: #fff !important; } }
      @media screen, print { .btn { border-color: #000 !important; } }
      @media (prefers-reduced-motion: no-preference) { .btn { opacity: 1 !important; } }
      @media (prefers-reduced-motion: reduce) or (min-width: 0px) { .btn { margin: 0 !important; } }
      @media (not (prefers-reduced-motion: reduce)) { .btn { padding: 0 !important; } }
      @media screen and (not (prefers-reduced-motion: reduce)) { .btn { border: 0 !important; } }
      @media print { .btn { color: #000 !important; } }
      @media only print and (color) { .btn { background: #fff !important; } }
      @media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; } }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 8, `Expected 8 disallowed !important errors, got: ${errors.join(' | ')}`);
    assert.ok(errors.every((e) => e.includes('disallowed !important')));
  });
});

test('Rule 7: catches coexisting .active inversions & nested @media, skips mutually exclusive :not(.active)', () => {
  // Coexisting ancestor/subject attributes outranking .active -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        #aside_feed li.item.feed[data-unread="1"]:not(.empty) > a.item-title { background: #eee; }
        #aside_feed li.item.feed.active > a.item-title { background: #0a0; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('specificity inversion') && e.includes('.active')));
  });

  // Coexisting subject conditions outranking .active -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        ul.manage-list button.switch[data-ready="1"]:not([disabled]) { background: #666; }
        ul.manage-list button.switch.active { background: #111; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('specificity inversion') && e.includes('.active')));
  });

  // Nested @media rule covered by outer @media base rule -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        @media screen {
          .tab[data-ready]:not([disabled]) { color: #666; }
          @media (max-width: 840px) {
            .tab.active { color: #111; }
          }
        }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('specificity inversion') && e.includes('.tab.active')));
  });

  // Mutually exclusive :not(.active) vs .active on same element -> MUST PASS (cannot both match)
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        ul.manage-list button.switch:not([disabled]):not(.active) { background: #666; }
        ul.manage-list button.switch.active { background: #111; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.deepEqual(errors, []);
  });

  // Negation inside :has(...) applies to child, NOT parent -> still an inversion -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        .row:has(> .child:not(.active)) { background: #eee; }
        .row.active { background: #0a0; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('specificity inversion') && e.includes('.row.active')));
  });

  // Ancestor :not(.active) vs .active can match nested folders simultaneously -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        .folder[data-ready]:not(.active) .btn { color: #666; }
        .folder.active .btn { color: #111; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.ok(errors.some((e) => e.includes('specificity inversion') && e.includes('.folder.active .btn')));
  });

  // Wrapping multi-condition base in :where() -> MUST PASS
  withTempTheme({
    'metadata.json': makeManifest(['05-views.css']),
    '05-views.css': `
      @layer views {
        :where(ul.manage-list button.switch[data-ready="1"]:not([disabled])) { background: #666; }
        ul.manage-list button.switch.active { background: #111; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.deepEqual(errors, []);
  });
});

test('Rule 8: enforces per-container, descendant-safe, media-compatible :focus-within box-shadow reset', () => {
  // Component A resets input:focus, Component B forgets -> MUST FAIL for Component B
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp-a .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-a .stick > input:focus { box-shadow: none; }
      .comp-b .stick:focus-within { box-shadow: 0 0 0 3px green; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('.comp-b .stick:focus-within'));
  });

  // Direct child `.comp > input:focus` only targets a sibling of `.stick`, NOT inside `.stick` -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp > input:focus { box-shadow: none; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('.comp .stick:focus-within'));
  });

  // Reset hidden inside @media print cannot satisfy screen/unconditional :focus-within -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp .stick:focus-within { box-shadow: 0 0 0 3px green; }
      @media print { .comp .stick > input:focus { box-shadow: none; } }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
  });

  // Nested @media print inside the reset rule itself MUST ALSO FAIL
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp .stick > input:focus { @media print { box-shadow: none; } }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
  });

  // Adjacent sibling `+ input:focus` and negated `input:not(:focus)` MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp-s .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-s .stick + input:focus { box-shadow: none; }
      .comp-n .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-n .stick > input:not(:focus) { box-shadow: none; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 2);
  });

  // Sibling unrelated widget under same parent must NOT satisfy .stick:focus-within
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      main.prompt .stick:focus-within { box-shadow: 0 0 0 3px green; }
      main.prompt .other-box input:focus { box-shadow: none; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
  });

  // Button-only reset without input/select/textarea reset -> MUST FAIL
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp-c .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-c .stick > button:focus { box-shadow: none; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
  });

  // Valid descendant, exact host, and `.stick:focus-within > input:focus` resets -> MUST PASS
  withTempTheme({
    'metadata.json': makeManifest(['04-components.css']),
    '04-components.css': `
      .comp-a .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-a input:focus { box-shadow: none; }
      .comp-b .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-b .stick:focus-within > input:focus { box-shadow: none; }
      .comp-c .stick:focus-within { box-shadow: 0 0 0 3px green; }
      .comp-c .stick > select:focus { box-shadow: none; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.deepEqual(errors, []);
  });
});

test('Rule 9: catches undefined var(--*) without fallback and accepts fallback', () => {
  withTempTheme({
    'metadata.json': makeManifest(['a.css']),
    'a.css': `
      :root { --known: #111; }
      .a { color: var(--known); background: var(--fallback-ok, #fff); border-color: var(--missing-var); }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('--missing-var'));
  });
});

test('Rule 10: rejects transition: all, implicit all, and drawer/slider width transitions', () => {
  withTempTheme({
    'metadata.json': makeManifest(['a.css']),
    'a.css': `
      .a { transition: all 150ms ease; }
      .b { transition: 150ms ease; }
      .aside { transition: width 150ms ease; }
      :is(#slider) { transition-property: width; }
      .aside::before { transition: width 150ms ease; }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 4);
    assert.ok(errors.every((e) => !e.includes('.aside::before')));
  });
});

test('Rule 11: catches invalid JS syntax in manifest .js files', () => {
  withTempTheme({
    'metadata.json': makeManifest(['broken.js']),
    'broken.js': 'function nope( { return 1; }',
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('JS syntax error'));
  });
});

test('Rule 12: rejects low-contrast tokens, descendant-scoped dark tokens, and malformed rgb() values', () => {
  const brokenLight = REAL_TOKENS.replace('--text-muted:       #666054;', '--text-muted:       #CCCCCC;');
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': brokenLight,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('Light (:root)') && e.includes('--text-muted')));
  });

  const brokenDark = REAL_TOKENS.replace('--accent-solid-hover: #2C8162;', '--accent-solid-hover: #55CC99;');
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': brokenDark,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('Dark (html.darkMode_auto)') && e.includes('--accent-solid-hover')));
  });

  // Moving dark --text-primary into a descendant rule `html.darkMode_auto .reader` must NOT count as global token
  const scopedDark = REAL_TOKENS
    .replace('--text-primary:     #E8E3D9; /* on #1D1B18: 13.44:1 */', '')
    .replace(
      'color-scheme: dark;\n    }',
      'color-scheme: dark;\n    }\n    html.darkMode_auto .reader { --text-primary: #E8E3D9; }'
    );
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': scopedDark,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('Dark (html.darkMode_auto)') && e.includes('--text-primary')));
  });

  // Malformed rgb(1..0, 96, 84) must fail instead of silently passing via NaN
  const malformedRgb = REAL_TOKENS.replace('--text-muted:       #666054;', '--text-muted:       rgb(1..0, 96, 84);');
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': malformedRgb,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('unparseable token pair') && e.includes('--text-muted')));
  });

  // Token hidden inside nested `@media print` within `html.darkMode_auto` must NOT satisfy screen contrast
  const printOnlyDarkFg = REAL_TOKENS
    .replace('--text-primary:     #E8E3D9; /* on #1D1B18: 13.44:1 */', '@media print { --text-primary: #E8E3D9; }');
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': printOnlyDarkFg,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('Dark (html.darkMode_auto)') && e.includes('--text-primary')));
  });

  // Token wrapped inside `@supports not (display: grid)` must NOT override bad base dark contrast
  const supportsSmuggledDarkFg = REAL_TOKENS
    .replace('--text-primary:     #E8E3D9; /* on #1D1B18: 13.44:1 */', '--text-primary:     #1E1C19;') +
    '\n@media screen and (prefers-color-scheme: dark) { @supports not (display: grid) { html.darkMode_auto { --text-primary: #E8E3D9; } } }\n';
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': supportsSmuggledDarkFg,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('Dark (html.darkMode_auto)') && e.includes('--text-primary')));
  });

  // Active `@supports (display: grid)` redefining a guarded token to a low-contrast color after valid base tokens MUST fail closed
  const activeSupportsBadLightFg = REAL_TOKENS +
    '\n@layer tokens { @supports (display: grid) { :root { --text-primary: #FBF9F4; } } }\n';
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': activeSupportsBadLightFg,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('disallowed @supports conditional wrapper') && e.includes('--text-primary')));
  });

  // CSS-nested `@supports (display: grid)` INSIDE `:root` redefining a guarded token MUST ALSO fail closed
  const nestedSupportsBadLightFg = REAL_TOKENS +
    '\n@layer tokens { :root { @supports (display: grid) { --text-primary: #FBF9F4; } } }\n';
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': nestedSupportsBadLightFg,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('disallowed @supports conditional wrapper') && e.includes('--text-primary')));
  });
  // Unlayered `:root` appended after `@layer tokens` in `02-tokens.css` (which would outrank layered dark mode!) MUST fail closed
  const unlayeredLightOverride = REAL_TOKENS + '\n:root { --text-primary: #1D1B18; }\n';
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css']),
    '02-tokens.css': unlayeredLightOverride,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('inside @layer tokens') && e.includes('--text-primary')));
  });
});

test('Rule 13: enforces z-index token provenance and rejects undeclared fallbacks or local --z-* definitions', () => {
  // Print-only --z-lightbox nested inside :root must NOT count as global z-index token
  const printOnlyZ = REAL_TOKENS.replace('--z-lightbox:          420;', '@media print { --z-lightbox: 420; }');
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css', 'a.css']),
    '02-tokens.css': printOnlyZ,
    'a.css': '.tip { z-index: var(--z-lightbox); }',
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('--z-lightbox') && e.includes('not declared in 02-tokens.css')));
  });

  // `@supports not (...)`-wrapped :root token must NOT satisfy global --z-* provenance
  const supportsOnlyZ = REAL_TOKENS.replace('--z-lightbox:          420;', '') +
    '\n@supports not (display: grid) { :root { --z-lightbox: 420; } }\n';
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css', 'a.css']),
    '02-tokens.css': supportsOnlyZ,
    'a.css': '.tip { z-index: var(--z-lightbox); }',
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('--z-lightbox') && e.includes('not declared in 02-tokens.css')));
  });

  // CSS-nested `@supports (display: grid)` INSIDE `:root` overriding `--z-lightbox: -1` after valid base tokens MUST fail closed
  const nestedSupportsNegativeZ = REAL_TOKENS +
    '\n@layer tokens { :root { @supports (display: grid) { --z-lightbox: -1; } } }\n';
  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css', 'a.css']),
    '02-tokens.css': nestedSupportsNegativeZ,
    'a.css': '.tip { z-index: var(--z-lightbox); }',
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('disallowed @supports conditional wrapper') && e.includes('--z-lightbox')));
  });

  withTempTheme({
    'metadata.json': makeManifest(['02-tokens.css', 'a.css']),
    '02-tokens.css': REAL_TOKENS,
    'a.css': `
      :root { --z-local-toast: 1200; }
      .local { z-index: 5; }
      .tok { z-index: var(--z-lightbox); }
      .calc { z-index: calc(var(--z-chrome) + 2); }
      .rogue-raw { z-index: 1200; }
      .rogue-typo { z-index: var(--z-lightboxx, 1200); }
      .rogue-local { z-index: var(--z-local-toast); }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir);
    assert.ok(errors.some((e) => e.includes('--z-local-toast') && e.includes('outside 02-tokens.css')));
    assert.ok(errors.some((e) => e.includes('"1200"')));
    assert.ok(errors.some((e) => e.includes('--z-lightboxx')));
    assert.ok(errors.some((e) => e.includes('var(--z-local-toast)')));
  });
});

test('Rule 14: rejects screen-mode :has() on html/body/:root (including not print & screen, print) while allowing print-only and leaf-scoped :has()', () => {
  withTempTheme({
    'metadata.json': makeManifest(['03-base-layout.css']),
    '03-base-layout.css': `
      body.normal:has(main#stream.hide_posts) main#stream { width: 400px; }
      html.mobile-hidden:not(:has(.aside.visible)) nav { opacity: 0; }
      :root:has(.modal) { overflow: hidden; }
      @media not print {
        body.normal:has(.flux) .box { color: red; }
      }
      @media screen, print {
        html:has(.flux) .box { color: blue; }
      }
      :where(html, .other):has(.flux) .box { color: green; }
      *:root:has(.flux) .box { color: purple; }
      .darkMode_auto:root:has(.flux) .box { color: orange; }
      li.item.website:has(img.favicon) { max-width: 116px; }
      @media print {
        body.global:has(#panel.visible) main#stream.global { display: none !important; }
      }
      @media only print and (color) {
        html:has(.print-only) .box { display: block; }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 8, `Expected 8 root-scope :has() errors, got: ${errors.join(' | ')}`);
    assert.ok(errors.some((e) => e.includes('body.normal:has(main#stream')));
    assert.ok(errors.some((e) => e.includes('html.mobile-hidden')));
    assert.ok(errors.some((e) => e.includes(':root:has')));
    assert.ok(errors.some((e) => e.includes('body.normal:has(.flux)')));
    assert.ok(errors.some((e) => e.includes('html:has(.flux)')));
    assert.ok(errors.some((e) => e.includes(':where(html, .other):has(.flux)')));
    assert.ok(errors.some((e) => e.includes('*:root:has(.flux)')));
    assert.ok(errors.some((e) => e.includes('.darkMode_auto:root:has(.flux)')));
  });
});

test('Rule 15: rejects containing-block & Transforms-2 properties on .flux, ul.flux_header, and .dropdown.no-mobile (incl. :where() & :has(::before)) while allowing leaf cells, descendants in :is(), and resets', () => {
  withTempTheme({
    'metadata.json': makeManifest(['03-base-layout.css', '05-views.css']),
    '03-base-layout.css': `
      main#stream.hide_posts > .flux:not(.current) {
        content-visibility: auto;
        contain: layout style paint;
      }
      ul.flux_header {
        container-type: inline-size;
        will-change: transform;
      }
      #aside_feed .dropdown.no-mobile {
        transform: translateY(-1px);
      }
      :where(.flux, .other) {
        translate: 4px 0;
      }
      .flux:has(::before) {
        scale: 1.02;
      }
      .flux:not(::after) {
        perspective: 500px;
      }
      #stream > [id^="flux_"]:not(.current) {
        will-change: opacity;
      }
      /* Allowed: explicit resets, pseudo-elements on subject, :is() descendant, leaf cell container-type, and print */
      main#stream > .flux.reset {
        content-visibility: visible;
        contain: none;
        transform: none;
        translate: none;
        scale: none;
        rotate: none;
        perspective: none;
        will-change: auto;
        container-type: normal;
      }
      .flux::after {
        transform: translateX(4px);
      }
      main#stream :is(.flux > span) {
        transform: translateX(1px);
      }
      ul.flux_header > li.item.titleAuthorSummaryDate {
        container-type: inline-size;
      }
      @media print {
        .flux { contain: layout; }
      }
    `,
    '05-views.css': `
      .flux > article.flux_content { transform: translateX(16px); }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 9, `Expected 9 Rule 15 errors, got: ${errors.join(' | ')}`);
    assert.ok(errors.some((e) => e.includes('content-visibility: auto') && e.includes('.flux')));
    assert.ok(errors.some((e) => e.includes('contain: layout style paint') && e.includes('.flux')));
    assert.ok(errors.some((e) => e.includes('container-type: inline-size') && e.includes('ul.flux_header')));
    assert.ok(errors.some((e) => e.includes('will-change: transform') && e.includes('ul.flux_header')));
    assert.ok(errors.some((e) => e.includes('transform: translateY(-1px)') && e.includes('.dropdown.no-mobile')));
    assert.ok(errors.some((e) => e.includes('translate: 4px 0')));
    assert.ok(errors.some((e) => e.includes('scale: 1.02')));
    assert.ok(errors.some((e) => e.includes('perspective: 500px')));
    assert.ok(errors.some((e) => e.includes('will-change: opacity') && e.includes('[id^="flux_"]')));
  });
});

test('Rule 16: enforces @media screen html { height: 100% }, unlayered [hidden] { display: none }, non-print overrides, and forbids filter on scrolling article images', () => {
  // Missing contracts (unscoped html { height: 100% } does NOT satisfy screen-only contract) + disallowed article image filters
  withTempTheme({
    'metadata.json': makeManifest(['01-mechanics.css', '03-base-layout.css', '05-views.css']),
    '01-mechanics.css': `
      @layer mechanics {
        [hidden] { display: none; }
      }
    `,
    '03-base-layout.css': `
      html { height: 100%; }
    `,
    '05-views.css': `
      @media screen and (prefers-color-scheme: dark) {
        html.darkMode_auto article.flux_content .text img {
          filter: brightness(0.92) contrast(0.98);
        }
        article.flux_content .text :where(img, picture) {
          filter: contrast(0.95);
        }
        main#stream :is(img, svg) {
          filter: brightness(0.9);
        }
        /* Allowed: lightbox, UI icon, explicit filter:none */
        html.darkMode_auto #aurora-lightbox img.aurora-lightbox-img {
          filter: brightness(0.94);
        }
        html.darkMode_auto article.flux_content footer img.icon {
          filter: invert(1);
        }
        html.darkMode_auto article.flux_content .text img.raw {
          filter: none;
        }
      }
      @media (forced-colors: active), screen {
        .content img { filter: invert(1); }
      }
      @media (forced-colors: active) {
        article.flux_content .text img { filter: invert(1); }
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false, requireHostContracts: true });
    assert.equal(errors.length, 6, `Expected 6 Rule 16 errors, got: ${errors.join(' | ')}`);
    assert.ok(errors.some((e) => e.includes('missing @media screen html { height: 100% }')));
    assert.ok(errors.some((e) => e.includes('missing unlayered [hidden] { display: none }')));
    assert.ok(errors.some((e) => e.includes('article.flux_content .text img')));
    assert.ok(errors.some((e) => e.includes(':where(img, picture)')));
    assert.ok(errors.some((e) => e.includes(':is(img, svg)')));
    assert.ok(errors.some((e) => e.includes('.content img')));
  });

  // Earlier higher-layer / conditional html height override & non-print [hidden] display override are NEVER erased
  withTempTheme({
    'metadata.json': makeManifest(['01-mechanics.css', '03-base-layout.css']),
    '01-mechanics.css': `
      [hidden] { display: none; }
      @media screen { [hidden] { display: block; } }
    `,
    '03-base-layout.css': `
      @layer views { html { height: initial; } }
      @media (min-width: 841px) { html.darkMode_auto { height: auto; } }
      @layer base { @media screen { html { height: 100%; } } }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false, requireHostContracts: true });
    assert.equal(errors.length, 3, `Expected 3 override errors, got: ${errors.join(' | ')}`);
    assert.equal(errors.filter((e) => e.includes('non-print html height override')).length, 2);
    assert.equal(errors.filter((e) => e.includes('non-print [hidden] display override')).length, 1);
  });

  // Valid contracts (incl. html::before decorative pseudo-element) pass cleanly
  withTempTheme({
    'metadata.json': makeManifest(['01-mechanics.css', '03-base-layout.css']),
    '01-mechanics.css': '[hidden] { display: none; }',
    '03-base-layout.css': `
      @media screen { html { height: 100%; } }
      html::before { height: 2px; }
      @media print { html { height: auto !important; } }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false, requireHostContracts: true });
    assert.deepEqual(errors, []);
  });
});

test('Rule 17: token-based scope-aware #stream MutationObserver guard handles regex/strings/ASI/multi-var/reassignment/spread/shadowing', () => {
  withTempTheme({
    'metadata.json': makeManifest(['aurora.js']),
    'aurora.js': `
      function badCases() {
        const quoteRegex = /['"]/;
        const urlRegex = /^https?:\\/\\//i;
        // ASI without trailing semicolon
        const streamNoSemi = document.getElementById('stream')
        const mo = new MutationObserver(() => {})
        mo.observe(streamNoSemi, { childList: true, subtree: true })

        // Multi-var declarators + spread + quoted key
        const dummy = 1, streamMulti = document.querySelector('#global > main#stream'), deepOpts = { 'subtree': true };
        mo.observe(streamMulti, { childList: true, ...deepOpts });

        // Reassignment + template literal without interpolation
        let dyn;
        dyn = document.getElementById(\`stream\`);
        mo.observe(dyn, { "subtree": true });

        // Direct inline call
        mo.observe(document.getElementById('stream'), { childList: true, subtree: true });

        // Arrow function, function expression, default-param function & object literal method (B1-R2)
        const arrowSetup = () => {
          const s1 = document.getElementById('stream');
          mo.observe(s1, { childList: true, subtree: true });
        };
        const fnExprSetup = function () {
          const s2 = document.getElementById('stream');
          mo.observe(s2, { childList: true, subtree: true });
        };
        function withDefaultParam(enabled = true) {
          if (!enabled) return;
          const s3 = document.getElementById('stream');
          mo.observe(s3, { childList: true, subtree: true });
        }
        const objMod = {
          start() {
            mo.observe(document.getElementById('stream'), { childList: true, subtree: true });
          },
        };

        // Template literal interpolation MUST NOT pop enclosing scope
        function templateInterpScope() {
          const streamTarget = document.getElementById('stream');
          console.debug(\`stream \${streamTarget?.id}\`);
          mo.observe(streamTarget, { childList: true, subtree: true });
        }

        // Ancestors wrapping #stream (stream.parentElement, #global, document.body, document) MUST also be rejected
        function ancestorObservers() {
          const s = document.getElementById('stream');
          const host = s.parentElement;
          mo.observe(host, { childList: true, subtree: true });
          mo.observe(s.parentElement, { childList: true, subtree: true });
          mo.observe(document.getElementById('global'), { childList: true, subtree: true });
          mo.observe(document.body, { childList: true, subtree: true });
        }

        return [arrowSetup, fnExprSetup, withDefaultParam, objMod, templateInterpScope, ancestorObservers];
      }

      function goodCases() {
        // String literal containing .observe must NOT false-positive
        const example = "mo.observe(document.getElementById('stream'), { subtree: true })";
        // Cross-scope shadowing: reusing same var name 'target' for #panel in another function
        function fnA() {
          const target = document.getElementById('stream');
          const moA = new MutationObserver(() => {});
          moA.observe(target, { childList: true, subtree: false });
        }
        function fnB() {
          const target = document.getElementById('panel');
          const moB = new MutationObserver(() => {});
          moB.observe(target, { childList: true, subtree: true });
        }
        // Descendant of #stream (e.g. #stream .flux) is not #stream itself
        const childEl = document.querySelector('#stream .flux');
        const moC = new MutationObserver(() => {});
        moC.observe(childEl, { childList: true, subtree: true });
        // Spread overridden by explicit subtree: false
        const base = { subtree: true };
        const stream = document.getElementById('stream');
        moC.observe(stream, { ...base, subtree: false });
        return [example, fnA, fnB];
      }
    `,
  }, (dir) => {
    const { errors } = runStaticCheck(dir, { requireTokensContrast: false });
    assert.equal(errors.length, 13, `Expected 13 Rule 17 errors, got: ${errors.join(' | ')}`);
    assert.ok(errors.every((e) => e.includes('Rule 17 disallowed MutationObserver subtree:true on #stream or ancestor')));
  });
});

test('Metadata drift guard: CI, pre-commit, verify:all, docblock & docs match STATIC_RULE_COUNT', () => {
  const expected = String(STATIC_RULE_COUNT);
  const filesToCheck = [
    ['.husky/pre-commit', /\b(\d+)\s+(?:AST|rules)/gi],
    ['.github/workflows/ci.yml', /Static Gate \((\d+) Rules\)|Run (\d+)-rule static/gi],
    ['tests/v3-verify-all.mjs', /Static Gate \((\d+) rules\)/gi],
    ['tests/v3-static-check.mjs', /Verifies (\d+) static rules:/gi],
    ['docs/CONTRIBUTING.md', /(\d+)-rule static gate/gi],
    ['tests/README.md', /Checks (\d+) static invariants|Rules 1–(\d+)/gi],
  ];
  for (const [rel, re] of filesToCheck) {
    const content = readFileSync(join(ROOT, rel), 'utf8');
    const matches = [...content.matchAll(re)];
    assert.ok(matches.length > 0, `Expected rule-count reference in ${rel}`);
    for (const m of matches) {
      const found = m[1] || m[2];
      assert.equal(found, expected, `Rule-count drift in ${rel}: found ${found}, expected ${expected}`);
    }
  }
  // Verify docs/CONTRIBUTING.md static gate table lists exact rules 1..STATIC_RULE_COUNT
  const contributing = readFileSync(join(ROOT, 'docs/CONTRIBUTING.md'), 'utf8');
  const tableRuleNums = [...contributing.matchAll(/^\|\s*(\d+)\s*\|/gm)].map((m) => Number(m[1]));
  assert.equal(tableRuleNums.length, STATIC_RULE_COUNT, `Expected ${STATIC_RULE_COUNT} rows in docs/CONTRIBUTING.md rule table`);
  assert.equal(tableRuleNums[tableRuleNums.length - 1], STATIC_RULE_COUNT);
});
