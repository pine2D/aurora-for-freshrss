# FreshRSS 1.31.0 原生主题 DOM 与宿主隐式契约参考（Aurora v3）

> 核实基线：FreshRSS `1.31.0` 官方源码（`app/layout/layout.phtml`、`app/layout/aside_feed.phtml`、`app/views/index/normal.phtml`、`app/views/index/reader.phtml`、`app/views/helpers/index/normal/entry_header.phtml`、`app/views/helpers/index/tags.phtml`、`app/views/helpers/stream-footer.phtml`、`app/Controllers/authController.php`、`app/FreshRSS.php`、`p/themes/base-theme/frss.css`、`p/scripts/main.js`、`p/scripts/global_view.js`、`p/scripts/extra.js`、`lib/core-extensions/UserCSS/`）。<br>
> Aurora v3 是**纯原生单引擎主题**（`theme/metadata.json` 不加载 `_frss.css`，不依赖 Origine 变量，不使用第三方 `ThreePanesView` 扩展）。凡修改全局或宿主耦合选择器前，必先核对本文档第 3、4 节。

---

## 1. 根元素 `<html>` 与 `<body>` 信号

### 1.1 `<html>` 属性与类名（`app/layout/layout.phtml:11-26`）

```html
<!-- LTR 默认（宿主不输出 dir="ltr"）： -->
<html lang="zh-CN" class="theme_Aurora darkMode_auto">

<!-- RTL 语言（_t('gen.dir') === 'rtl' 时同时输出 dir="rtl" 与 .rtl 类）： -->
<html lang="ar" dir="rtl" class="rtl theme_Aurora darkMode_auto">
```

| 信号 | FreshRSS 1.31.0 实际输出 | Aurora v3 处理契约 |
|---|---|---|
| `html.darkMode_auto` | `darkMode !== 'no'`（1.31.0 取值仅 `'auto'` 或 `'no'`）时唯一输出的暗色类 | 暗色 Token 必须限定 `@media screen and (prefers-color-scheme: dark) { html.darkMode_auto { ... } }` |
| 无 `darkMode_*` 类 | 用户关闭暗色（`darkMode === 'no'`） | 保持亮色；宿主不输出任何其他 `darkMode_*` 类（Rule 3 静态拦截） |
| `html[dir="rtl"]`（及 `html.rtl`） | 仅在 RTL 语言输出；LTR 语言**不输出** `dir` 属性 | `> 840px` 回退宿主折叠单栏流并使用逻辑属性 `inset-inline-*`；文章链接/正文自身带 `dir="auto"` |
| `html.slider-active` | `#slider` 或 Global `#overlay/#panel` 打开时切换 | 移动端锁定背景滚动；Global `#panel` 打印时据此隐藏背景分类流并展开分页 |

### 1.2 `<body>` 视图与路由信号

- 阅读流三视图：`body.normal`、`body.global`、`body.reader`（`layout.phtml:84` 输出 `<body class="<?= Minz_Request::actionName() ?>">`；`main#stream` 亦带 `.normal` / `.global` / `.reader`，默认折叠模式带 `main#stream.hide_posts`）。
- 表单与管理页：`main.post` 或 `#slider-content > div.post`；敏感操作重认证页 `auth/reauth` 渲染 `main.prompt`。
- 匿名登录页 `auth/login`：`authController.php:79` 初始化内部匿名用户 `_`，从 `data/users/_/config.php` 的 `theme` 键（`FreshRSS.php:107`）加载主题，不读个人账号覆盖。
- 顶层提示条：宿主可在 `body` 或 `#global` 下渲染任意数量的顶层 `div.alert`（`alert-warn` / `alert-success` / `alert-error`），布局须通过直接子选择器 `> :is(...)` 置于首屏流内，严禁污染 `#aside_feed` 或 `#slider` 内部局部提示。

---

## 2. 核心 DOM 骨架（FreshRSS 1.31.0 原生无扩展结构）

> 注意：`layout.phtml:91-99` 在 `<div id="global">` 内部调用 `$this->render()`，因此 `aside#slider`、`a#close-slider` 与 `nav#nav_entries` 均位于 `div#global` **内部**；`<body>` 直接子元素仅为 `header.header`、`div#global` 与末尾 `div#notification`。

```text
body.{normal|global|reader}
├── header.header                                 # 顶栏（桌面 46px）
│   ├── div.item.title                            # Logo / 站点标题
│   ├── div.item.search > form > div.stick        # 顶栏复合搜索框（input#search + button.btn）
│   └── nav.item.configure > div.dropdown         # 右上角设置 :target 下拉菜单
│       ├── div#dropdown-configure.dropdown-target
│       ├── a.btn.dropdown-toggle
│       ├── ul.dropdown-menu.scrollbar-thin
│       └── a.dropdown-close                      # 铺满视口的 :target 关闭遮罩（position: fixed）
│
├── div#global                                    # 主工作区外壳（包裹全部视图 render 输出）
│   ├── div.alert.*                               # （可选，0..N 条）顶层系统告警
│   ├── nav#aside_feed.nav.aside.aside_feed       # 左侧订阅树（桌面 240px，移动端抽屉）
│   │   ├── a.toggle_aside                        # 移动端关闭侧栏按钮
│   │   ├── div.stick.configure-feeds             # 订阅管理（a#btn-subscription）+ 添加订阅（a#btn-add）
│   │   └── form.mark-read-aside[name="mark_read_aside"]
│   │       └── ul#sidebar.tree.scrollbar-thin
│   │           └── li.tree-folder.category
│   │               ├── a.tree-folder-title > button.dropdown-toggle + span.title
│   │               └── ul.tree-folder-items(.active) > li.item.feed
│   ├── a.close-aside                             # 移动端侧栏抽屉遮罩
│   ├── nav.nav_menu                              # 次级工具栏（筛选、标记已读、视图切换、排序、刷新）
│   ├── main#stream.{normal|global|reader}(.hide_posts)
│   │   ├── div.transition                        # 日期分组横条（今日接收 / 昨日接收…）
│   │   ├── div#flux_<id>.flux(.not_read|.favorite|.current|.active)
│   │   │   ├── ul.flux_header                    # 列表行头部（entry_header.phtml）
│   │   │   │   ├── li.item.manage                # 星标 a.bookmark；开启 topline_read 时另含独立 li.item.manage > a.read
│   │   │   │   ├── li.item.thumbnail.{portrait|square|landscape}(.small) # topline_thumbnail !== 'none' 时输出（无图为空 <li>）
│   │   │   │   ├── li.item.website               # 来源图标 img.favicon + span.websiteName
│   │   │   │   ├── li.item.titleAuthorSummaryDate# 叶子容器查询节点（a.item-element.title[dir="auto"] + .summary + span.date > time[datetime]）
│   │   │   │   ├── li.item.labels                # 开启 topline_myLabels 时输出的标签下拉
│   │   │   │   └── li.item.link                  # 默认为外链 <a href>；开启 title_opens_website 时变为 <button>（在 FreshRSS 中阅读）
│   │   │   └── article.flux_content              # 原位正文（桌面 >840px LTR 折叠模式下 fixed 停靠右侧阅读栏）
│   │   │       ├── div.content                   # header（标题/.subtitle）+ div.text（RSS 正文 HTML）
│   │   │       └── footer > ul.horizontal-list.bottom # 文末操作栏（已读、收藏、我的标签、文章标签、分享、扩展按钮）
│   │   └── form.stream-footer[name="stream_footer"] > div.stream-footer-inner
│   │       └── button#load_more | button#bigMarkAsRead
│   │
│   ├── div#overlay                               # Global 视图专属模态层（global.phtml）
│   │   ├── a.close                               # 全屏固定关闭遮罩（可见 30×30 关闭钮位于 a.close::before）
│   │   └── div#panel                             # Global 分类文章流浮层容器
│   │
│   ├── aside#slider > a.toggle_aside + div#slider-content # 设置/订阅/标签抽屉面板
│   ├── a#close-slider                            # 抽屉关闭遮罩
│   └── nav#nav_entries                           # 移动端底部上一篇 / 顶部 / 下一篇导航
│
└── div#notification.notification[role="dialog"]  # 右上角操作反馈通知条（body 直接子元素）
```

---

## 3. `_frss.css` ↔ 宿主 JS/PHP 隐式承重契约矩阵

> Aurora v3 放弃加载 `base-theme/frss.css` 后，以下**非直观耦合**曾直接引发严重性能退化或交互故障，现统一建档并与静态/动态门禁绑定：

| 宿主真源 | 隐式行为 / 前置假设 | 违背后的故障现象 | Aurora 承接与机器门禁 |
|---|---|---|---|
| `base-theme/frss.css:62` + `p/scripts/main.js:963` | `main.js` 以 `box_to_follow.scrollTop + box_to_follow.offsetHeight + innerHeight / 2 >= streamFooter.offsetTop` 判定 `auto_load_more`，依赖 `html, body { height: 100%; }` 让 `scrollingElement.offsetHeight` 等于视口高度 | `html { height: auto }` 使 `offsetHeight` 变成整页文档高度（11,800px+），`scrollY = 0` 即连发 4 次续页 XHR，静默堆出数百条 DOM 并拖垮性能 | `03-base-layout.css` 设 `@media screen { html { height: 100%; } }`；**Rule 16 静态强校验** + 三引擎 `1440×430` `auto_load_more` 实机断言 |
| HTML `[hidden]` + `@layer` 层叠 | 浏览器 UA 样式表中的 `[hidden]` 优先级低于任意 Author `@layer` 规则（如 `.form-group { display: grid }`） | 宿主通过 `el.hidden = true` 隐藏的表单项/提示栏仍被显示 | `01-mechanics.css` 末尾保留**无 `@layer`** 的 `[hidden] { display: none; }`；**Rule 16 静态强校验** |
| `p/scripts/extra.js:82` (`#slider`) | 放弃脏表单关闭 `#slider` 后，宿主脚本在归档子行上遗留内联 `style="visibility: visible"` | 若关闭态 `#slider` 只用 `visibility: hidden`，键盘 Tab 仍会落入不可见表单控件 | 关闭态 `#slider` 必须使用 `display: none`；Batch 3 实机断言 |
| `p/scripts/main.js` (`tree-folder-items`) | 折叠/展开分类树时读取 `ul.tree-folder-items.offsetHeight` | 若对 `.tree-folder-items:not(.active)` 设 `display: none`，展开动画与高度计算失效 | 用 `visibility: hidden` + 折叠高度，保留 `offsetHeight` 同时移出 Tab 序；**Rule 3/树规则静态拦截** |
| `p/scripts/main.js:1243, 1363-1372` | 冒泡期在 `document` 抢占 `context.shortcuts.*`（默认 `Space` → `go_website`），仅跳过 `INPUT`/`TEXTAREA`/`SELECT`，**不跳过 `<button>` / `[role="button"]`，且无视 `ev.defaultPrevented`** | 在自定义图片灯箱或代码复制按钮上按 `Space` 会穿透触发跳转原网页，长按自动重复帧反复开关灯箱 | `[role="button"]` 在 `document` **捕获期** `stopImmediatePropagation()` 且仅在 `!ev.repeat` 首帧触发；流内 `<button>` 在目标期对无修饰 `Space`/`Enter` 调 `stopPropagation()`（不调 `preventDefault()`） |
| `p/scripts/main.js:1432, 1616` | `!context.title_opens_website` 时取消 `.item a.title` 的 `click`，改由 `mouseup` 调 `el.parentElement.click()` | 纯键盘聚焦标题按 `Enter` 无法展开文章 | `aurora.js` 捕获期转发 `titleEl.parentElement.click()` |
| `app/views/index/normal.phtml:87`、`app/views/index/reader.phtml:45`、`app/Models/SimplePieCustom.php:64,244`、`app/Models/Feed.php:882`、`p/scripts/main.js:1437–1443` | 订阅解析时将 `id`、`class` 改名为 `data-sanitized-id`、`data-sanitized-class`，并可能将片段补全为原文网址。点击正文链接时设置 `target="_blank"` | 仅查 `href^="#"` 会漏掉订阅脚注。只比较片段则可能误拦其他文章的链接 | 仅接管普通点击的脚注。接受纯片段，或去掉片段后与本篇 `.flux[data-link]` 完全一致的 HTTP(S) 地址，保留查询参数。多参数地址补全后可能出现字面量 `&amp;`，与实际带有 `amp;` 前缀的参数名无法区分，此时沿用原生跳转。往返都只在本篇 `.text` 内先查原值，再查解码值。展开目标及祖先中的 `details`，来源和目标共用同一锚点时只滚动，保留原焦点。多条链接指向同一注释时，两端锚点都匹配的链接优先。若返回链接本身带有标识，多个引用同时指向它的同一上级注释，则优先选择直接归属返回目标的引用。若多个引用仍无法区分，保留当前焦点。仅一端精确匹配时仍允许引用容器包住注释。只有向外查找最近匹配祖先时，才排除同时包住引用和注释的容器。保留原文属性，无效编码、下载、带修饰键的点击和带链接图片沿用原行为 |
| `p/scripts/global_view.js:23-37` | ① 关闭 `#panel` 时**先执行 `panel.innerHTML = ''` 再移除 `.visible`**；② 打开 `#panel` 时**先派发 `freshrss:load-more` 再添加 `.visible`** | ① 退出过渡会留下拦点击的空白纸壳；② 以 `#panel.visible` 过滤 `load-more` 会漏掉表格/复制/灯箱初始化 | ① 单向进入过渡 + 瞬间退出；② `load-more` 处理函数无条件扫描 `#panel` 节点 |
| `app/views/helpers/index/normal/entry_header.phtml` | ① `a.read` 与 `a.bookmark` 分属两个 `<li class="item manage">`；② `topline_thumbnail !== 'none'` 时无图条目仍输出空 `<li class="item thumbnail">`；③ 开启 `title_opens_website` 时 `li.item.link` 从 `<a href>` 变为 `<button>` | 列表行末无条件覆盖悬浮操作条会挡住 `li.item.link > button`，误发 `POST bookmark`；隐藏外链误用 `li.item.link` 会杀掉阅读器按钮 | 隐藏外链严格写 `li.item.link:has(> a)`；行末悬浮覆盖门控为 `:has(> li.item.titleAuthorSummaryDate > span.item-element.date):not(:has(> li.item.link > button))` |
| `app/views/helpers/index/tags.phtml` | 溢出标签下拉 `.dropdown` 与 `.dropdown-close` 嵌套在 `<li class="item tag">` 内部 | 后代选择器把下拉菜单项和遮罩染成标签胶囊并截断 | 胶囊样式严格使用直接子选择器 `> a.link-tag` / `> .dropdown > a.dropdown-toggle`，配 `syncOpenDropdownPosition` 边界夹紧 |
| 第三方 RSS / 扩展（V2EX 布局表与正文更新） | ① V2EX 帖文含单贴多达 180 个 `<div data-reply-id><table border="0">` 回复布局表；② 扩展可在阅读区 `article.flux_content` 内连续写入 DOM。性能门禁模拟分批写入 | ① 全量包裹布局表导致点开文章同步卡顿 50ms+，未豁免的裸表落入 `fit-content` 窄塌到 108px；② `#stream` 上开 `subtree: true` 的 `MutationObserver` 会被流式写入高频唤醒 | ① `isLayoutTable` + CSS 豁免 `[role="presentation"|"none"]` 与 `[data-reply-id] > table[border="0"]`（保留单行多列数据表包裹）；② `#stream` 观察器强制 `subtree: false`（**Rule 17 + `verify:perf`**） |
| `p/scripts/main.js:2292–2336` 续页 | 插入文章后同步派发 `freshrss:load-more`，此时浅层观察器可能还没收到记录 | 同一批时间戳被扫描两次。按整篇标为已处理又会漏掉旧文章中新插入的表格、代码和替换的图片 | 日期全页补扫前清掉已覆盖的待交付记录，保留后续观察。Reader 只包裹尚未处理的元素，重新判断图片，属性值有变化才写入。见 `verify:perf` 第 4、5 项 |
| `app/FreshRSS.php` / `Minz_Log` | ① `auth/login` 读内部匿名用户 `_` 的 `config.php`；② CLI 模式 `Minz_Log` 只写 stderr 不写 `log.txt` | 沙箱未配置 `_` 用户时登录页退回默认主题；CI 干净环境日志页无 `#loglist` | `tests/sandbox/seed.php` 显式配置 `_` 主题并直接写入 RFC-2822 日志行到 `FreshRSS_LogDAO::logPath()` |

---

## 4. 零克隆三栏、包含块与渲染热点约束

1. **包含块铁律（Rule 15）**：`article.flux_content`（桌面三栏右侧 `position: fixed` 阅读面）与 `a.dropdown-close`（`:target` 下拉全屏关闭遮罩）位于 `.flux` 子树内；侧栏齿轮下拉的 `.dropdown-close` 位于 `.dropdown.no-mobile` 内。任何祖先（`.flux`、`ul.flux_header`、`.dropdown.no-mobile`、以及稳态的 `#panel`/`#slider`/`.aside`）一旦带有非 `none` 的 `transform`、`filter`、`contain`、`content-visibility: auto`、`will-change` 或 `container-type`，就会建立包含块困死 `position: fixed` 或在长列表上制造数百个 `PaintLayer`/`IntersectionObserver`。`container-type: inline-size` 只允许挂在不含 fixed 后代的叶子 `li.item.titleAuthorSummaryDate` 上。
2. **暗色正文图片光栅约束（Rule 16）**：滚动阅读容器内的正文图片禁止使用 `filter`（如 `brightness()` / `contrast()`，会触发整帧 GPU RasterTask 飙升），统一使用纯合成 `opacity: 0.9` + `#D8D1C5` 背景底衬。
3. **异步“我的标签”下拉菜单**：文末“我的标签”首次点击才经 AJAX 填充菜单项，`aurora.js` 对空菜单按 `360px` 预留高度判定向上/向下翻转方向，避免首次打开在视口底部裁切。
4. **宿主内置 `User CSS` 扩展**：位于 `/var/www/FreshRSS/lib/core-extensions/UserCSS/metadata.json`，精确名称为 **`User CSS`**（路由 `?c=extension&a=configure&e=User%2BCSS`），默认停用；其输出无 `@layer` 包裹，可直接覆盖 Aurora `@layer tokens` 中的公开变量而无需 `!important`。
5. **列表键盘与悬停**。WebKit 长列表切文时，后代规则中单独的 `:is(…, :focus-within, …)` 分支会放大聚焦开销。菜单、日期、动作链接、图标的各分支带上 `.flux_header`，保留选择器权重及键盘入口。`verify:engines` 检查聚焦、失焦和正文交接。`verify:perf` 直接观察 `ul.flux_header` 上的 `.aurora-row-actions`，用停留和滚轮换行验证探针能测到激活。
6. **Global 焦点环**。Tab 时从两端查找当前可见且可用的控件，中间顺序由浏览器处理。避免缓存会随文章、菜单改变的节点列表。Batch 3 检查隐藏、禁用、`inert`、焦点回绕及滚动。
7. **分割条**。先量尺寸，拖动时仅预览，松开才提交宽度。正常捕获指针时在分割条上限制选择，拖动期间阻止 `selectstart` 并隔离 iframe。捕获失败才使用文档级指针监听和根级光标、选择保护。失焦、捕获丢失、回到视口时已松键或 Escape 均取消，见 Batch 1。
8. **动态正文图片**。先包好表格和代码块，再批量读取图片实际显示尺寸，判断能否放大。Global 面板显示前也要给已加载的大图准备键盘入口，图集只纳入可见图片。正文 `details` 展开时单独检查其中的图片。加载或出错时同时移除两种监听。独立图片共用一个 `ResizeObserver`，只复查尺寸变化的图片，切文收起时停止观察。图片被链接包裹或变成缩略图时撤销灯箱语义，保留原有属性。若缩小前图片已有焦点，临时保留焦点环，拦住 Enter 和空格，按 Tab 离开后清理。补入真实 `alt` 后移除主题生成的读屏标签。见 `tests/v3-lightbox.mjs` 和 `verify:perf` 第 5 项。
9. **同篇图片预览**。打开、翻图、本篇图片加载或显示尺寸变化时核对当前 `article.flux_content .text` 内可见的独立图片。尺寸更新沿用独立图片的观察器，同一帧只更新一次图集，不重置长图滚动位置。沿用 `currentSrc`，跳过链接、图标、小装饰图及损坏图片，不主动加载整篇图片。优先使用 `figcaption`，缺失时用 `alt`。长图在预览内纵向滚动，左右键和单指横滑按界面方向翻图，首尾停住。保留原生双指缩放。Tab 在可用按钮和可滚动图注间循环，Escape 先关预览，再处理菜单和 Global 面板。关闭后焦点回到最初打开的图片，保持正文滚动位置。见 `tests/v3-lightbox.mjs`、`verify:b3` 和 `verify:engines`。
10. **桌面吸底操作栏**。仅增强普通折叠三栏的当前文章。保留 `footer > ul.horizontal-list.bottom` 中的原生链接、扩展和菜单。用 `ResizeObserver` 比较实际栏宽与操作所需宽度，先省去重复时间，再依次收起标签和分享、标记此前文章已读、专注和原文的文字。纯文字扩展保留并可换行。仅浅层观察当前行的类名、`.content` 和底栏的直接子项，以及 MarkPreviousAsRead 的链接内容。向上展开的菜单以阅读区顶部和按钮间可用高度为限，内部可滚动。离开桌面时先清除菜单定位，再撤销底栏增强。仅还原主题仍持有的标题和无障碍名称。见 `tests/v3-reading-actions.mjs` 和 `verify:b2`。
11. **临时专注阅读**。用 `body.aurora-focus` 隐藏两栏，保留列表行占位供 FreshRSS 使用原有偏移量切文。当前文章原位展开，沿用四档行宽，切换时按可见段落或图片中的位置校正滚动。落在段间空隙时保留到附近内容块的像素距离。若切换后全文恰好放得下一屏，在本篇临时保留先前的偏移或文末状态。切文和离页仍按离开时是否读完处理。退出时以恢复后的侧栏宽度更新分割条的可访问范围。Escape 依次关闭图片预览、菜单、专注。关闭文章、离开三栏或刷新时清除专注状态。原生 Reader、Global、RTL 和手机布局保持原样。见 `verify:b2`、`verify:b3` 和 `verify:engines`。
12. **目录与阅读进度**。仅在当前桌面三栏或专注文章中，按 DOM 顺序收集 `.text` 内可见且非空的 h1 至 h6。至少三个标题才显示目录，跳转使用原节点的几何位置，保留现有 ID、URL 和历史。滚动面达到三屏时在底栏上沿显示 2px 细线。目录与宿主下拉菜单互斥。目录打开时若标题增删并触发尺寸更新，焦点从目录项回到目录按钮，按钮消失则回到正文。只观察当前文章、正文、底栏的尺寸，扩展替换 `.text` 后跟随新节点，不给文章流添加深层观察器。键盘可用方向键、Home、End、Enter 和 Escape。
13. **同标签页续读**。按安装路径和 FreshRSS 的 `data-entry` 区分文章。切文、收起或离页时将未读完的位置写入 `sessionStorage`，至多保留 40 条。记录块元素路径、块内相对位置、空隙距离和像素回退值，不保存标题、正文、链接或进度百分比。扩展整体替换 `.text` 后重新取点。正文首次需要滚动时，按宿主的元素子节点顺序，记录各可定位块及祖先的父节点和序号。只显示一屏的加载占位不建立记录。切文重开时再次核对路径，防止正文收起期间扩展插入内容。替换整块正文后重新记录。离开文章时，若用户已经滚动，逐层核对当前块的原始路径。未滚动时直接核对恢复路径。若原块被移除、移位或无法确认位置，未读完时仅保留条目标识与像素位置。追加段落未移动当前块时仍保留相对定位。滚动时不遍历块列表，不写存储。切换文章时可能保留拆分后的结构，刷新或搜索时会重新加载原文。此时沿用旧路径或保存临时新路径都有可能命中另一段。恢复时直接到达文末或折叠内容后恰好触底，即使没有滚动事件，也按离开前最后一次可见的滚动范围判断是否读完。期间若图片加载或内容展开，仍可恢复未读完的位置。刷新后沿用宿主列表，用户重开文章时再恢复。存储不可用时仍可从头阅读。见 `tests/v3-reading-navigation.mjs`。
14. **手机文末操作**。手机底栏随正文滚动，与固定的翻篇导航分开。对普通折叠流、展开流、Reader 和 Global 的可见文章，按底栏本身的可用宽度和原生文案占宽调整密度。只在可见文首时间与底栏一致时收起后者。MarkPreviousAsRead 仅在明确开启确认且仍显示原操作时可缩为图标，结果、纯文字扩展、关闭确认或状态不明的操作保留文字。只观察行状态、底栏直接子项、日期和操作文字，尺寸变化合并到下一帧，跨到桌面撤销手机增强。原生菜单保持视口定位。见 `tests/v3-phone.mjs`。
15. **手机菜单**。固定面板打开时，用宿主的 `.dropdown-close` 遮住背景。工具栏自身有层叠上下文，仅当其中的 `.dropdown-target` 匹配 `:target` 时才移到顶栏和翻篇栏上方。排序、批量标记已读和查询的外层容器使用绝对定位，避免固定定位让「更多」按钮盖住菜单首行。横屏时，标签列表和新建输入框同属一个滚动区域。文内标签弹窗仍锚定在标签旁，关闭区域保持透明。Global 面板在底部安全区上方保留 10px 间距。见 `tests/v3-phone.mjs` 和 `tests/v3-batch2-verify.mjs`。
16. **手机列表返回**。只在普通折叠流的当前文章展开时显示。宿主在标题的 `mouseup` 中触发父元素点击，主题在捕获阶段记录原行的相对高度。返回时点击原生行头，交由 FreshRSS 收起正文，再还原行位置并聚焦标题。翻篇时若文章原位置未知，则放到顶部两栏下方。文章开头若被挡住，对齐正文并重置滚动方向。沿用原生翻篇、回顶和展开模式。见 `tests/v3-phone.mjs`。
