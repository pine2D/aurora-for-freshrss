# Contributing

[Setup](../tests/README.md#prerequisites) · [Tests](../tests/README.md#browser-suites) · [RTL](#rtl-styles) · [Packaging](#release-archive)

## Workflow

Before changing the layout or event handling, read the [repository rules](../AGENTS.md) and [FreshRSS 1.31.0 host contracts](FRESHRSS_STRUCTURE.md).

<details>
<summary>CSS layers and layout constraints</summary>

- Design tokens live exclusively in `theme/02-tokens.css` (Refined Paper Light + Dark).
- Follow `@layer reset, mechanics, tokens, base, layout, components, views` (`theme/00-layers.css`).
- Wrap multi-condition base rules (e.g., global form inputs, unread dots) in `:where(...)` so `:hover`, `:focus`, and `.stick:focus-within` states never lose specificity.
- Never apply `content-visibility: auto`, `contain`, `transform`, `filter`, `will-change`, or `container-type` to `.flux` or `ul.flux_header` (`container-type: inline-size` is scoped strictly to leaf `li.item.titleAuthorSummaryDate` so `position: fixed` `article.flux_content` and `:target` `.dropdown-close` backdrops remain viewport-anchored and scrolling stays flat).

</details>

### Static checks

```sh
npm run audit:static
npm run test:gates
```

The pre-commit hook runs `audit:static`. Add a regression check for each fix.

<details>
<summary>Where to add regression tests</summary>

Extend `tests/v3-ui-invariants.mjs`, `tests/v3-batch*-verify.mjs` or `tests/v3-cross-engine-smoke.mjs`. For statically detectable bugs, add the rule and a test in `tests/v3-static-check.mjs` and `tests/v3-static-check.test.mjs`.

</details>

### Browser checks

Install the [Playwright browsers](../tests/README.md#prerequisites) and `pdftotext` (`poppler-utils`, needed for Batch 2). Use the disposable FreshRSS 1.31.0 sandbox at `127.0.0.1:18082`. The runner rejects the production port `8082`.

> Reset and teardown delete the sandbox data.

```sh
npm run sandbox:reset
npm run verify:all
npm run sandbox:down
```

The full run includes the 17-rule static gate, Chromium batches 1–4, [phone settings](../tests/README.md#mobile-settings), performance, Firefox and WebKit. For a focused run, replace `npm run verify:all` with one [individual suite](../tests/README.md#individual-suites), such as `npm run verify:settings`.

Inspect light and dark views at desktop and phone widths. Batch screenshots are in `tests/.shots/b1/` through `tests/.shots/b4/`. For README images, see [public screenshot sources](../tests/README.md#public-screenshot-sources).

## Static gate rules

<details>
<summary>17 rules in <code>tests/v3-static-check.mjs</code></summary>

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

</details>

## Commit rules

- Use Conventional Commits (`feat`, `fix`, `perf`, `style`, `refactor`, `docs`, `test`, `ci`, `chore`).
- Stage explicit file paths. Never use `--no-verify` to bypass `.husky/pre-commit`.

## RTL styles

Edit the seven ordinary stylesheets. After changing CSS, run
`python3 -B scripts/package_theme.py --sync-rtl` and commit the changed
`.rtl.css` entries alongside the CSS. FreshRSS chooses these URLs for RTL
languages. Each source entry imports the same stylesheet with a content key.
The archive checks those keys and serves the CSS bytes directly at both URLs.
Content-derived ZIP timestamps let FreshRSS refresh its asset URLs when the
extractor preserves timestamps. End users can still copy the theme as-is.

## Release archive

Use Python 3.9+ with zlib. Check that the manifest, package and lockfile agree on the version. When adding or removing files, update the reviewed asset list in `scripts/package_theme.py`.

To reproduce a published ZIP and its checksum byte for byte, start at the release tag (for example `v3.2.2`). Later commits on `main` may change the package.

```sh
python3 -B tests/package_test.py
npm run package:theme
(cd dist && sha256sum -c Aurora-*.zip.sha256)
```

Extract the ZIP into a disposable FreshRSS installation and check the theme selector, desktop and mobile views before distributing it. Keep generated files out of Git.
