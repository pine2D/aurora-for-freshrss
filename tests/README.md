# Aurora v3 Verification Suite

Aurora v3 validates directly against **real FreshRSS 1.31.0 DOM** (no static HTML mockups) plus a fast PostCSS static invariant gate.

## Prerequisites

Use Node.js 22 on Linux or WSL2 (Linux filesystem), Docker Compose v2, curl, tar, Python 3.9+, unzip and Poppler. CI runs on Ubuntu. Static checks do not need Docker. Browser tests download Playwright engines, the FreshRSS image and a pinned MarkPreviousAsRead extension unless cached. Use disposable test credentials only.

Each checkout owns a separate Compose project. **Reset and down delete that project’s test data.** For parallel checkouts set a distinct V3_TEST_PORT for each shell. Use npm scripts for all sandbox operations. V3_SHOT_DIR overrides the default screenshot root.

```bash
npm ci
# If your npm policy skips lifecycle scripts, install the local commit hook explicitly.
npm run prepare
npx playwright install chromium firefox webkit
```

> Batch 2 PDF pagination verification (`tests/v3-batch2-verify.mjs`) also requires `pdftotext` (`poppler-utils`) in `PATH`.

For a local visual review with the Chinese sandbox running, use
`node tests/mobile/capture.mjs` from the repository root. This needs the
`v3.2.0` tag. It compares that tag, the frozen phone study and the working
tree in one offline HTML file under `tests/_artifacts/`. Only the comparison
source belongs in Git. The extension fallback and translated labels in the
review are simulated on the page. Use `node tests/mobile/capture.mjs 3`
for the list, toolbar, drawer, search and Global comparison. One drawer scene
simulates RTL and a long Arabic category name on the Chinese fixture. Use `4` for the
menu and content scenes, or `both` to review batches 3 and 4 together.
The middle column combines the original `reference.css` with the additional
`controls.css` study. Chromium emulates a 34px bottom safe area in the last
scene. Reset the sandbox before the full suite.

## 1. Static CSS, JS & Token Gate + Gate Self-Tests (no container)

`.husky/pre-commit` automatically runs `npm run audit:static` on every commit (fast static gate, ~50ms). Run `npm run test:gates` whenever changing static rules, invariants, or sandbox target parsing:

```bash
npm run audit:static   # Run on every commit via .husky/pre-commit
npm run test:gates     # Positive/negative unit tests for Rules 1–17, UI invariants, target resolver, metadata sync
```

Checks 17 static invariants (`tests/v3-static-check.mjs`), backed by positive/negative unit tests (`tests/v3-static-check.test.mjs`, `tests/v3-ui-invariants.test.mjs`, `tests/v3-test-helpers.test.mjs`):
1. `theme/metadata.json` valid JSON object, zero `_frss.css`, all manifest files present and RTL imports up to date
2. Clean PostCSS syntax across all stylesheets
3. Zero dead non-`darkMode_auto` `darkMode_*` selectors (FreshRSS 1.31.0 only emits `html.darkMode_auto` or nothing)
4. Zero ambiguous `[src$="starred.svg"]` suffix selectors (must include leading `/`)
5. Zero external `@import` font requests
6. `!important` restricted to `01-mechanics.css` mobile hooks, `@media print`, and `prefers-reduced-motion`
7. Same-`@layer` overlapping-`@media` state specificity inversion guard (skips mutually exclusive `:not(.X)` vs `.X` rules)
8. Per-container composite `:focus-within` single-ring guard (each `:focus-within` box-shadow shell requires its own scoped, media-compatible inner `input`/`select`/`textarea` `:focus { box-shadow: none }`)
9. Undefined CSS custom property `var(--*)` guard
10. Motion hygiene guard (no `transition: all`, no layout-thrashing `width` transition on `.aside` or `#slider`)
11. Manifest JavaScript syntax guard (`vm.Script` parse on every `.js` listed in `metadata.json`)
12. Programmatic WCAG AA contrast guard (`>= 4.5:1`) on exact `:root` & `html.darkMode_auto` token pairs in `theme/02-tokens.css`
13. Z-index token discipline (values outside local `-10..20` bounds must reference declared `--z-*` tokens from `02-tokens.css`; defining `--z-*` outside `02-tokens.css` is disallowed)
14. Root-scope `:has()` performance guard (forbids `:has()` on `html`, `body`, or `:root` outside print-only `@media` so large-stream interactions never trigger full-document layout invalidation)
15. `.flux` / `ul.flux_header` / `.dropdown.no-mobile` containing-block & PaintLayer guard (forbids non-reset `content-visibility`, `contain`, `transform`, `filter`, `will-change`, or `container-type` on list rows and sidebar gear dropdowns; `container-type: inline-size` remains restricted to leaf `li.item.titleAuthorSummaryDate`)
16. Host CSS load-bearing contract & image raster guard (requires screen-scoped `html { height: 100% }` for FreshRSS `auto_load_more` and unlayered `[hidden] { display: none }` in `01-mechanics.css`; forbids non-`none` `filter` on scrolling article body `img`)
17. `#stream` shallow `MutationObserver` guard (forbids `subtree: true` on `#stream` observers in `aurora.js` so streaming extension writes inside `article.flux_content` never wake list-row observers)

## 2. Reproducible Isolated Sandbox & Live Browser Suites (~30 Routes)

Start a clean, deterministic FreshRSS 1.31.0 sandbox bound strictly to `127.0.0.1:18082` (isolated volume `aurora_sandbox_data`, never touches production `:8082`):

```bash
# Bring up (or cleanly rebuild) the isolated FreshRSS 1.31.0 sandbox with deterministic seed data
npm run sandbox:reset

# Run static gate + all live suites sequentially (writes screenshots to tests/.shots/)
V3_TEST_URL=http://127.0.0.1:18082 npm run verify:all

# Tear down the isolated sandbox container & volume when finished
npm run sandbox:down
```

### Public screenshot sources

Run `npm run previews` to capture the public screenshots in Chromium. The
command reuses or fetches the pinned test extension and starts its own
temporary sandbox on `127.0.0.1:18083` (override with `V3_PREVIEW_PORT`).
It loads the synthetic stories in `tests/preview.json` and switches only the
temporary account to Arabic for the final capture.

Each successful run writes a new `tests/_artifacts/previews-*` directory.

| Destination | Captures |
| --- | --- |
| [README](../README.md) | Desktop in light and dark modes, Focus with Contents open, phone list, phone article in light and dark modes |
| [Mobile settings](../docs/MOBILE_SETTINGS.md) | Archiving and duplicate titles in English, Archiving in Arabic |
| FreshRSS theme picker | A 480 × 300 thumbnail of the light desktop view |

Inspect the results before copying the selected `v3-*.png` files to
`docs/screenshots/`. Dates depend on the capture time. Replace
`theme/thumbs/original.png` only when the theme picker needs a new thumbnail.

Normal interruptions run teardown. After a hard stop, use the exact temporary
project path printed at startup. From that directory, run `node tests/sandbox/sandbox.mjs down`.
Each run has
its own project to avoid interfering with another capture.

### Reusable reading samples

After a reset, choose all articles (including read items) and search for **精读样文**. The two stories follow the original 24 entries. The first page still has 20 rows and loading the next page brings the total to 26.

- **在江边，等清晨的第一班船** includes mixed Chinese and English text, nested lists, a quotation, an attachment and a footnote with a return link. Expand the second disclosure to check heading levels and a portrait video poster. The player has no media source.
- **江岸观察手记，从渡口到灯塔** includes a landscape, a 1000 × 3000 route map and a square image. Only those three belong in the gallery. A small decoration and linked cover follow them. Source illustrations live in `tests/sandbox/fixtures/`.

Use the first long article for wide tables, code, the sticky toolbar and keyboard navigation. It has four sections. Jump to the third, press `j` then `k`, and reopen the same article from search to check the restored position. The first river story has two visible headings until the appendix opens, when six headings should be available. `tests/v3-reading-navigation.mjs` also checks the rendered toolbar pixels at 1× and 2× and exercises unavailable session storage. The sixth article has 13 tags. Browser tests also simulate transient states such as late image loads and extra extension actions without modifying the stored entries.

To repeat the reading regression checks in a browser, start at 1024 × 900.

- In the first article, follow `[2]` and **查看行宽说明** below the code sample in three-pane, mobile and Reader views. The first link and its backlink have their own IDs but point to the surrounding elements. The second link opens a collapsed note. Compare `[3]`, where the note is inside the reference container, with `[4]`, where it follows the container. Press Enter on each return link to jump back without opening another tab. The original `[1]` still tests a plain fragment.
- In that article, press Enter on **返回⑥**. Both notes use empty anchors and return to the same section. Focus must stay on **返回⑥**. Then follow `[7a]` and `[7b]` in turn. Each should focus its own return link in the shared disclosure. Press Enter again to return to the reference you followed.
- Reader also displays the RSS and Atom examples in articles 010 and 016. Both reuse the same anchor IDs. **完整地址** should stay in its own article. On FreshRSS 1.31.0, **相对地址** and **不同参数名** produce the same literal `&amp;id` in the DOM. The automated check observes that both and **不同参数值** keep native navigation, then cancels it before any request. The sandbox parses `tests/sandbox/fixtures/footnotes.xml` and `footnotes.atom` during seeding.
- In the first article, open Share with Enter, then Tab to Contents and press Enter. All four headings should be clickable. Resize to 900px in focus mode and exit to check the splitter’s accessible range.
- At 1024 × 690, stop about 90px above the end of the first article. Press `j`, increase the height to 900px and press `k`. The restored article should be at the end. Without scrolling, press `j` and `k` again. It should now reopen at the top.
- In the sixth article, open the tags menu and narrow the window to 375px. All 13 links should remain reachable. Close and reopen the menu, then widen to 740px. Both sides should keep a 10px margin.
- Search for **精读样文** and open the second story. Scroll partway down the map, enter focus mode, press `k` then `j` and check the position. Finish the story, leave focus mode and repeat the keys. The story should reopen at the top.

`tests/v3-reading-navigation.mjs` replaces the entire article body and checks that a restored paragraph gets a new path. It also splits or replaces just that paragraph without changing the total height. After switching away and back, the reader should keep the same pixel offset whether or not the user scrolled after reopening.

Article 019 (**长列表增量 DOM 观察器性能基线记录**) has three long paragraphs labelled **加载前**, **加载中** and **加载后**. The test splits the first long paragraph without changing the article height. It covers the first visit, an untouched restoration and scrolling before or after the split, including a second visit to the modified article. Switching articles keeps the split, while refreshing or searching loads the original markup. Both must reopen at the same offset in **加载中**. Only the entry ID and pixel offset should survive this temporary change. Appending a paragraph below the reading line should preserve the block path and fraction.

Other browser-only cases include appending new sections, collapsing and reopening content below the reading position, a footer-only date, constrained thumbnails, selecting text beyond the caption and cached images in Global.

Environment overrides for `sandbox:*` and `verify:*`:
- `V3_TEST_PORT` (default `18082`), `V3_TEST_URL` (default `http://127.0.0.1:18082`)
- `V3_TEST_USER` (default `tester`), `V3_TEST_PASS` (default `testpass`)
- `V3_FRESHRSS_IMAGE` (auto-detects local `1.31.0` image, otherwise pulls `freshrss/freshrss:1.31.0`)
- `V3_EXTENSIONS_DIR` (optional offline directory copy containing `xExtension-MarkPreviousAsRead/` with `0755`/`0644` world-readable modes so container Apache `www-data` can traverse the `:ro` bind-mount; use a dedicated single-extension copy rather than loosening permissions on a shared extensions folder)

Or run a single batch:

```bash
npm run verify:b1   # Core 3-pane, splitter, reader 4 widths, mobile 375/414px, relative time & hover actions
npm run verify:b2   # Global view & #panel, dynamic tags, dropdowns, MarkPreviousAsRead, search, tags
npm run verify:b3   # Configure (x8), profile, subscriptions, category/feed update, mobile settings drawer
npm run verify:b4       # Extensions, stats (x4), import/export, bookmarklet, logs, about, reauth, admin, 404
npm run verify:settings # Phone forms and editors in three engines, including Arabic RTL checks
npm run verify:perf     # Hover, V2EX tables, dark images, simulated extension writes, live dates and Reader updates
npm run verify:engines  # Sequential Firefox & WebKit cross-engine core smoke suite
```

> Note: Batch 2 intentionally accepts one `MarkPreviousAsRead` confirmation dialog in feed #1 to verify same-feed scoping, so run `npm run sandbox:reset` before re-running `npm run verify:all`.

The hover probe observes the class on `ul.flux_header` through a rapid sweep, a real dwell and a wheel scroll with the pointer stationary. It must see both positive activations. CDP style, layout, script and task durations are diagnostic and can overlap. CI gates on behavior and counts. The streaming fixture runs without the AI extension and tests the theme's own observers. Reader checks include a second enhancement pass and late additions to an existing article.

### Mobile settings

From the seeded sandbox, run `npm run verify:settings` or include it in
`npm run verify:all`. The checks use the sandbox CLI to change the synthetic
user's language and restore Chinese. The Arabic pass checks the real stylesheet
requests, desktop single-stream layout and mobile editors. Run the tests serially. They edit form fields
in the browser without submitting them. The source preview uses a local frame.
After a hard interruption, reset the disposable sandbox before the next run.

For an offline comparison, fetch the `v3.2.1` tag if missing, then run
`node tests/mobile/settings.mjs`. The report in `tests/_artifacts/` compares
that release, the CSS study in `tests/mobile/settings.css` and the checkout.

### Optional reading comparison

With the sandbox running, use `node tests/v3-reading-bench.mjs <commit>` at the
repository root. Supply a reviewed local hash from a compatible version.
Chromium runs its `aurora.js` (A) and the current script (B) in ABBA then BAAB
order, with the same host and current CSS. A clean checkout and its own hash
give a noise check. The test checks the order of all 4 or 400 headings,
keyboard focus and the number of point lookups over 30 scroll steps.
It times the first update and menu opening of each new article body before
running repeated updates. The first update includes layout. Normal observer
callbacks can run before the first click, and the 400-heading case follows
the four-heading case on the same page. These timings do not measure browser
startup. Repeat comparisons before attributing a gain. The first article
is marked read, so reset the sandbox before a full verification run.

## 3. Shared Interactive Geometry Invariants (`tests/v3-ui-invariants.mjs`)

- `checkPseudoOverlayMutualExclusion` — hover overlays (e.g. sidebar gear) never collide with `::before`/`::after` status dots
- `checkRowVerticalAlignment` — horizontal row items share vertical centerline within `<= 1.5px`
- `checkNoControlOverlap` — visible sibling interactive controls never overlap, and fails if fewer than `minCount` (default `2`) or any `requiredSelectors` are missing
- `checkSingleFocusRing` — focusing an input inside a composite `.stick` shell produces exactly 1 focus-ring owner
