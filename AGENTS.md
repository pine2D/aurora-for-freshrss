# Aurora for FreshRSS

Aurora is a zero-build native FreshRSS theme. Keep all runtime assets in `theme/`. Preserve the manifest order, system fonts and the public User CSS variables.

- Read [Contributing](docs/CONTRIBUTING.md) and the [FreshRSS host contracts](docs/FRESHRSS_STRUCTURE.md) before changing layout or event handling.
- Keep the original article DOM, the 840 px breakpoint, keyboard navigation, RTL fallback, reduced motion, forced colors and print support.
- Avoid containing blocks on list rows and deep observers on the article stream. Measure before changing performance-sensitive code.
- Use only the disposable sandbox. Never run live tests against personal feeds or commit credentials, screenshots of private data or local settings.
- Run `npm run audit:static`, `npm run test:gates` and affected browser suites. Add a regression test for each fix. Inspect light, dark and mobile screenshots for visual changes.
- Keep both READMEs and changelogs consistent. Use synthetic content for previews. Preserve license and attribution notices.
