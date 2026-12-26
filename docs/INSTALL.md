# Install Aurora

[简体中文](#中文) · [Docker](#docker-compose) · [Help](#troubleshooting) · [Updates](#updates-and-removal)

[**Download `Aurora-*.zip`**](https://github.com/pine2D/aurora-for-freshrss/releases/latest) from the latest release. No build tools or extensions are required.

<details>
<summary>Verify the download on Linux or WSL</summary>

Save the matching `.zip.sha256` file next to the ZIP. In that folder, run the command for your version. This example uses [v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2).

```sh
sha256sum -c Aurora-3.2.2.zip.sha256
```

Check for `OK` before extracting the archive. If the check fails, download both files again.

</details>

<details>
<summary>Installing from source</summary>

Copy the contents of `theme/` into a folder called `Aurora`, or run `npm run package:theme` in the repository root and extract the ZIP from `dist/`. Install that folder using either method below.

</details>

When extracting the ZIP, keep the entire `Aurora` folder, including the `.rtl.css` files. Choose one installation method.

## Standard installation

Copy `Aurora` into the FreshRSS `p/themes/` directory. Check that `p/themes/Aurora/metadata.json` exists.

## Docker Compose

Place `Aurora/` next to your Compose file. Add the mount to the FreshRSS service’s existing volumes.

```yaml
volumes:
  - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
```

Adjust `/var/www/FreshRSS` if your image uses a different path, then redeploy the service.

## Enable Aurora

In **Configuration → Display → Theme**, select **Aurora** and click **Submit**.

## Troubleshooting

- **Aurora is missing from the theme list**<br>
  Check the folder name, nesting and web server read permissions. In Docker, check that the container sees the files at the destination.

- **The third pane is missing**<br>
  Use normal view in a window wider than 840 px. Under **Configuration → Reading**, make sure articles are collapsed by default. Disable **ThreePanesView** if installed. Right-to-left layouts use a single stream.

- **Styles are missing in Arabic**<br>
  Check that all seven `.rtl.css` files are next to the regular stylesheets. If any are missing, copy the complete `Aurora` folder again. The source files import the regular stylesheets. The release ZIP includes the full CSS at both sets of paths.

## Updates and removal

- **Update**<br>
  Keep a copy of your installed folder outside the themes directory. Replace it with the verified release. If you replaced a bind-mounted directory, recreate the FreshRSS service with its existing deployment configuration. Reload the page without cache.

- **Roll back**<br>
  Restore the saved version using the same procedure. Keep customisations in User CSS so updates leave them intact.

- **Remove**<br>
  Switch affected accounts and the default theme to another installed theme first. Remove the mount from your configuration and redeploy, or remove the copied Aurora directory.

## Storage and privacy

Aurora stores your list width in this site’s browser storage. Double-click the divider to reset it. The theme ships its own icons and uses system fonts. Article images may still load from their original sources.

[Back to Aurora](../README.md) · [User CSS](CUSTOM_CSS.md)

---

## 中文

[English](#install-aurora) · [Docker](#docker-安装) · [排障](#常见问题) · [更新](#更新与卸载)

从 [**发布页下载 `Aurora-*.zip`**](https://github.com/pine2D/aurora-for-freshrss/releases/latest)。无需编译或安装扩展。

<details>
<summary>在 Linux 或 WSL 上校验安装包</summary>

将配套的 `.zip.sha256` 文件和安装包放在同一文件夹，在终端中进入该文件夹。以 [v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2) 为例，其他版本请替换命令中的版本号。

```sh
sha256sum -c Aurora-3.2.2.zip.sha256
```

看到 `OK` 后再解压。若校验失败，请重新下载这两个文件。

</details>

<details>
<summary>从源码安装</summary>

将 `theme/` 里的文件复制到名为 `Aurora` 的文件夹，或在仓库根目录运行 `npm run package:theme`，解压 `dist/` 中生成的安装包。然后任选下面一种方式安装。

</details>

解压后保留完整的 `Aurora` 文件夹，包括其中的 `.rtl.css` 文件。以下两种安装方式任选其一。

### 普通安装

将 `Aurora` 文件夹复制到 FreshRSS 安装目录下的 `p/themes/` 中。确认文件路径为 `p/themes/Aurora/metadata.json`。

### Docker 安装

将 `Aurora/` 放在 Compose 文件旁，在 FreshRSS 服务已有的挂载列表中加入下面这一项。

```yaml
volumes:
  - ./Aurora:/var/www/FreshRSS/p/themes/Aurora:ro
```

如果镜像中的安装目录与 `/var/www/FreshRSS` 不同，请相应调整挂载目标，然后重新部署该服务。

### 启用 Aurora

安装后打开 **配置 → 显示 → 主题**，选择 **Aurora**，点击 **提交**。

### 常见问题

- **找不到主题**<br>
  检查文件夹大小写、目录层级和读取权限。Docker 用户还应确认容器内能看到挂载的文件。

- **没有三栏**<br>
  在宽度超过 840 像素的窗口中使用普通视图，在 **配置 → 阅读** 中将文章设为默认折叠。如果已安装 **ThreePanesView**，请先停用。从右到左的界面使用单栏布局。

- **切换到阿拉伯语后样式缺失**<br>
  检查普通样式表旁边是否有完整的 7 个 `.rtl.css` 文件。如果有缺失，请重新复制整个 `Aurora` 文件夹。源码包中的这些文件引用普通样式表，发行包中的文件则包含完整样式。

### 更新与卸载

- **更新**<br>
  先将旧版备份到主题目录外，再用校验通过的新版文件夹替换。若替换了 Docker 挂载的整个目录，请沿用原部署配置重建 FreshRSS 服务。最后强制刷新浏览器。

- **回退**<br>
  按相同步骤换回备份版本。建议把自定义样式保存在 User CSS 里，方便以后更新。

- **卸载**<br>
  将使用 Aurora 的账号及默认主题切换到其他主题，再移除挂载并重新部署，或移除手动复制的主题目录。

### 本地存储与隐私

列表宽度保存在当前站点的浏览器存储中，双击分隔线即可重置。主题自带图标，使用系统字体。文章图片仍可能从原站加载。

[返回首页](../README.zh-CN.md) · [自定义样式](CUSTOM_CSS.md)
