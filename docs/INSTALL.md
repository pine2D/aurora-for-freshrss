# Installing and updating Aurora

[简体中文](#中文)

## English

### Verify the download

Download `Aurora-*.zip` and the matching `.zip.sha256` file from [Releases](https://github.com/pine2D/aurora-for-freshrss/releases/latest). Save both in the same folder. On Linux or WSL, open that folder in a terminal. For [v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2), use this command.

```sh
sha256sum -c Aurora-3.2.2.zip.sha256
```

For other versions, change the version number in the command. If the check fails, download both files again. Once it reports `OK`, unzip the archive and keep the entire `Aurora` folder, including its `.rtl.css` files.

### Install Aurora

**Standard installation.** Copy `Aurora` into your FreshRSS installation’s `p/themes/` directory. Check that `p/themes/Aurora/metadata.json` exists.

**Docker Compose.** Place `Aurora/` next to your Compose file. Add the mount below to the FreshRSS service’s existing volumes. Adjust `/var/www/FreshRSS` if your image uses a different path, then redeploy the service.

```yaml
volumes:
  - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
```

In **Configuration → Display → Theme**, select **Aurora** and click **Submit**. No build tools or extensions are required.

**From source.** Copy the contents of `theme/` into a folder called `Aurora`, or run `npm run package:theme` in the repository root and install the ZIP from `dist/`.

### Troubleshooting

- **Aurora is missing from the theme list.** Check the folder name, nesting and web server read permissions. In Docker, check that the container sees the files at the destination.
- **The third pane is missing.** Use normal view in a window wider than 840 px. Under **Configuration → Reading**, make sure articles are collapsed by default. Disable **ThreePanesView** if installed. Right-to-left layouts use a single stream.
- **Styles are missing in Arabic.** Check that all seven `.rtl.css` files are next to the regular stylesheets. If any are missing, copy the complete `Aurora` folder again. The source files import the regular stylesheets. The release ZIP includes the full CSS at both sets of paths.

### Updates and removal

- **Update.** Keep a copy of your installed folder outside the themes directory. Replace it with the verified release. If you replaced a bind-mounted directory, recreate the FreshRSS service with its existing deployment configuration. Reload the page without cache.
- **Roll back.** Restore the saved version using the same procedure. Keep customisations in User CSS so updates leave them intact.
- **Remove.** Switch affected accounts and the default theme to another installed theme first. Remove the mount from your configuration and redeploy, or remove the copied Aurora directory.

Aurora stores your list width in this site’s browser storage. Double-click the divider to reset it. The theme ships its own icons and uses system fonts. Article images may still load from their original sources.

## 中文

### 校验安装包

从 [GitHub 发布页](https://github.com/pine2D/aurora-for-freshrss/releases/latest) 下载 `Aurora-*.zip` 和配套的 `.zip.sha256` 校验文件，放进同一文件夹。在 Linux 或 WSL 终端中进入该文件夹。以 [v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2) 为例，运行以下命令。

```sh
sha256sum -c Aurora-3.2.2.zip.sha256
```

其他版本请替换命令中的版本号。若校验失败，请重新下载这两个文件。看到 `OK` 后解压，保留完整的 `Aurora` 文件夹，包括其中的 `.rtl.css` 文件。

### 安装 Aurora

**普通安装**　将 `Aurora` 文件夹复制到 FreshRSS 安装目录下的 `p/themes/` 中。确认文件路径为 `p/themes/Aurora/metadata.json`。

**Docker Compose**　将 `Aurora/` 放在 Compose 文件旁，在 FreshRSS 服务已有的挂载列表中加入下面这一项。如果镜像中的安装目录与 `/var/www/FreshRSS` 不同，请相应调整挂载目标，然后重新部署该服务。

```yaml
volumes:
  - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
```

打开 **配置 → 显示 → 主题**，选择 **Aurora**，点击 **提交**。无需编译或安装扩展。

**从源码安装**　将 `theme/` 里的文件复制到名为 `Aurora` 的文件夹，或在仓库根目录运行 `npm run package:theme`，安装 `dist/` 中生成的压缩包。

### 常见问题

- **找不到主题**　检查文件夹大小写、目录层级和读取权限。Docker 用户还应确认容器内能看到挂载的文件。
- **没有三栏**　在宽度超过 840 像素的窗口中使用普通视图，在 **配置 → 阅读** 中将文章设为默认折叠。如果已安装 **ThreePanesView**，请先停用。从右到左的界面使用单栏布局。
- **切换到阿拉伯语后样式缺失**　检查普通样式表旁边是否有完整的 7 个 `.rtl.css` 文件。如果有缺失，请重新复制整个 `Aurora` 文件夹。源码包中的这些文件引用普通样式表，发行包中的文件则包含完整样式。

### 更新与卸载

- **更新**　先将旧版备份到主题目录外，再用校验通过的新版文件夹替换。若替换了 Docker 挂载的整个目录，请沿用原部署配置重建 FreshRSS 服务。最后强制刷新浏览器。
- **回退**　按相同步骤换回备份版本。建议把自定义样式保存在 User CSS 里，方便以后更新。
- **卸载**　将使用 Aurora 的账号及默认主题切换到其他主题，再移除挂载并重新部署，或移除手动复制的主题目录。

列表宽度保存在当前站点的浏览器存储中，双击分隔线即可重置。主题自带图标，使用系统字体。文章图片仍可能从原站加载。
