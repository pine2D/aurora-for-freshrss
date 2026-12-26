# Aurora for FreshRSS

English · [简体中文](README.zh-CN.md)

A native [FreshRSS](https://freshrss.org/) theme with warm paper tones, a three-pane desktop layout and room for long reads.

**[Download the latest release](https://github.com/pine2D/aurora-for-freshrss/releases/latest)** · [Install](#install) · Tested on FreshRSS 1.31.0 · [GPL-3.0-or-later](LICENSE)

![Feeds, articles and an open story in Aurora’s light theme](docs/screenshots/v3-desktop-light.png)

## Reading with Aurora

### Three panes on desktop

Keep your feeds, article list and open article side by side. Drag the divider to resize the list. Long headlines wrap to a second line when space is tight.

Choose **Focus** in the article toolbar to hide both lists. Press `j` or `k` to switch articles. Choose **Exit focus** or press Escape to return to three panes.

<details>
<summary>Preview Focus with the table of contents open</summary>

![A centred article with a menu of three sections and the current heading highlighted](docs/screenshots/v3-desktop-focus.png)

</details>

### Long reads

In the **desktop three-pane view and Focus mode**, a line above the article toolbar shows your progress. **Contents** appears when the article has at least three visible headings. Reopen an unfinished article in the same tab to pick up where you left off. After you reach the end, it opens at the top again.

- Follow footnotes even inside collapsed sections. If a note links back to the reference, press Enter to return.
- Open a tall image to scroll through it. Use the arrow keys, on-screen buttons or a swipe to browse images in the same article.
- Copy code in one click. On phones, the copy button stays above the first line as you scroll sideways.

### On your phone

Tap the feed name next to a date to see just that feed. The list leaves room for longer names and makes the star easier to tap. As you read, the top toolbar slides away. If you opened an article from a collapsed list, tap **List** at the bottom to return to its row.

<p align="center">
  <a href="docs/screenshots/v3-mobile-375.png"><img src="docs/screenshots/v3-mobile-375.png" width="46%" alt="Phone list with feed names, dates and stars below each headline"></a>
  <a href="docs/screenshots/v3-mobile-article.png"><img src="docs/screenshots/v3-mobile-article.png" width="46%" alt="Open article with the List button in the bottom navigation bar"></a>
</p>

Article actions switch to icons when space is tight. The bulk read action keeps its label if confirmation is off or unavailable. In [phone settings](docs/MOBILE_SETTINGS.md#phone-settings), descriptions wrap above the fields and time units stay beside their values.

### Appearance and customisation

FreshRSS’s automatic dark mode switches Aurora between warm paper and charcoal. Chinese and English articles use the same default text size on phones and desktops. [User CSS recipes](docs/CUSTOM_CSS.md#8-scan-a-busy-list--快速扫读) let you show unread counts and desktop feed icons.

<details>
<summary>Preview dark mode on desktop and phone</summary>

![Aurora’s three panes in dark mode](docs/screenshots/v3-desktop-dark.png)

<p align="center">
  <img src="docs/screenshots/v3-mobile-article-dark.png" width="375" alt="The same article in dark mode on a phone">
</p>

</details>

## Install

Download `Aurora-*.zip` from [Releases](https://github.com/pine2D/aurora-for-freshrss/releases/latest) and unzip it. Keep the entire `Aurora` folder, including the `.rtl.css` files for right-to-left languages such as Arabic. No build tools or extensions are required.

### Standard installation

Copy `Aurora` into your FreshRSS installation’s `p/themes/` directory. Check that `p/themes/Aurora/metadata.json` exists.

### Docker

Place `Aurora/` next to your Compose file. Add the following mount to the FreshRSS service’s existing volumes, then redeploy that service with your usual Compose settings.

```yaml
volumes:
  - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
```

### Enable Aurora

In **Configuration → Display → Theme**, select **Aurora** and click **Submit**.

For three panes, use normal view with articles collapsed in a window wider than 840 px. Disable **ThreePanesView** if installed. Expanded articles and right-to-left layouts use a single stream.

To try a source checkout, run `npm run package:theme` in the repository root and install the ZIP from `dist/`.

[Updates and troubleshooting](docs/INSTALL.md) · [Customise with User CSS](docs/CUSTOM_CSS.md) · [Changes](CHANGELOG.md) · [Report an issue](https://github.com/pine2D/aurora-for-freshrss/issues) · [Contribute](docs/CONTRIBUTING.md)
