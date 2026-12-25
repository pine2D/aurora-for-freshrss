# Mobile reading follow-up

Base `2b8b1d2` on FreshRSS 1.31.0. Local commits only. Use the disposable
sandbox and synthetic articles. Keep the existing 840 px breakpoint, article
DOM, native navigation and User CSS variables. No phone outline, persistent
reading position, gestures, second fixed bar or new settings.

| Batch | Scope and acceptance | Progress |
| --- | --- | --- |
| 1 | Isolate the image benchmark. Reader scroll must preserve list hover. List scrolling must still transfer it. | 1538302 and 0a5e5e8. Both read states passed 7/7. Review a58529aa closed. Added nested and outside scroll controls (8/8), verified four fault injections. |
| 2 | Article footers in folded and expanded streams, Reader and Global. A single row when possible, B with visible batch text if confirmation is off or unknown. Keep unique dates, menu access and desktop features. | b59b0e7 and 8844d61. Nine comparison scenes. Chromium 101 + 107, Firefox and WebKit 197 passed. Review and visual sign-off pending. |
| 3 | Source and star targets, mobile tools, search, feed drawer and Global. Preserve title density and avoid collisions. | Pending |
| 4 | Fixed menu backdrops, label controls, tags, copy button and Global safe area. Preserve inline popovers and short-screen scrolling. | Pending |

Review each full batch in an independent skeptic pane. Run static checks,
gate tests and affected browsers. Compare real before/after captures in light
and dark with the approved direction before advancing visual batches.
Finish with a clean sandbox run of all suites. Keep private data, generated
screenshots and test logs out of Git.
