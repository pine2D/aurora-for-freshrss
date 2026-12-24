# Reading polish and local release

Baseline `bae7fc7` on the reading branch, FreshRSS 1.31.0. This is an incremental refinement of Refined Paper. Use the disposable sandbox with the 26 seeded entries. Keep the native DOM, actions, shortcuts, User CSS, system fonts, layout breakpoint at 840px and print/RTL/accessibility fallbacks. No new settings store, build step, remote assets, host patches, production data or publication.

## Work and acceptance

Each milestone has a separate adversarial review. Verify observations in the sandbox, record dispositions here, then rerun affected checks. A failure in one lane need not block unrelated work.

| Milestone | What must be true | Status |
| --- | --- | --- |
| 1. Close reading fixes | Recheck scrolled paragraph splits, empty references and multiple backlinks with keyboard focus. | Verified, including the second review. B2 92/92, Firefox/WebKit 159/159 |
| 2. Scan the list | More legible medium-width headlines without adding a line to every desktop entry. Distinguish read, unread, selected and starred. Preserve working dates, source filters, thumbnails, actions and unread/error indicators. | Passed, including all three review findings and a repeat of B1/B3 |
| 3. Phone navigation | From a scrolled list open, read, return to the same row, use bottom controls, drawer, search, filters and mark-read. Test 320/375/840 and crossing 841. | e75b45a passed. Reviewing phone sheet hit targets and host behavior |
| 4. Visual consistency | Review light and dark hierarchy, spacing, focus, forms and feedback across the route inventory below. Keep motion purposeful and respect reduced motion. | Inspected 13 real comparisons. 28 gates and B1–B4 passed (94/91/66/31). Review pending |
| 5. Compatibility | Reproduce menu clipping, title ownership, preview resize, reading and anchor edge cases. Fix consequential failures with targeted tests. Document intentional limits. | Verified in B1/B2/B3 (94/96/67) and Firefox/WebKit (167). Review pending |
| 6. Performance | After visual review, compare matched alternating runs on the same machine, including long lists, article navigation, outline, images and scrolling. Retain only measured improvements that preserve behavior. | Pending |
| 7. Local release | Fresh full suite, package safeguards, reproducible archive and checksum, extracted install, visual comparison and fast-forward preflight. Hold external release and push. | Pending |

## Surfaces and checks

- Normal list (collapsed, expanded, narrow, empty, dated and undated, summary, thumbnails, actions, long feed and search), splitters, subscriptions rail, menus, labels, filters, toolbar and mobile drawer.
- Reading pane, focus, Reader and Global panel, media, code, tables, notes, article footer, outline, keyboard and touch. Include RTL, no JavaScript fallbacks, forced colors, reduced motion and print.
- Login, profile, display, reading, archiving, sharing, shortcuts, queries, extensions, privacy, subscription management, slider, import/export, statistics, logs, administration, system checks, about and missing pages. Use existing Chromium route suites and Firefox/WebKit checks. Distinguish unsupported routes and emulation from real devices.

## Evidence and decisions

- At 1024 × 740, 22 of 26 seeded headlines were truncated. Stacking every date removed truncation but left only nine titles above the fold. A two-line cap beside the date cut truncations to three with 13 titles visible. At 1440 × 900 the latter kept 22 titles in view. The phone already had a metadata line with unused space. Reuse the host source link there where it fits. Preserve wide desktop density, give exact sidebar counts and source icons as optional CSS.
- At 375px opening the first entry left a clipped copy of its headline under the toolbar. Check host scroll and collapse behavior before adding controls. Keep document scrolling and the host's entry actions.
- Independent review agreed on keeping the wide list compact, optional sidebar counts, touch targets and measured performance work. The host already accounts for desktop sticky navigation (41 j/k steps, no clipping). On phones it subtracts 42px even when both bars cover 88px. Address this difference and preserve native Up, Previous and Next. Keep ordinary chapter links native and leave position storage scoped to the desktop reading pane. A window-wide tracker would also record list and drawer scrolling.
- The 13-tag fixture starts at y = −216 on a 667 × 375 phone and −59 at 1024 × 420. Both menus need bounded scrolling. Separately, all three engines lost the focused image button when width went from 120 to 12 and back to 120 before a resize delivery. Restart observation on keyboard recheck and test that exact sequence.
- Reading review reproduced the shift after a hidden sibling (3510px reopened at 5804px) and a shared note returning focus to the wrong citation. Verify each child index up to the article only on exit, ignore one-screen loading placeholders and prefer the direct citation when both point to the same note. The formerly pixel-only fixtures now assert real paragraph records. A browser-driven reload left stale Firefox storage in five cases, so keep in-document reload for the pagehide check and wait for host handlers, focus and animation frames rather than adding sleeps.
- On a 375px phone each bottom action is now about 94 × 43px (was 34 × 30px). Return uses the host toggle, restores keyboard focus and the tapped row within two pixels. Next/Previous open below both bars. A short landscape menu exposes the first and last tags by scrolling.
- Use the actual date element as the source guard. Deleting the date used to leave a 107px source in the row. The optional count recipe now leaves a 4px gap to the gear on one-digit counts (was a 3px overlap). Limit extra actions to desktop and apply compact titles to rows with summaries too.
- Keep the paper hues and existing motion. Emphasize the current view, form labels and page headings. Match code actions to User CSS colors and align numeric headings on the two statistics tables. At 375px the display selector reads at 16px and the 51px blank space below the preview is down to its 2px border.
- Rechecking a folded article caught a real asynchronous edit (3400px → 1107px). Verify the saved path on reopen too. For shared notes, a link can carry its own ID inside the actual target. If two citations still match equally well, retain focus on the backlink. Tested both directions with named citations and a separate shared note.
- In all three engines, closing Focus after the article fit on one screen reset 135px to zero, a changed outline lost focus, host labels were overwritten and the open preview retained a stale image count. Preserve one transient offset, restore focus, roll back only our own writes and reuse the image observer. Short desktop tag menus now scroll between the bar and reader top. Layout decisions use the same media queries as CSS. The three test engines agreed at 841px on this host.
- Leave ordinary chapter links native, preserve article privacy and keep row observers shallow. Rewriting a block in place without a new element or any size change supplies no reliable signal. Do not persist article contents to guess what changed.
