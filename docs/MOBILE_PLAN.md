# Mobile reading follow-up

Base `2b8b1d2` on FreshRSS 1.31.0. Local commits only. Use the disposable
sandbox and synthetic articles. Keep the existing 840 px breakpoint, article
DOM, native navigation and User CSS variables. No phone outline, persistent
reading position, gestures, second fixed bar or new settings.

| Batch | Scope and acceptance | Progress |
| --- | --- | --- |
| 1 | Isolate the image benchmark. Reader scroll must preserve list hover. List scrolling must still transfer it. | 1538302, 0a5e5e8 and 2faed4f. Both initial read states passed 7/7. Review a58529aa closed. Nested and outside scroll checks brought the total to 8/8. Four fault injections detected. |
| 2 | Article footers in folded and expanded streams, Reader and Global. Use one row when possible. Keep the bulk action label when confirmation is off or unknown. Keep unique dates, menu access and desktop features. | b59b0e7, 8844d61, 4ff7ce2 and ce45fa6. Both blockers and all three advisories from review 1de298d8 verified and closed. Visual sign-off received. Review the remaining two batches together. |
| 3 | Source and star targets, mobile tools, search, feed drawer and Global. Preserve title density and avoid collisions. | Six comparison scenes (45a20de). Standard source and star targets now measure 36px and 40px high. Check title width against the available row after scrollbar reservation. Independent review pending. |
| 4 | Fixed menu backdrops, label controls, tags, copy button and Global safe area. Preserve inline popovers and short-screen scrolling. | Pending |

At `ce45fa6`, a fresh sandbox passed 527 live checks including 8 performance
checks and 205 Firefox/WebKit checks. The 15-image dark scroll added zero
layouts over 20 frames. All 17 static rules, 29 gate tests and 4 package
tests passed. The default phone footer measured 55 px at 320–430 px,
down from 129 px on the 423 px English-label example. A long bulk label
can wrap beside the original link without shrinking enlarged text.

To reproduce the 11 comparisons, run `npm run sandbox:reset` and
`node tests/mobile/capture.mjs`. Review the 320 px enlarged and reduced
control sets, the 423 px example and the confirmation-off case. Reset
again before `npm run verify:all` because opening entries marks them read.

Review each full batch in an independent skeptic pane. Run static checks,
gate tests and affected browsers. Compare real before/after captures in light
and dark with the approved direction before advancing visual batches.
Finish with a clean sandbox run of all suites. Keep private data, generated
screenshots and test logs out of Git.
