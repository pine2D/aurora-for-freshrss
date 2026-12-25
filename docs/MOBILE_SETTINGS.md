# Mobile settings and RTL follow-up

Baseline `v3.2.1` (`5a0e16d`), FreshRSS 1.31.0, synthetic data only. Keep the
840px boundary, 16px controls, original markup, keyboard behavior, theme
manifest order and plain-file installation. No release or deployment here.

| Batch | Scope | Verification |
| --- | --- | --- |
| 1 | Archiving, Reading, category and feed editors | `4918f3e` study, `a8201f6` layout, `3f8ea6b` checks. Fixed all 16 baseline failures. Review 1172d112. |
| 2 | Advanced search, filter previews, help, statistics, share picker and source preview | `3de9f8f`, `f3860c3`, `71dfd38`. Fixed nine original failures and three more with long captions. Review bdec3986. |
| 3 | Mobile regression suite | `cbee52c`, `7fa39a2`. Chromium, Firefox and WebKit cover forms and tools. The 841px check confirms that desktop columns return. Review 375f60e1. |
| 4 | Native RTL styles and installation archive | `dba21c3`, `d466885`, `268c5ab`, `347a07e`, `6d1efe4`. The Arabic UI loads seven styles in order and opens articles inline. Review 810d4fba. |

## Evidence

- `npm run audit:static` passed 17 rules. `npm run test:gates` passed 30
  checks including missing and stale RTL stylesheet entries.
- After `npm run sandbox:reset`, `npm run verify:all` passed 782 live
  assertions at `6d1efe4`. The four existing Chromium suites accounted for
  332, mobile settings for 205, performance for 8 and Firefox/WebKit smoke
  tests for 237.
- `node tests/mobile/settings.mjs` generates 12 light and dark comparisons
  against the old release and the study. Use a checkout with the baseline tag.
- `npm run verify:settings` passed 205 checks. It covers widths from 320 to
  840px, a landscape preview and the desktop boundary. Injected overflow,
  overlap, separation, hidden units, a 20px control, 10px text and a split
  sentence were detected even when the document width stayed unchanged.
  A taller unit and mixed fonts still passed. The icon matrix scrolls locally.
  A fresh login after a deliberate SIGTERM confirmed language restoration.
- `python3 -B tests/package_test.py` passed six tests covering repeat builds,
  extraction, the stylesheet keys, Git line endings and invalid inputs. All
  61 archive inputs match Git blobs with `core.autocrlf` on and off.
  Source installs use same-origin imports with content keys. The ZIP
  contains full CSS at each RTL URL. The browser run used the source mount.
  Testing an extracted ZIP in a second instance remains a pre-release check.

Sharing column density and shortcut styling remain outside this change.
