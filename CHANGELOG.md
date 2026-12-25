# Changes

[简体中文](CHANGELOG.zh-CN.md)

## Unreleased

- On phones, archiving limits and duplicate filters leave room for the full description. Time units stay beside the number in settings, feed and category editors, and advanced search.
- Long filter buttons and XPath examples wrap. Browsers that support multiline selections can show the full selected text. The statistics toolbar fits its Manage action, and the source preview fits a landscape phone.
- FreshRSS now loads Aurora in right-to-left languages such as Arabic. The release ZIP includes all seven RTL stylesheets.

## 3.2.1

- On phones, tapping the dimmed area around a menu closes it without activating the navigation bars. You can reach the first row of each submenu under More and scroll through labels in a single panel. Tags are easier to tap.
- On phones, the copy button sits above the first line of code. Printed code no longer reserves space for the button. The Global panel leaves room for the home indicator.
- Phone lists show more of each feed name. The star, toolbar buttons, search field and feed links in the drawer and Global view are easier to tap. The toolbar still fits on one row.
- Phone footers now fit the article width. Buttons have larger touch targets, repeated dates take no extra row, and bulk read results stay visible.
- Scrolling the article in the desktop three-pane view keeps controls under the pointer in the list or sidebar visible.

## 3.2.0

- Narrower lists give long headlines a second line. The current title uses the theme accent. On phones, dated entries without a thumbnail or reader button show the available source filter beside the date.
- The phone navigation bar has larger tap targets and a List button for returning to the current row. Search receives focus when opened. Long tag menus scroll within the screen in landscape.
- Desktop tag and share menus now keep clicks from reaching the article or the divider underneath. Pressing Space on Previous, Up or Next no longer opens the article website.
- Updating a long article with Contents closed now checks only enough headings to show the button. Scrolling on phones skips desktop hover checks.
- A focused image that briefly shrinks during keyboard use becomes reachable with Tab again when it grows back.
- Settings have clearer headings and larger phone inputs. Subscription groups are easier to pick out, and numbers line up with their headings in Statistics. The copy button follows custom code colors.
- Short desktop windows can scroll through the full tag menu. If Focus fits the whole article, leaving Focus restores the previous line. A changing outline returns keyboard focus to Contents or the article. Image previews update their size and count as photos resize.
- Article text now defaults to 1rem (16px at the standard browser setting) on desktop and mobile. User CSS overrides for the article title and body now work on phones too.
- Refined spacing for headings, mixed Chinese and English text, quotes, lists, code, tables and captions. Portrait videos fit within the screen.
- Footnotes open in place when their links match the article URL, including its query parameters. Encoded anchors work in both directions, and collapsed notes open automatically. When a shared note has separate return links, Enter returns to the reference you followed, even if the return link has its own ID. If the references cannot be distinguished, focus stays on the return link you used.
- Widening a three-pane window past 1140px no longer makes the article suddenly narrower. The divider disappears when you leave the three-pane view.
- Scroll tall images vertically in the preview to read details at a larger size.
- Browse images in the same article with the on-screen arrows, arrow keys or a horizontal swipe. The preview shows the position and caption, skips linked images and small decorations, and stops at either end. Close it to return to the image you opened.
- Resizing the reading pane updates which images you can reach with Tab. If the focused image shrinks to a thumbnail, pressing Space no longer opens the article website.
- The desktop article toolbar adapts as you resize the reading pane. It hides the timestamp only if the article header already shows it, then shortens actions to icons. Hover or use Tab to see each action’s name.
- Choose **Focus** in the toolbar to center the current article at your FreshRSS reading width. Switch articles with `j` and `k`. Choose **Exit focus** or press Escape to restore the layout. Focus resets on reload.
- In the desktop three-pane view and Focus mode, **Contents** shows the current section and lets you jump to a heading. It appears when the article has at least three visible headings.
- In both views, a thin line above the toolbar shows your progress through articles at least three screens long.
- In the three-pane view and Focus mode, reopen an article in the same tab to resume reading, even after a refresh or a change of feed or search. The tab remembers up to 40 positions and clears each one when you finish the article.
- If an extension inserts an element before your place, splits an earlier paragraph or replaces the current one without changing the layout height, you can keep scrolling and reopen the article at the same offset after a refresh or search.
- Aligned icons, text and timestamps in the article toolbar on high-density displays.

## 3.1.0

First public release of Aurora for FreshRSS.

- Read in three adjustable panes on desktop or a single stream on smaller screens.
- Browse with a compact mobile toolbar and see article actions on hover or keyboard focus.
- Switch between light and dark palettes, zoom images and copy code.
- Adjust typography, colors and list details with [User CSS](docs/CUSTOM_CSS.md).
