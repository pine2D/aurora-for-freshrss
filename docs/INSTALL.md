# Installing and updating Aurora

[简体中文](#中文)

## English

### Verify the download

Save the release ZIP and its matching `.zip.sha256` file in the same folder. On Linux or WSL, open that folder in a terminal. For [v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2), use this command.

```sh
sha256sum -c Aurora-3.2.2.zip.sha256
```

For other versions, change the version number in the command. If the check fails, download both files again. Once it reports `OK`, follow the [installation steps](../README.md#install).

The Docker example assumes FreshRSS is installed at `/var/www/FreshRSS` in the container. Adjust the mount destination if your image uses a different path.

If you downloaded the source archive, copy only the contents of `theme/` into a folder called `Aurora`. Check that the final path is `p/themes/Aurora/metadata.json`.

### Troubleshooting

- **Aurora is missing from the theme list.** Check the folder name, nesting and web server read permissions. In Docker, check that the container sees the files at the destination.
- **The third pane is missing.** Check the [layout conditions](../README.md#install) and the article expansion preference under **Configuration → Reading**. Right-to-left layouts use a single stream.
- **Styles are missing in Arabic.** Check that all seven `.rtl.css` files are next to the regular stylesheets. If any are missing, copy the complete `Aurora` folder again. The source files import the regular stylesheets. The release ZIP includes the full CSS at both sets of paths.

### Updates and removal

- **Update.** Keep a copy of your installed folder outside the themes directory. Replace it with the verified release. If you replaced a bind-mounted directory, recreate the FreshRSS service with its existing deployment configuration. Reload the page without cache.
- **Roll back.** Restore the saved version using the same procedure. Keep customisations in User CSS so updates leave them intact.
- **Remove.** Switch affected accounts and the default theme to another installed theme first. Remove the mount from your configuration and redeploy, or remove the copied Aurora directory.

Aurora stores your list width in this site’s browser storage. Double-click the divider to reset it. The theme ships its own icons and uses system fonts. Article images may still load from their original sources.

## 中文

### 校验安装包

将 ZIP 安装包和配套的 `.zip.sha256` 校验文件下载到同一文件夹。在 Linux 或 WSL 终端中进入该文件夹。以 [v3.2.2](https://github.com/pine2D/aurora-for-freshrss/releases/tag/v3.2.2) 为例，运行以下命令。

```sh
sha256sum -c Aurora-3.2.2.zip.sha256
```

其他版本请替换命令中的版本号。若校验失败，请重新下载这两个文件。看到 `OK` 后，按[安装步骤](../README.zh-CN.md#安装)操作。

Docker 示例假定容器内 FreshRSS 的安装目录为 `/var/www/FreshRSS`。如果镜像使用其他路径，请相应调整挂载目标。

如果下载的是源码包，只需把 `theme/` 里的文件放进名为 `Aurora` 的文件夹。确认最终路径为 `p/themes/Aurora/metadata.json`。

### 常见问题

- **找不到主题**　检查文件夹大小写、目录层级和读取权限。Docker 用户还应确认容器内能看到挂载的文件。
- **没有三栏**　核对[布局条件](../README.zh-CN.md#安装)，在 **配置 → 阅读** 中检查文章是否默认展开。从右到左的界面使用单栏布局。
- **切换到阿拉伯语后样式缺失**　检查普通样式表旁边是否有完整的 7 个 `.rtl.css` 文件。如果有缺失，请重新复制整个 `Aurora` 文件夹。源码包中的这些文件引用普通样式表，发行包中的文件则包含完整样式。

### 更新与卸载

- **更新**　先将旧版备份到主题目录外，再用校验通过的新版文件夹替换。若替换了 Docker 挂载的整个目录，请沿用原部署配置重建 FreshRSS 服务。最后强制刷新浏览器。
- **回退**　按相同步骤换回备份版本。建议把自定义样式保存在 User CSS 里，方便以后更新。
- **卸载**　将使用 Aurora 的账号及默认主题切换到其他主题，再移除挂载并重新部署，或移除手动复制的主题目录。

列表宽度保存在当前站点的浏览器存储中，双击分隔线即可重置。主题自带图标，使用系统字体。文章图片仍可能从原站加载。
