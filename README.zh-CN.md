# Aurora for FreshRSS

[English](README.md) · 简体中文

Aurora 是一款采用暖白纸张色调的 [FreshRSS](https://freshrss.org/) 原生主题。你可以在桌面三栏中挑选文章，也可以收起列表，专心读完长文。

**[下载最新版](https://github.com/pine2D/aurora-for-freshrss/releases/latest)** · [安装](#安装) · 已在 FreshRSS 1.31.0 上测试 · [GPL-3.0-or-later](LICENSE)

![浅色模式下并排显示订阅源、文章列表和正文](docs/screenshots/v3-desktop-light.png)

## 阅读体验

### 桌面三栏

订阅源、文章列表和正文并排显示。拖动分隔线就能调整列表宽度。列表变窄时，长标题可以换到第二行。

点击正文底栏的「专注」，就能暂时收起左侧的订阅源和文章列表。按 `j`、`k` 切换文章，点击「退出专注」或按 Esc 恢复三栏。

<details>
<summary>查看专注模式下展开的目录</summary>

![正文居中显示，目录列出三个小节并突出显示当前标题](docs/screenshots/v3-desktop-focus.png)

</details>

### 长文阅读

在**桌面三栏和专注模式**下，正文底栏上方的细线显示阅读进度。文章有至少三个可见标题时，点击「目录」就能跳到相应章节。在同一标签页重开没读完的文章，会尽量回到上次读到的段落。读到底后再打开，就从头开始。

- 点击脚注即可在文内查看，折叠的注释会自动展开。脚注有指向当前引用的返回链接时，按回车即可回到原处。
- 点开长图可上下滚动。用左右方向键、翻图按钮或左右滑动，查看同一篇文章中的其他图片。
- 代码可以一键复制。在手机上横向滚动代码时，复制按钮始终位于首行上方。

### 手机阅读

点日期旁的来源名，就能只看这个订阅源。列表为来源名留出更多空间，收藏星标也更容易点中。向下阅读时，顶部工具栏会自动收起。从折叠列表打开文章后，点底部的「列表」即可回到刚才的条目。

<p align="center">
  <a href="docs/screenshots/v3-mobile-375.png"><img src="docs/screenshots/v3-mobile-375.png" width="46%" alt="手机文章列表，标题下方显示来源、日期和收藏星标"></a>
  <a href="docs/screenshots/v3-mobile-article.png"><img src="docs/screenshots/v3-mobile-article.png" width="46%" alt="手机正文阅读，底部导航栏中有「列表」按钮"></a>
</p>

文末空间不足时，操作按钮会收起文字。批量已读的确认提示关闭或状态不明时，保留操作说明。[手机设置](docs/MOBILE_SETTINGS.md#phone-settings)中的长说明可在输入框上方换行，时间单位紧跟数值。

### 外观与自定义

开启 FreshRSS 的自动深色模式后，Aurora 会在暖白和炭黑之间切换。中英文正文在桌面和手机上使用相同的默认字号。用[自定义样式](docs/CUSTOM_CSS.md#8-scan-a-busy-list--快速扫读)，还可以显示未读数和桌面列表中的来源图标。

<details>
<summary>查看桌面和手机的深色模式</summary>

![深色模式下的桌面三栏](docs/screenshots/v3-desktop-dark.png)

<p align="center">
  <img src="docs/screenshots/v3-mobile-article-dark.png" width="375" alt="手机深色模式下的同一篇文章">
</p>

</details>

## 安装

从 [GitHub 发布页](https://github.com/pine2D/aurora-for-freshrss/releases/latest) 下载 `Aurora-*.zip` 安装包并解压。请保留完整的 `Aurora` 文件夹，包括阿拉伯语等从右到左的界面所需的 `.rtl.css` 文件。无需编译或安装扩展。

### 普通安装

将 `Aurora` 文件夹复制到 FreshRSS 安装目录下的 `p/themes/` 中。确认文件路径为 `p/themes/Aurora/metadata.json`。

### Docker 安装

将 `Aurora/` 放在 Compose 文件旁。在 FreshRSS 服务已有的挂载列表中加入下面这一项，然后沿用原有 Compose 配置重新部署该服务。

```yaml
volumes:
  - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
```

### 启用 Aurora

打开 **配置 → 显示 → 主题**，选择 **Aurora**，点击 **提交**。

要使用三栏布局，请在宽度超过 840 像素的窗口中使用普通视图，保持文章默认折叠。如果已安装 **ThreePanesView**，请先停用。默认展开文章或使用从右到左的界面时，正文按单栏排列。

如需试用当前源码版本，在仓库根目录运行 `npm run package:theme`，安装 `dist/` 中生成的压缩包。

[更新与排障](docs/INSTALL.md#中文) · [自定义样式](docs/CUSTOM_CSS.md) · [更新日志](CHANGELOG.zh-CN.md) · [反馈问题](https://github.com/pine2D/aurora-for-freshrss/issues) · [参与贡献](docs/CONTRIBUTING.md)
