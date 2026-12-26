# Contributing to Aurora v3

Aurora v3 validates every change directly against FreshRSS 1.31.0 in an isolated Docker sandbox.

See [test prerequisites](../tests/README.md) before starting.

## Workflow

1. **Read repository rules, host contracts & layer structure**:
   - Read `AGENTS.md` and `docs/FRESHRSS_STRUCTURE.md` (FreshRSS 1.31.0 DOM & `_frss.css` ↔ JS implicit contract matrix) before editing global or host-coupled selectors.
   - Design tokens live exclusively in `theme/02-tokens.css` (Refined Paper Light + Dark).
   - Follow `@layer reset, mechanics, tokens, base, layout, components, views` (`theme/00-layers.css`).
   - Wrap multi-condition base rules (e.g., global form inputs, unread dots) in `:where(...)` so `:hover`, `:focus`, and `.stick:focus-within` states never lose specificity.
   - Never apply `content-visibility: auto`, `contain`, `transform`, `filter`, `will-change`, or `container-type` to `.flux` or `ul.flux_header` (`container-type: inline-size` is scoped strictly to leaf `li.item.titleAuthorSummaryDate` so `position: fixed` `article.flux_content` and `:target` `.dropdown-close` backdrops remain viewport-anchored and scrolling stays flat).
2. **Run the static gate & gate unit tests** (`audit:static` is also enforced by `.husky/pre-commit`):
   ```bash
   npm run audit:static
   npm run test:gates
   ```
3. **Verify against the reproducible FreshRSS 1.31.0 Docker sandbox** (strictly isolated on `127.0.0.1:18082`; `resolveSandboxTarget` refuses production `:8082`):
   ```bash
   # Provision or cleanly reset the deterministic FreshRSS 1.31.0 sandbox
   npm run sandbox:reset

   # 17-rule static gate, Chromium batches 1–4, phone settings, performance, Firefox and WebKit
   npm run verify:all

   npm run sandbox:down
   ```
   For a focused check, replace `npm run verify:all` with an individual suite such as `npm run verify:settings`, `npm run verify:b1`, `npm run verify:perf` or `npm run verify:engines`.

   > Batch 2 A4 print pagination checks require `pdftotext` (`poppler-utils`) in `PATH`, and Playwright requires `npx playwright install chromium firefox webkit`.
4. **Inspect real screenshots**: Review the affected views in light and dark modes at desktop and phone widths. Batch screenshots are in `tests/.shots/b1/` through `tests/.shots/b4/`. See [mobile settings checks](../tests/README.md#mobile-settings) for the multilingual suite and [public screenshot sources](../tests/README.md#public-screenshot-sources) for README previews.
5. **Prevent repeat bugs**: When fixing an interaction, focus-ring, contrast, or alignment bug, add or extend a reusable assertion in `tests/v3-ui-invariants.mjs`, `tests/v3-batch*-verify.mjs`, or `tests/v3-cross-engine-smoke.mjs` (and a static AST rule + unit test in `tests/v3-static-check.mjs` / `tests/v3-static-check.test.mjs` if statically detectable).

## Static Gate Rules (`tests/v3-static-check.mjs`)

| # | Rule |
|---|------|
| 1 | `theme/metadata.json` valid JSON object, zero `_frss.css`, all manifest files present and RTL imports up to date |
| 2 | Clean PostCSS parse across all CSS files |
| 3 | Zero dead non-`darkMode_auto` `darkMode_*` selectors (FreshRSS 1.31.0 only emits `html.darkMode_auto` or nothing) |
| 4 | Zero ambiguous `[src$="starred.svg"]` suffix selectors (must include leading `/`) |
| 5 | Zero external `@import` font URLs |
| 6 | `!important` restricted to `01-mechanics.css` (mobile/print) & `prefers-reduced-motion` |
| 7 | Same-`@layer` overlapping-`@media` state specificity inversion guard |
| 8 | Per-container composite `:focus-within` single focus-ring guard |
| 9 | Zero undefined CSS custom properties `var(--name)` without fallback |
| 10 | Motion hygiene guard (no `transition: all`, no `width` transition on `.aside` or `#slider`) |
| 11 | Manifest JavaScript syntax guard (`vm.Script` parse on every manifest `.js` file) |
| 12 | Programmatic WCAG AA contrast guard (`>= 4.5:1`) on `:root` & `html.darkMode_auto` token pairs |
| 13 | Z-index token provenance guard (values outside `-10..20` must use `--z-*` declared in `02-tokens.css`) |
| 14 | Screen-mode root-scope `:has()` guard (forbids `html` / `body` / `:root` `:has()` outside print-only `@media`) |
| 15 | `.flux` / `ul.flux_header` / `.dropdown.no-mobile` containing-block & PaintLayer guard (forbids non-reset `content-visibility`, `contain`, `transform`, `filter`, `will-change`, `container-type`) |
| 16 | Host CSS load-bearing contract & image raster guard (requires screen `html { height: 100% }` and unlayered `[hidden] { display: none }`; forbids non-`none` `filter` on scrolling article `img`) |
| 17 | `#stream` shallow `MutationObserver` guard (forbids `subtree: true` on `#stream` observers in `aurora.js`) |

## Commit Rules

- Use Conventional Commits (`feat`, `fix`, `perf`, `style`, `refactor`, `docs`, `test`, `ci`, `chore`).
- Stage explicit file paths; never use `--no-verify` to bypass `.husky/pre-commit`.

## RTL styles

Edit the seven ordinary stylesheets. After changing CSS, run
`python3 -B scripts/package_theme.py --sync-rtl` and commit the changed
`.rtl.css` entries alongside the CSS. FreshRSS chooses these URLs for RTL
languages. Each source entry imports the same stylesheet with a content key.
The archive checks those keys and serves the CSS bytes directly at both URLs.
Content-derived ZIP timestamps let FreshRSS refresh its asset URLs when the
extractor preserves timestamps. End users can still copy the theme as-is.

## Release archive

Run `npm run package:theme` using Python 3.9+ with zlib. The manifest, package and lockfile must agree on the release version. Update the reviewed asset list in `scripts/package_theme.py` when adding or removing files. Run `python3 -B tests/package_test.py` to check the archive safeguards. To reproduce an already-published release archive and its `.zip.sha256` digest byte-for-byte, check out the corresponding release tag (for example `v3.1.0`) first; post-tag commits on `main` target the next release.

From `dist/`, run `sha256sum -c Aurora-*.zip.sha256`. Extract the ZIP into a disposable FreshRSS installation and check the theme selector, desktop and mobile views before distributing it. Keep generated files out of Git.
