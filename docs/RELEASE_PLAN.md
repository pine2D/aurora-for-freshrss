# Aurora 3.2.0

[Release](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.0) · [Checks](#local-verification) · [Packaging](CONTRIBUTING.md#release-archive)

**Reading improvements.** This record covers the work from `bae7fc7` on the reading branch through local verification with 26 seeded entries in a disposable FreshRSS 1.31.0 sandbox.

<details>
<summary>Scope and review process</summary>

The changes built on Refined Paper and kept the native DOM, actions, shortcuts, User CSS, system fonts, 840px breakpoint and print, RTL and accessibility fallbacks. The scope excluded a new settings store, build steps, remote assets, host patches, production data and publication.

Each milestone has a separate adversarial review. Verify observations in the sandbox, record dispositions here, then rerun affected checks. A failure in one lane need not block unrelated work.

</details>

## Work and acceptance

<details>
<summary>Seven milestones and acceptance results</summary>

| Milestone | What must be true | Status |
| --- | --- | --- |
| 1. Close reading fixes | Recheck scrolled paragraph splits, empty references and multiple backlinks with keyboard focus. | Verified, including the second review. B2 92/92, Firefox/WebKit 159/159 |
| 2. Scan the list | More legible medium-width headlines without adding a line to every desktop entry. Distinguish read, unread, selected and starred. Preserve working dates, source filters, thumbnails, actions and unread/error indicators. | Passed, including all three review findings and a repeat of B1/B3 |
| 3. Phone navigation | From a scrolled list open, read, return to the same row, use bottom controls, drawer, search, filters and mark-read. Test 320/375/840 and crossing 841. | Verified in all three engines including keyboard activation and target checks on both sides of the breakpoint. |
| 4. Visual consistency | Review light and dark hierarchy, spacing, focus, forms and feedback across the route inventory below. Keep motion purposeful and respect reduced motion. | Compared 16 pairs in Chromium. Maintainer approved the 16-scene comparison. |
| 5. Compatibility | Reproduce menu clipping, title ownership, preview resize, reading and anchor edge cases. Fix consequential failures with targeted tests. Document intentional limits. | Reproduced and fixed review findings, including 1px overflow, WebKit focus, extension labels and the Global menu. |
| 6. Performance | After visual review, compare matched alternating runs on the same machine, including long lists, article navigation, outline, images and scrolling. Retain only measured improvements that preserve behavior. | Kept shorter closed-outline scans and removed unnecessary mobile hover timers. Verified navigation, images and scroll behavior in all three engines. |
| 7. Local release | Fresh full suite, package safeguards, reproducible archive and checksum, extracted install, visual comparison and fast-forward preflight. Hold external release and push. | Passed 500 browser checks, reproducible build and extracted installation. Independent review cleared the local fast-forward and tag. |

</details>

## Surfaces and checks

- Normal list (collapsed, expanded, narrow, empty, dated and undated, summary, thumbnails, actions, long feed and search), splitters, subscriptions rail, menus, labels, filters, toolbar and mobile drawer.
- Reading pane, focus, Reader and Global panel, media, code, tables, notes, article footer, outline, keyboard and touch. Include RTL, no JavaScript fallbacks, forced colors, reduced motion and print.
- Login, profile, display, reading, archiving, sharing, shortcuts, queries, extensions, privacy, subscription management, slider, import/export, statistics, logs, administration, system checks, about and missing pages. Use existing Chromium route suites and Firefox/WebKit checks. Distinguish unsupported routes and emulation from real devices.

## Evidence and decisions

<details>
<summary>Reading, lists and navigation</summary>

- At 1024 × 740, 22 of 26 seeded headlines were truncated. Stacking every date removed truncation but left only nine titles above the fold. A two-line cap beside the date cut truncations to three with 13 titles visible. At 1440 × 900 the latter kept 22 titles in view. The phone already had a metadata line with unused space. Reuse the host source link there where it fits. Preserve wide desktop density, give exact sidebar counts and source icons as optional CSS.
- At 375px opening the first entry left a clipped copy of its headline under the toolbar. Check host scroll and collapse behavior before adding controls. Keep document scrolling and the host's entry actions.
- Independent review agreed on keeping the wide list compact, optional sidebar counts, touch targets and measured performance work. The host already accounts for desktop sticky navigation (41 j/k steps, no clipping). On phones it subtracts 42px even when both bars cover 88px. Address this difference and preserve native Up, Previous and Next. Keep ordinary chapter links native and leave position storage scoped to the desktop reading pane. A window-wide tracker would also record list and drawer scrolling.
- The 13-tag fixture starts at y = −216 on a 667 × 375 phone and −59 at 1024 × 420. Both menus need bounded scrolling. Separately, all three engines lost the focused image button when width went from 120 to 12 and back to 120 before a resize delivery. Restart observation on keyboard recheck and test that exact sequence.
- Reading review reproduced the shift after a hidden sibling (3510px reopened at 5804px) and a shared note returning focus to the wrong citation. Verify each child index up to the article only on exit, ignore one-screen loading placeholders and prefer the direct citation when both point to the same note. The formerly pixel-only fixtures now assert real paragraph records. A browser-driven reload left stale Firefox storage in five cases, so keep in-document reload for the pagehide check and wait for host handlers, focus and animation frames rather than adding sleeps.
- On a 375px phone each bottom action is now about 94 × 43px (was 34 × 30px). Return uses the host toggle, restores keyboard focus and the tapped row within two pixels. Next/Previous open below both bars. A short landscape menu exposes the first and last tags by scrolling.
- Use the actual date element as the source guard. Deleting the date used to leave a 107px source in the row. The optional count recipe now leaves a 4px gap to the gear on one-digit counts (was a 3px overlap). Limit extra actions to desktop and apply compact titles to rows with summaries too.
- Keep the paper hues and existing motion. Emphasize the current view, form labels and page headings. Match code actions to User CSS colors and align numeric headings on the two statistics tables. At 375px the display selector reads at 16px and the 51px blank space below the preview is down to its 2px border.

</details>

<details>
<summary>Position, focus and overlays</summary>

- Rechecking a folded article caught a real asynchronous edit (3400px → 1107px). Verify the saved path on reopen too. For shared notes, a link can carry its own ID inside the actual target. If two citations still match equally well, retain focus on the backlink. Tested both directions with named citations and a separate shared note.
- In all three engines, closing Focus after the article fit on one screen reset 135px to zero, a changed outline lost focus, host labels were overwritten and the open preview retained a stale image count. Preserve one transient offset, restore focus, roll back only our own writes and reuse the image observer. Short desktop tag menus now scroll between the bar and reader top. Layout decisions use the same media queries as CSS. The three test engines agreed at 841px on this host.
- Leave ordinary chapter links native, preserve article privacy and keep row observers shallow. Rewriting a block in place without a new element or any size change supplies no reliable signal. Do not persist article contents to guess what changed.
- A row stacking context let later share buttons and the bottom bar receive taps through an open phone sheet. Check the element under real button centers. Returning to the list dispatches the heading click, preserves read state and keeps Space off the host shortcut. The host removes a previous entry when switching, not on the same-row toggle. Do not observe the stream for hypothetical delayed removals. Focus is testable, physical iOS keyboard display is not.
- Keep a single high-contrast selection rule. Move the optional external link away from the bookmark. Align the actual Statistics, Repartition and Unread Dates tables. On FreshRSS 1.31.0, Repartition throws in main.js:1066 even with all 17 Aurora resources suppressed. Leave host code intact.

</details>

<details>
<summary>Preview data, comparisons and follow-up checks</summary>

- The English preview data lives outside the regular seed directory. `npm run previews` copies it to a temporary Compose project. Verify separate photos and the 480 × 300 thumbnail, then confirm the normal 26-article corpus and extension survive a clean reset.
- Same-script calibration on Chromium 147. The updated fixture replaces the whole body and checks focus after scrolling. At `6f6be40`, all eight samples saw 44 point queries over 30 scroll steps, with first 400-heading updates at 7.65 and 7.25ms and repeats at 0.79 and 0.82ms. First menu opens varied from 5.70 to 7.25ms between matched medians. Treat these as diagnostics only.
- The 16-scene visual comparison used `7e8eb0a`. The later performance changes left the styles, icons and thumbnail unchanged.
- With one pixel of overflow, exiting Focus moved 135px to the end (238 or 239px) on all three engines. Use the same one-pixel tolerance both ways. A mobile-opened article needs a focus target when widened on WebKit. Respect changed host titles and distinct accessible labels through refresh, state updates and teardown.
- At 1024 × 420 the Global panel cut off the first tags at y = −271. Bound its static footer menu to the panel. Reader has only the in-text tag overflow on this fixture. The repeated WebKit run passed after one target crash on viewport resize. No check was skipped.
- The mobile thumbnail star already received taps in all engines. Restrict container sizing to desktop where the queries run. Force a full timestamp in the phone test and verify the star remains reachable (8px gap at 320px). At desktop widths, release the stacking priority that trapped the menu backdrop behind the reader and splitter in Chromium and WebKit. Protect the Up button from the host Space shortcut on both sides of 840px. FreshRSS 1.31.0 renders this navigation only in Normal view.

</details>

## Performance after visual approval

<details>
<summary>Benchmark setup, timings and trade-offs</summary>

- Use `63c301f` for A and the proposed script for B, with the same host and CSS. The old order ran 93 synthetic refreshes before opening the menu. This can warm up code used by the old full scan. In that order the median first 400-item opening went from 6.95 to 8.45ms. Check the first menu opening on each new body before repeated refreshes as well.
- In Chromium 147, three ABBA/BAAB runs of the revised benchmark gave 12 samples per version. With 400 headings, median first update went from 8.45 to 7.45ms and a repeated update from 1.055 to 0.090ms. With four headings a repeated update took 0.040 and 0.030ms. Only claim less work while closed. The 400-item first menu opening varied in both directions (pooled medians 8.60 and 8.05ms). All items, focus and 44 point queries in 30 scroll steps were preserved.
- First opening means the first click for that article body. Normal resize and mutation callbacks can already have run. The four-heading case runs first on the same page.
- A closed outline stops measuring headings after three qualify. On opening, read all labels once before adding buttons. Keep comparing the full list while it is open. In all three engines, adding a paragraph kept the open outline focused. Adding a fifth heading dismissed it and the new section was reachable on reopening.
- At 375px, 30 scroll events scheduled 30 desktop hover timers in each engine before the change and none afterwards. Keep clearing pending state on a layout change. Check both sides with a nested scroll and verify actual desktop wheel recovery. No change to reading point sampling, as delaying it risks losing the latest position on a quick switch.
- A separate Reader probe resized 120 synthetic pictures from 120px to 16px and back. All three engines offered 120, then zero, then 120 zoom targets. The observed callbacks took at most 1ms on this host. Keep the shared observer.
- Reused the five scale scenarios at `63c301f` with both scripts on Chromium. On 300 rows (ABBA then BAAB), the median of hover frame p95 values stayed at 16.75ms. Dark-image scroll p95 was 17.00 vs 17.25ms. Both had zero extra layouts in either interaction and zero observer wakeups during 50 simulated writes. In a separate 300-row comparison all 80 j/k switches reached the intended entry. Median per-run keydown to open-event times were 6.88 vs 7.20ms.
- Treat the 180-table stress case as a remaining cost. Synchronous opens took 85.4 vs 80.75ms at 300 rows. At 1,000 rows they took 93.9 vs 99.9ms, then 99.3 vs 96.65ms with event timing enabled. Most of the wait was before the theme's open handler. No consistent speedup or slowdown. Keep FreshRSS navigation and table layout unchanged.

</details>

## Local verification

- `npm run audit:static` (17 rules), `npm run test:gates` (28 tests) and `python3 -B tests/package_test.py` (4 tests) passed.
- After `npm run sandbox:reset`, `npm run verify:all` passed 500 live assertions on FreshRSS 1.31.0. The four Chromium suites passed 97, 107, 68 and 33 checks. The scale suite passed six and Firefox/WebKit passed 189.
- For a rerun, start with a fresh sandbox. Batch 2 needs an unread entry from the same feed as the extension target. Keep entry 004 unread in Batch 1.
- All three engines now check the desktop share backdrop and the Global panel tag menu. Chromium enables row sharing in FreshRSS. Firefox and WebKit can reuse the folded article’s own share menu without changing account preferences. Interrupting preview capture after the first image left no partial set.
- Two builds of `Aurora-3.2.0.zip` and an independent rebuild from `bcd6937` matched byte for byte. SHA-256 is `11cfd0c39b034671a26a1e8e6bf68a741b4b491be433355dd9ea69f0d1ae2ffb` (199,263 bytes, 54 files including both licenses).
- Installed the extracted files in a separate FreshRSS 1.31.0 sandbox. The browser received the packaged script, loaded the thumbnail, listed all four headings, jumped to the last section by keyboard and returned to the list at 375px. No script errors or horizontal overflow on these paths.
- The local integration baseline was `main` at `7e995cb`. Local verification ended with the `v3.2.0` tag. Publication followed separately.
- The independent performance review found no blocker. The follow-up tests at `b6de33b` caught both deliberately introduced errors in a temporary browser session. One truncated the outline while open. The other left stale hover actions after narrowing the window. Both tests passed with the unmodified theme.
