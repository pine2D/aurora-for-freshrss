# Mobile reading follow-up

Base `2b8b1d2` on FreshRSS 1.31.0. Local commits only. Use the disposable
sandbox and synthetic articles. Keep the existing 840 px breakpoint, article
DOM, native navigation and User CSS variables. No phone outline, persistent
reading position, gestures, second fixed bar or new settings.

| Batch | Scope and acceptance | Progress |
| --- | --- | --- |
| 1 | Isolate the image benchmark. Reader scroll must preserve list hover. List scrolling must still transfer it. | 1538302, 0a5e5e8 and 2faed4f. Both initial read states passed 7/7. Review a58529aa closed. Nested and outside scroll checks brought the total to 8/8. Four fault injections detected. |
| 2 | Article footers in folded and expanded streams, Reader and Global. Use one row when possible. Keep the bulk action label when confirmation is off or unknown. Keep unique dates, menu access and desktop features. | b59b0e7, 8844d61, 4ff7ce2 and ce45fa6. Both blockers and all three advisories from review 1de298d8 verified and closed. Visual sign-off received. |
| 3 | Source and star targets, mobile tools, search, feed drawer and Global. Preserve title density and avoid collisions. | 45a20de, a50d28c, 4955a40 and 8337597. Seven scenes. Review a247ab14 found a 10px RTL tap gap. Logical padding, even toolbar sizing and the 40px star with the source hidden were verified. Review closed. |
| 4 | Fixed menu backdrops, label controls, tags, copy button and Global safe area. Preserve inline popovers and short-screen scrolling. | 154ee7b, b863e3b, 87c61d6 and 6df7d7f. Ten scenes. Review c2f57ff4 found More intercepted submenu clicks. Verified absolute wrappers, one scroll area per sheet and screen-only space for Copy. Review closed. |

## Verification

- FreshRSS 1.31.0, clean synthetic sandbox at `6df7d7f`. All 17 static rules,
  29 gate tests and 4 package tests passed. `npm run verify:all` passed
  577 live checks (332 Chromium, 8 performance, 237 Firefox/WebKit). All 15 dark-mode images
  decoded. Scrolling added zero layouts over 20 frames.
- The 423px English footer example went from 129px to 55px. Turning off
  confirmation keeps the bulk action label. Enlarged text can wrap.
- Standard two-line rows stayed at 93px at 320px. Source and star targets
  are 36px and 40px high. Replaying the prior styles with an oversized
  date caught all three toolbar, row and drawer faults.
- Five new checks failed on `8337597` and passed after the final fixes.
  Each of the three browsers passed all 33 phone checks. The 568×320 label
  sheet scrolls to the last option. A simulated 34px inset leaves 44px
  below the Global panel. Print omits the copy button and its extra space.

To reproduce the 11 footer comparisons, run `npm run sandbox:reset` and
`node tests/mobile/capture.mjs`. For the 17 list and menu comparisons,
reset and run `node tests/mobile/capture.mjs both`. Each scene compares
v3.2.0, the CSS study and the working tree. Reset again before
`npm run verify:all` because opening entries marks them read.

The two independent skeptic reviews are closed. The combined Chromium
comparison covers light, dark, portrait, landscape and simulated RTL.
It is ready for the maintainer's visual review. No merge, push or deployment.
