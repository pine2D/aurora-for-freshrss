# User CSS Token Contract & Recipes

Aurora v3 (**Refined Paper**) declares all theme design tokens inside `@layer tokens` (`theme/02-tokens.css`) and distraction-free list stream defaults inside `@layer views` (`theme/06-enhancements.css`). Because unlayered CSS sits above `@layer` blocks in the standard CSS Cascade, snippets pasted into FreshRSS's built-in **User CSS** extension override Aurora tokens and hidden list items directly without `!important`.

To open it in FreshRSS 1.31.0:
1. Go to **Configuration → Extensions** (`?c=extension&a=index`).
2. Turn on the **User CSS** switch (disabled by default on a fresh account).
3. Click the **Configure** gear next to **User CSS** (`?c=extension&a=configure&e=User%2BCSS`), paste your snippet, and save.

## Dark Mode & Print Rule

Aurora activates dark tokens only when FreshRSS is set to automatic dark mode (`html.darkMode_auto`) on a screen device (`@media screen and (prefers-color-scheme: dark)`), keeping `@media print` on dark operating systems crisp dark-on-light ink.

- For **dimension or font overrides** (shared across Light, Dark, and Print), declare variables on `:root`.
- For **color overrides**, declare Light values on `:root` and Dark values inside `@media screen and (prefers-color-scheme: dark) { html.darkMode_auto { ... } }`.

---

## Stable Public Tokens

| Category | Token | Default (Light / Dark) | Purpose |
| --- | --- | --- | --- |
| Typography | `--font-sans` | System UI + CJK sans stack | App chrome, list rows, and default prose |
| Typography | `--font-mono` | `JetBrains Mono`, `SF Mono`, … | `<pre>`, `<code>`, `<kbd>` |
| Typography | `--fs-h1` / `--fs-h2` / `--fs-h3` | Desktop `1.5rem` / `1.25rem` / `1.125rem`, mobile `1.25rem` / `1.125rem` / `1.0625rem` | Article title and section headings |
| Typography | `--fs-body` | `1rem` (`16px` @ `16px`) | Article text on every screen |
| Typography | `--fs-base` | `0.96875rem` (`15.5px` @ `16px`) | Base interface text |
| Typography | `--fs-list` | `0.84375rem` (`13.5px` @ `16px`) | Middle list article title size |
| Typography | `--fs-ui` / `--fs-meta` / `--fs-code` | `0.8125rem` / `0.75rem` / `0.8125rem` | Controls, timestamps/badges, and code |
| Layout | `--aside-w` | `200px` through `1140px`, increasing to `240px` at `1240px` | Desktop feed sidebar width |
| Layout | `--list-w-pref` | `clamp(256px, 30vw, 340px)` through `1140px`, rising to `31vw` with a `460px` cap | Default middle pane width before dragging |
| Layout | `--chrome-h` | `46px` | Top toolbar height |
| Surfaces | `--bg-canvas` | `#FBF9F4` / `#1D1B18` | Reading pane & main page canvas |
| Surfaces | `--bg-rail` | `#F2EEE5` / `#161411` | Left feed rail & subtle headers |
| Surfaces | `--bg-list` | `#F6F3EB` / `#191714` | 3-pane middle article list background |
| Surfaces | `--bg-surface` | `#FFFDF9` / `#26231F` | Cards, menus, inputs, and dialogs |
| Surfaces | `--bg-hover` / `--bg-press` | `#E9E3D6` `#DFD8C8` / `#2B2722` `#36312A` | Interactive row & button states |
| Surfaces | `--bg-active` | `#E4EFE9` / `#1C2F27` | Selected feed & current article row fill |
| Surfaces | `--bg-code` / `--bg-pre` / `--fg-pre` | `#EFEAE0` `#1E1C19` `#ECE7DD` | Inline code & fenced `<pre>` colors |
| Ink & Borders | `--text-primary` / `--text-secondary` | `#1F1D1A` `#4B463D` / `#E8E3D9` `#B9B2A4` | Primary & secondary reading ink |
| Ink & Borders | `--text-muted` / `--text-read` | `#666054` `#6B6458` / `#9C9485` `#989082` | Metadata & read article titles (WCAG AA) |
| Ink & Borders | `--border-subtle` / `--border-strong` | `#E3DCCE` `#CAC1B0` / `#2F2B25` `#443E35` | Hairline dividers & control borders |
| Accent | `--accent-solid` / `--accent-solid-hover` | `#22684F` `#1A523E` / `#277458` `#2C8162` | Primary buttons, switches, focus outline |
| Accent | `--accent-text` / `--on-accent` | `#1E5E47` `#FFFFFF` / `#72C9A6` `#FFFFFF` | Accent links/active text & text on solid accent |
| Accent | `--accent-soft` / `--focus-ring` | `rgba(34,104,79,0.11)` / `0.36` | Subtle tint & `3px` outer focus halo |
| Icons | `--list-icon-opacity` / `--list-icon-opacity-hover` | `0.28` `0.92` / `0.30` `0.88` | Resting & hover opacity of inline/touch list row action icons |

> **Internal computed variables (do not override directly):** `--aside-actual-w`, `--list-w`, `--reader-w`, and `--z-*` are live layout/stacking invariants managed by the 3-pane grid and splitter.

---

## Copy-Paste Recipes

### 1. Serif Article Body (Keep UI Chrome Sans-Serif)

```css
article.flux_content .text,
article.flux_content > .content > header h1.title {
  font-family: "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC",
               "Charter", "Iowan Old Style", Georgia, serif;
}
```

### 2. Proportional Font Scaling (Larger or More Compact UI + Reading)

Because all `--fs-*` tokens use `rem`, scaling `html` scales list rows, chrome, and prose together:

```css
/* 106.25% = 17px base; use 93.75% (15px) for higher information density */
html {
  font-size: 106.25%;
}
```

To enlarge the article text and title on both desktop and mobile, use the following settings. The list keeps its usual density.

```css
:root {
  --fs-body: 1.0625rem; /* 17px @ 16px root */
  --fs-h1:   1.625rem;
}
```

### 3. Custom Sidebar & Default List Width

```css
@media (min-width: 1141px) {
  :root {
    --aside-w: 260px;
    --list-w-pref: 420px; /* Dragging or double-clicking the splitter still works */
  }
}
```

### 4. Slate Ink Blue Accent (Light + Dark WCAG AA)

```css
:root {
  --accent-solid:       #1E4E79;
  --accent-solid-hover: #163B5C;
  --accent-text:        #1A466D;
  --accent-soft:        rgba(30, 78, 121, 0.11);
  --focus-ring:         rgba(30, 78, 121, 0.36);
  --bg-active:          #E5EEF7;
}

@media screen and (prefers-color-scheme: dark) {
  html.darkMode_auto {
    --accent-solid:       #2B6CB0;
    --accent-solid-hover: #2F73B7;
    --accent-text:        #8AC4FF;
    --accent-soft:        rgba(138, 196, 255, 0.14);
    --focus-ring:         rgba(138, 196, 255, 0.44);
    --bg-active:          #1A2836;
  }
}
```

### 5. Neutral Cool Paper / OLED Deep Dark Surfaces

```css
:root {
  --bg-canvas:     #FFFFFF;
  --bg-list:       #F8F9FA;
  --bg-rail:       #F1F3F5;
  --bg-surface:    #FFFFFF;
  --bg-hover:      #E9ECEF;
  --bg-press:      #DEE2E6;
  --border-subtle: #E2E6EA;
  --border-strong: #CBD2D9;
}

@media screen and (prefers-color-scheme: dark) {
  html.darkMode_auto {
    --bg-canvas:     #0D0E10;
    --bg-list:       #111315;
    --bg-rail:       #0A0B0D;
    --bg-surface:    #181A1E;
    --bg-hover:      #212429;
    --bg-press:      #2B2F36;
    --border-subtle: #262A30;
    --border-strong: #3A4048;
  }
}
```

### 6. Stronger Resting List Action Icons

By default Aurora floats desktop bookmark/label actions into the right-edge timestamp slot on row hover/focus (zero idle left/right gutter; starred rows show a gold star beside the timestamp) and keeps touch/inline row action icons subtle (`0.28` Light / `0.30` Dark). Override `--list-icon-opacity` to make touch or restored inline icons more prominent:

```css
:root {
  --list-icon-opacity: 0.65;
  --list-icon-opacity-hover: 0.95;
}

@media screen and (prefers-color-scheme: dark) {
  html.darkMode_auto {
    --list-icon-opacity: 0.58;
    --list-icon-opacity-hover: 0.92;
  }
}
```

### 7. Restore Hidden List Row Elements (Read Toggle, Source, External Link, Day Dividers)

Aurora hides the inline read toggle, website source column, external link icon, and day transition dividers in `theme/06-enhancements.css` (`@layer views`) so article titles get maximum horizontal space on desktop and mobile. Keep only the selectors you want to bring back:

```css
/* Restore inline read/unread toggle, website source, and row-end external link */
ul.flux_header > li.item.manage:has(> a.item-element.read),
ul.flux_header > li.item.website,
ul.flux_header > li.item.link:has(> a) {
  display: flex;
}

/* Restore day/group divider bars between articles */
body.normal main#stream > .transition {
  display: flex;
}
```
