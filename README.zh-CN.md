# Aurora for FreshRSS

[English](README.md) · 简体中文

Aurora 是一款 [FreshRSS](https://freshrss.org/) 原生主题。温暖的纸张色调，桌面三栏布局，让你从浏览订阅到细读长文都能留在同一页。

**[下载最新公开版](https://github.com/pine2D/aurora-for-freshrss/releases/latest)** · 已在 FreshRSS 1.31.0 上测试 · [GPL-3.0-or-later](LICENSE)

![浅色模式下并排显示订阅源、文章列表和正文](docs/screenshots/v3-desktop-light.png)

## 阅读体验

- **三栏阅读**　订阅源、文章列表和正文并排显示，拖动分隔线就能调整列表宽度。
- **快速扫读**　列表变窄时，长标题可换到第二行。在手机上，点日期旁的来源即可只看该订阅源。常规列表为来源名留出更多空间，收藏按钮也更容易点中。也可以用[自定义样式](docs/CUSTOM_CSS.md#8-scan-a-busy-list--快速扫读)显示未读数和桌面来源图标。
- **专注阅读**　在桌面三栏视图中，点击正文底部的「专注」可暂时收起订阅源和文章列表。按 `j`、`k` 切换文章，点击「退出专注」或按 Esc 恢复三栏。
- **明暗切换**　跟随 FreshRSS 的自动深色模式，在暖白和炭黑之间切换。
- **正文排版**　桌面和手机正文默认字号一致，兼顾中英文混排。代码可一键复制。在手机上横向滚动代码时，复制按钮始终位于首行上方。
- **脚注**　点击脚注可在文内查看，折叠的注释会自动展开。脚注有指向当前引用的返回链接时，按回车即可回到刚才读到的地方。
- **目录与进度**　桌面三栏和专注阅读中，正文有至少三个可见标题时，可点底栏的「目录」跳转。长文底栏上方的细线显示阅读进度。
- **接着读**　在桌面三栏或专注模式下，用同一标签页重开没读完的文章，会尽量回到上次读到的段落。读到底后再打开，从头开始。
- **看图**　点开长图可上下滚动。用左右方向键、翻图按钮或左右滑动，查看同一篇文章中的其他图片。
- **手机阅读**　向下阅读时顶部工具栏自动收起。在折叠列表中打开文章后，点底部「列表」即可收起正文，回到刚才的条目。文末空间不足时，操作按钮会收起文字。批量已读的确认提示关闭或状态不明时，保留操作说明。
- **手机设置**　在归档和重复文章过滤规则中，数字框位于说明下方。时间和单位排在同一行，编辑订阅源或分类时也一样。

<details>
<summary>查看深色模式和手机预览</summary>

![同一篇文章在深色模式下的效果](docs/screenshots/v3-desktop-dark.png)

<img src="docs/screenshots/v3-mobile-375.png" width="42%" alt="手机文章列表"> <img src="docs/screenshots/v3-mobile-article.png" width="42%" alt="手机正文阅读">

</details>

## 安装

在发布页选择 `Aurora-*.zip` 安装包。如需试用当前源码版本，在仓库根目录运行 `npm run package:theme`，使用 `dist/` 中生成的压缩包。

1. **普通安装**　解压安装包，将 **Aurora** 文件夹复制到 FreshRSS 安装目录下的 `p/themes/`。无需编译或安装扩展。完成后跳到第 3 步。
2. **使用 Docker 时**，解压安装包，将 `Aurora/` 放在 Compose 文件旁。在 FreshRSS 服务已有的挂载列表中加入下面这一项，沿用原有配置重新部署该服务。

   ```yaml
   volumes:
     - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
   ```

3. 打开 **配置 → 显示 → 主题**，选择 **Aurora**，点击 **提交**。

要使用三栏布局，请在宽度超过 840 像素的窗口中使用普通视图，保持文章默认折叠。如果已安装 **ThreePanesView**，请先停用。默认展开文章或使用从右到左的界面时，正文按单栏排列。复制主题时请保留 `.rtl.css` 文件，以便 FreshRSS 在阿拉伯语等界面中加载主题。

[更新与排障](docs/INSTALL.md#中文) · [自定义样式](docs/CUSTOM_CSS.md) · [更新日志](CHANGELOG.zh-CN.md) · [反馈问题](https://github.com/pine2D/aurora-for-freshrss/issues) · [参与贡献](docs/CONTRIBUTING.md)
