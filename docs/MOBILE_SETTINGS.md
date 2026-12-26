# Phone settings

[Aurora](../README.md) · 375 px · Dark mode

<p align="center">
  <a href="screenshots/v3-mobile-archiving.png"><img src="screenshots/v3-mobile-archiving.png" width="31%" alt="Archiving in English with 3 and months on one line"></a>
  <a href="screenshots/v3-mobile-reading.png"><img src="screenshots/v3-mobile-reading.png" width="31%" alt="Reading settings with the duplicate-title rule above a field containing 25"></a>
  <a href="screenshots/v3-mobile-archiving-rtl.png"><img src="screenshots/v3-mobile-archiving-rtl.png" width="31%" alt="Archiving in Arabic with the number on the right and its unit on the left"></a>
</p>

**Archiving** keeps the age and unit together. **Reading** places the duplicate-title rule above its number field. The last screenshot shows **Archiving in Arabic** with the seven right-to-left stylesheets.

## Published release

[Aurora v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2)
was built from `db9c970` and published on 26 December 2026. The [release CI run](https://github.com/pine2D/aurora-for-freshrss/actions/runs/51898208119)
passed. Local verification covered 17 static rules, 31 gate tests, six
package tests and 782 browser checks, including 205 for phone settings.
The extracted release also passed all 782 checks in a clean FreshRSS 1.31.0 sandbox.

<details>
<summary>ZIP and installation checks</summary>

`Aurora-3.2.2.zip` · 245,440 bytes · SHA-256

```text
9359278d9a1f1477425063ebc21d156028dcd7b9b78cfac7dcaa9603603516b0
```

The ZIP rebuilt from the tag and its checksum file matched the public
downloads byte for byte. The installed directory and read-only container
mount each matched all 61 files in the ZIP. All 16 HTTP responses for the
manifest, script and stylesheets matched the archive.

</details>

## Development record

The four approved batches for Aurora 3.2.2 used `v3.2.1` (`5a0e16d`) as the baseline and synthetic data in FreshRSS 1.31.0. They preserved the 840px breakpoint, 16px controls, original markup, keyboard behavior, manifest order and plain-file installation.

<details>
<summary>Four batches and their reviews</summary>

| Batch | Scope | Verification |
| --- | --- | --- |
| 1 | Archiving, Reading, category and feed editors | `4918f3e` study, `a8201f6` layout, `3f8ea6b` checks. Fixed all 16 baseline failures. Review 1172d112. |
| 2 | Advanced search, filter previews, help, statistics, share picker and source preview | `3de9f8f`, `f3860c3`, `71dfd38`. Fixed nine original failures and three more with long captions. Review bdec3986. |
| 3 | Mobile regression suite | `cbee52c`, `7fa39a2`. Chromium, Firefox and WebKit cover forms and tools. The 841px check confirms that desktop columns return. Review 375f60e1. |
| 4 | Native RTL styles and installation archive | `dba21c3`, `d466885`, `268c5ab`, `347a07e`, `6d1efe4`. The Arabic UI loads seven styles in order and opens articles inline. Review 810d4fba. |

</details>

<details>
<summary>Development checks at <code>6d1efe4</code></summary>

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
  contains full CSS at each RTL URL.

</details>

<details>
<summary>Pre-release installation check, 2026-12-26</summary>

Built `fdbceb8` twice with the unchanged 3.2.1 manifest in a separate output
directory. Both builds produced SHA-256
`972aa237af2cb26ae053f89de2c1d947bd4ae109dbf063d2d8e13d4fa7507b35`.
The existing 3.2.1 release ZIP was left untouched.

- Mounted only the extracted theme in a fresh FreshRSS 1.31.0 sandbox.
  All 61 files in the container matched the candidate ZIP. The test harness
  reads the example snippets from `docs/CUSTOM_CSS.md` outside the mount.
- Saved Origine, selected Aurora again and checked the thumbnail, a fresh
  login, desktop reading and phone settings. The seven styles and script
  served in both Chinese and Arabic matched the installed files. RTL styles
  loaded directly in manifest order without further imports.
- At 375px, the English Archiving and Reading screenshots from the installed
  ZIP matched the source screenshots byte for byte.
- All seven live suites passed against the extracted install (782 checks).
  The source-only import checks ran separately on the checkout.

</details>

The release left sharing column density and shortcut styling unchanged.
