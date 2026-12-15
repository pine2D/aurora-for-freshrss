# Installing and updating Aurora

Follow the [installation steps](../README.md#install) for the release ZIP. If using the source archive, copy only the contents of `theme/` into a folder called `Aurora`. The final path must be `p/themes/Aurora/metadata.json`. The Docker example assumes the FreshRSS image uses `/var/www/FreshRSS`. Adapt it to your image’s installation path.

- **Missing theme** — Check the folder name, nesting and web server read permissions. In Docker, check that the container sees the files at the destination.
- **No third pane** — Check the [layout conditions](../README.md#install) and article expansion preference under Configuration → Reading.
- **Update** — Keep a copy of your installed folder outside the themes directory. Replace it with the extracted release. If you replaced a bind-mounted directory, recreate the FreshRSS service with its existing deployment configuration. Reload the page without cache.
- **Roll back** — Restore the saved version using the same procedure. Keep customisations in User CSS so updates leave them intact.
- **Remove** — Switch affected accounts and the default theme to another installed theme first. Remove the mount from your configuration and redeploy, or remove the copied Aurora directory.

Aurora stores your list width in this site’s browser storage. Double-click the divider to reset it. The theme ships its own icons and uses system fonts. Article images may still load from their original sources.

## 中文

发行版请按[安装步骤](../README.zh-CN.md#安装)操作。使用源码包时，只需把 `theme/` 里的文件放进名为 `Aurora` 的文件夹。确认最终路径为 `p/themes/Aurora/metadata.json`。Docker 示例使用的安装目录是 `/var/www/FreshRSS`，请以实际镜像为准。

- **找不到主题**　检查文件夹大小写、目录层级和读取权限。Docker 用户还应确认容器内能看到挂载的文件。
- **没有三栏**　核对[布局条件](../README.zh-CN.md#安装)，在“配置 → 阅读”中检查文章是否默认展开。
- **更新**　先将旧版备份到主题目录外，再用新版文件夹替换。若替换了 Docker 挂载的整个目录，请沿用原部署配置重建 FreshRSS 服务。最后强制刷新浏览器。
- **回退**　按相同步骤换回备份版本。建议把自定义样式保存在 User CSS 里，方便以后更新。
- **卸载**　将使用 Aurora 的账号及默认主题切换到其他主题，再移除挂载并重新部署，或移除手动复制的主题目录。

列表宽度保存在当前站点的浏览器存储中，双击分隔线即可重置。主题自带图标，使用系统字体。文章图片仍可能从原站加载。
