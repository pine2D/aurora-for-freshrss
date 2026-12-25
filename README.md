# Aurora for FreshRSS

English · [简体中文](README.zh-CN.md)

A native [FreshRSS](https://freshrss.org/) theme with warm paper tones, a three-pane desktop layout and room for long reads.

**[Download the latest public release](https://github.com/pine2D/aurora-for-freshrss/releases/latest)** · Tested on FreshRSS 1.31.0 · [GPL-3.0-or-later](LICENSE)

![Feeds, articles and an open story in Aurora’s light theme](docs/screenshots/v3-desktop-light.png)

## Reading with Aurora

- Keep your feeds, article list and current story side by side. Drag the divider to resize the list.
- Narrow lists wrap long headlines onto a second line. On phones, tap the source beside the date to filter by feed. Standard rows give source names more room and make the star easier to tap. [User CSS recipes](docs/CUSTOM_CSS.md#8-scan-a-busy-list--快速扫读) add unread counts and desktop feed icons.
- In the three-pane view, choose **Focus** at the bottom of the article to hide both lists. Use `j` and `k` to switch articles. Choose **Exit focus** or press Escape to bring the lists back.
- In the desktop three-pane view and Focus mode, a thin line above the article toolbar shows your progress through long reads. Choose **Contents** to jump between sections when the article has at least three visible headings.
- In either layout, reopen an unfinished article in the same tab to pick up where you left off. Once you reach the end, it opens at the top again.
- Switch between warm paper and charcoal with FreshRSS’s automatic dark mode.
- Read mixed Chinese and English text at the same default size on desktop and mobile. Copy code in one click. On phones, the button stays above the first line as you scroll sideways.
- Follow a footnote within the article, even inside a collapsed section. When the note links back to your reference, press Enter to return.
- Open an image to scroll through a tall illustration. Use the arrows or swipe sideways to browse other images in the same article.
- On phones, tap **List** in the bottom bar to collapse the article and return to its row. The upper toolbar slips away as you scroll. At the end of an article, controls switch to icons when space is tight. The bulk read action keeps its text if confirmation is disabled or unavailable.
- On phones, archive limits and duplicate filters put the number below the description. Time units stay next to their values, including in feed and category editors.

<details>
<summary>Dark mode and mobile previews</summary>

![The same story in dark mode](docs/screenshots/v3-desktop-dark.png)

<img src="docs/screenshots/v3-mobile-375.png" width="42%" alt="Mobile article list"> <img src="docs/screenshots/v3-mobile-article.png" width="42%" alt="Mobile reading view">

</details>

## Install

Choose the `Aurora-*.zip` asset on the release page. To try the version in this checkout, run `npm run package:theme` in the repository root and use the ZIP in `dist/`.

1. For a standard installation, unzip the download and copy the **Aurora** folder into your FreshRSS installation’s `p/themes/` directory. No build tools or extensions are required. Skip to step 3.
2. **Using Docker?** Unzip the download and place `Aurora/` next to your Compose file. Add this entry to the FreshRSS service’s existing volumes and redeploy that service with your usual Compose settings.

   ```yaml
   volumes:
     - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
   ```

3. In **Configuration → Display → Theme**, select **Aurora** and click **Submit**.

For three panes, use normal view with articles collapsed on a screen wider than 840 px. Disable **ThreePanesView** if installed. Expanded articles and right-to-left layouts use a single stream. Keep the `.rtl.css` files when copying the theme so FreshRSS can load it in languages such as Arabic.

[Updates and troubleshooting](docs/INSTALL.md) · [Customise with User CSS](docs/CUSTOM_CSS.md) · [Changes](CHANGELOG.md) · [Report an issue](https://github.com/pine2D/aurora-for-freshrss/issues) · [Contribute](docs/CONTRIBUTING.md)
