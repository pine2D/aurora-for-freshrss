# Mobile settings and RTL follow-up

Baseline `v3.2.1` (`5a0e16d`), FreshRSS 1.31.0, synthetic data only. Keep the
840px boundary, 16px controls, original markup, keyboard behavior, theme
manifest order and plain-file installation. No release or deployment here.

| Batch | Scope | Verification |
| --- | --- | --- |
| 1 | Archiving, Reading, category and feed editors | `4918f3e` study, `a8201f6` layout. All 16 failing cases now pass, original B3 68/68. Review 1172d112. |
| 2 | Advanced search, filter previews, long selections, feed help, statistics and picker popup | `3de9f8f`, `f3860c3`. All nine additional failures fixed, original B4 33/33. Review bdec3986. |
| 3 | Mobile regression suite | `npm run verify:settings` 134/134. Injected overflow, overlap, row split and hidden units were all detected while the page-width check passed. |
| 4 | Native RTL entry points and installation archive | Pending. Switch the sandbox account language, check responses and load the extracted package. |

Compare light and dark screenshots against the baseline. Review each batch
independently before closing it. Keep the article stream untouched. Sharing
column density and shortcut styling are optional and outside these fixes.
