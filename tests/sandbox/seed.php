<?php
declare(strict_types=1);
/**
 * Aurora v3 — Deterministic FreshRSS 1.31.0 Sandbox Seed Script.
 * Runs inside the isolated `aurora-v3-sandbox` container via `docker exec`.
 *
 * Seeds:
 *  - SQLite FreshRSS instance (`language=zh-cn`, internal `_` user `data/users/_/config.php` `theme=Aurora`)
 *  - Admin user `tester` / `testpass` (or `V3_TEST_USER` / `V3_TEST_PASS`)
 *  - `Mark Previous as Read` enabled (`enable_warning_popup=true`, `apply_only_to_same_feed_entries=true`)
 *  - 5 categories (incl. 1 empty), 8 feeds (incl. Feed #1 `少数派精选` & 1 errored feed)
 *  - 4 user labels (`精读`, `排版`, `性能`, `待整理`) with unread entries
 *  - 2 saved queries + clipboard/email sharing targets
 *  - 26 deterministic articles spanning 45s..412d ago, incl. long-form CJK/EN stress
 *    article (footnotes, nested blockquote, long code block, 8-col wide table, narrow
 *    table, transparent black-line SVG diagram, light card image, portrait/square/landscape
 *    media, HTML5 video/audio, broken image) and a 13-tag short article.
 */

function envOrDefault(string $name, string $default): string {
	$val = getenv($name);
	return ($val !== false && $val !== '') ? $val : $default;
}

$baseUrl = envOrDefault('V3_TEST_URL', 'http://127.0.0.1:18082');
$user = envOrDefault('V3_TEST_USER', 'tester');
$pass = envOrDefault('V3_TEST_PASS', 'testpass');
$expectedVersion = envOrDefault('V3_EXPECT_FRESHRSS_VERSION', '1.31.0');

require '/var/www/FreshRSS/constants.php';
if (!defined('FRESHRSS_VERSION') || FRESHRSS_VERSION !== $expectedVersion) {
	$actual = defined('FRESHRSS_VERSION') ? FRESHRSS_VERSION : 'unknown';
	fwrite(STDERR, "[seed] FreshRSS version mismatch: expected {$expectedVersion}, got {$actual}. Use FreshRSS {$expectedVersion} image.\n");
	exit(1);
}

/**
 * Execute a subprocess with argv array (never printing secret flags such as --password).
 * @param list<string> $argv
 */
function runStep(string $label, array $argv): void {
	echo "[seed] {$label}\n";
	$proc = proc_open($argv, [0 => STDIN, 1 => STDOUT, 2 => STDERR], $pipes);
	if (!is_resource($proc)) {
		fwrite(STDERR, "[seed] Failed to spawn step: {$label}\n");
		exit(1);
	}
	$code = proc_close($proc);
	if ($code !== 0) {
		fwrite(STDERR, "[seed] Step failed (exit={$code}): {$label}\n");
		exit($code);
	}
}

$dataDir = '/var/www/FreshRSS/data';
$sysConfigPath = $dataDir . '/config.php';
$readyMarkerPath = $dataDir . '/.aurora-sandbox-ready.json';
$expectedEntries = 26;
$expectedMarker = [
	'schemaVersion' => 6,
	'freshrssVersion' => FRESHRSS_VERSION,
	'baseUrl' => $baseUrl,
	'user' => $user,
	'entries' => $expectedEntries,
];

if (file_exists($readyMarkerPath)) {
	$existing = json_decode((string)file_get_contents($readyMarkerPath), true);
	if (is_array($existing) && $existing === $expectedMarker) {
		require LIB_PATH . '/lib_rss.php';
		Minz_Session::init('FreshRSS', true);
		FreshRSS_Context::$isCli = true;
		FreshRSS_Context::initSystem();
		FreshRSS_Context::initUser($user);
		$existingUserConf = FreshRSS_Context::userConf();
		$credOk = $existingUserConf->enabled
			&& $existingUserConf->passwordHash !== ''
			&& FreshRSS_FormAuth::checkCredentials($user, $existingUserConf->passwordHash, $pass);
		if (!$credOk) {
			fwrite(STDERR, "[seed] Existing sandbox credentials do not match V3_TEST_USER/V3_TEST_PASS. Run `npm run sandbox:reset` to rebuild cleanly.\n");
			exit(1);
		}
		echo "[seed] Sandbox already seeded and verified (FreshRSS " . FRESHRSS_VERSION . ", user={$user}, entries={$expectedEntries}); skipping.\n";
		runStep('fix data permissions', ['chown', '-R', 'www-data:www-data', $dataDir]);
		exit(0);
	}
	fwrite(STDERR, "[seed] Existing sandbox state/config does not match current target (port/user/version changed). Run `npm run sandbox:reset` to rebuild cleanly.\n");
	exit(1);
}

if (file_exists($sysConfigPath)) {
	fwrite(STDERR, "[seed] Detected incomplete or unmanaged sandbox volume (missing completion marker). Run `npm run sandbox:reset` to rebuild cleanly.\n");
	exit(1);
}

runStep('install FreshRSS SQLite instance', [
	'php', '/var/www/FreshRSS/cli/do-install.php',
	'--db-type=sqlite',
	'--auth-type=form',
	'--language=zh-cn',
	'--default-user=' . $user,
	'--base-url=' . $baseUrl,
	'--title=Aurora Sandbox',
	'--disable-update',
]);

runStep("create sandbox admin user ({$user})", [
	'php', '/var/www/FreshRSS/cli/create-user.php',
	'--user=' . $user,
	'--password=' . $pass,
	'--language=zh-cn',
	'--no-default-feeds',
]);

// Bootstrap FreshRSS runtime for native DAO seeding (matching cli/_cli.php)
require LIB_PATH . '/lib_rss.php';
require LIB_PATH . '/lib_install.php';

Minz_Session::init('FreshRSS', true);
FreshRSS_Context::$isCli = true;
FreshRSS_Context::initSystem();
Minz_ExtensionManager::init();
Minz_Translate::init('zh-cn');

$sysConf = FreshRSS_Context::systemConf();
$sysConf->default_user = $user;
$sysConf->language = 'zh-cn';
$sysConf->disable_update = true;
$sysConf->save();

// Also set anonymous `_` user theme so auth/login renders Aurora cleanly in sandbox
$anonDir = $dataDir . '/users/_';
if (!is_dir($anonDir)) {
	mkdir($anonDir, 0775, true);
}
file_put_contents(
	$anonDir . '/config.php',
	"<?php\nreturn [\n\t'theme' => 'Aurora',\n\t'darkMode' => 'auto',\n\t'language' => 'zh-cn',\n];\n"
);

FreshRSS_Context::initUser($user);
$userConf = FreshRSS_Context::userConf();
// Only the temporary copy created for public screenshots has this fixture.
$previewFile = '/sandbox/fixtures/preview.json';
$preview = is_file($previewFile)
	? json_decode((string)file_get_contents($previewFile), true, 512, JSON_THROW_ON_ERROR) : null;
$userConf->language = $preview ? 'en' : 'zh-cn';
$userConf->theme = 'Aurora';
$userConf->darkMode = 'auto';
$userConf->content_width = 'medium';
$userConf->display_posts = false;
$userConf->display_categories = 'all';
$userConf->topline_read = true;
$userConf->topline_favorite = true;
$userConf->topline_website = 'full';
$userConf->topline_thumbnail = 'none';
$userConf->topline_summary = false;
$userConf->topline_date = true;
$userConf->topline_link = true;
$userConf->bottomline_read = true;
$userConf->bottomline_favorite = true;
$userConf->bottomline_sharing = true;
$userConf->bottomline_tags = true;
$userConf->bottomline_myLabels = true;
$userConf->bottomline_date = true;
$userConf->bottomline_link = true;
$userConf->sharing = [
	['type' => 'clipboard', 'name' => '复制链接'],
	['type' => 'email', 'name' => '邮件分享'],
];
$userConf->queries = [
	[
		'name' => 'CSS 与排版专题',
		'get' => 'a',
		'search' => 'CSS',
		'state' => 3,
		'order' => 'DESC',
	],
	[
		'name' => '精读未读',
		'get' => 'a',
		'search' => '',
		'state' => 2,
		'order' => 'DESC',
	],
];
$userConf->extensions_enabled = [
	'Mark Previous as Read' => !$preview,
];
$userConf->_attribute('enable_warning_popup', true);
$userConf->_attribute('apply_only_to_same_feed_entries', true);
$userConf->save();

$catDao = FreshRSS_Factory::createCategoryDao();
$feedDao = FreshRSS_Factory::createFeedDao();
$entryDao = FreshRSS_Factory::createEntryDao();
$tagDao = FreshRSS_Factory::createTagDao();

$now = time();

// Local deterministic SVG data URIs (zero external network fetches)
function svgDataUri(string $svg): string {
	return 'data:image/svg+xml;charset=utf-8,' . rawurlencode(trim($svg));
}

$transparentBlackDiagram = svgDataUri('
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="220" viewBox="0 0 640 220">
  <rect x="20" y="30" width="160" height="60" rx="8" fill="none" stroke="#111111" stroke-width="2.5"/>
  <text x="100" y="65" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#111111">HTML DOM</text>
  <line x1="180" y1="60" x2="240" y2="60" stroke="#111111" stroke-width="2.5"/>
  <polygon points="240,54 252,60 240,66" fill="#111111"/>
  <rect x="252" y="30" width="160" height="60" rx="8" fill="none" stroke="#111111" stroke-width="2.5"/>
  <text x="332" y="65" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#111111">@layer Cascade</text>
  <line x1="412" y1="60" x2="472" y2="60" stroke="#111111" stroke-width="2.5"/>
  <polygon points="472,54 484,60 472,66" fill="#111111"/>
  <rect x="484" y="30" width="136" height="60" rx="8" fill="none" stroke="#111111" stroke-width="2.5"/>
  <text x="552" y="65" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#111111">Compositor</text>
  <text x="320" y="150" text-anchor="middle" font-family="monospace" font-size="14" fill="#111111">Transparent Black-Line Diagram (Dark-Mode Visibility Fixture)</text>
</svg>
');

$lightPhotoCard = svgDataUri('
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <rect width="800" height="450" fill="#FFFFFF"/>
  <rect x="32" y="32" width="736" height="386" rx="12" fill="#F7F5F0" stroke="#DDD6C7" stroke-width="2"/>
  <circle cx="140" cy="140" r="56" fill="#22684F" opacity="0.88"/>
  <rect x="230" y="96" width="460" height="24" rx="6" fill="#1F1D1A" opacity="0.82"/>
  <rect x="230" y="138" width="340" height="16" rx="4" fill="#4B463D" opacity="0.6"/>
  <rect x="84" y="246" width="632" height="120" rx="8" fill="#FFFFFF" stroke="#E3DCCE"/>
  <text x="400" y="314" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#1F1D1A">White-Background Screenshot Edge Fixture (16:9)</text>
</svg>
');

$portraitImg = svgDataUri('
<svg xmlns="http://www.w3.org/2000/svg" width="360" height="540" viewBox="0 0 360 540">
  <rect width="360" height="540" fill="#E4EFE9"/>
  <rect x="24" y="24" width="312" height="492" rx="12" fill="#22684F"/>
  <text x="180" y="275" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#FFFFFF">Portrait 2:3</text>
</svg>
');

$squareImg = svgDataUri('
<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#EFEAE0"/>
  <circle cx="200" cy="200" r="120" fill="#92400E" opacity="0.85"/>
  <text x="200" y="208" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#FFFFFF">Square 1:1</text>
</svg>
');

$landscapeImg = svgDataUri('
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <rect width="640" height="360" fill="#1E1C19"/>
  <rect x="28" y="28" width="584" height="304" rx="10" fill="#277458"/>
  <text x="320" y="188" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#FFFFFF">Landscape 16:9</text>
</svg>
');

// 1. Categories (IDs 1..5; category 1 already exists as default uncategorized in FreshRSS, update its name)
$defaultCat = $catDao->searchById(1);
if ($defaultCat !== null) {
	$catDao->updateCategory(1, ['name' => '效率与设计']);
} else {
	$catDao->addCategory(['id' => 1, 'name' => '效率与设计']);
}
$catIds = [
	1 => 1,
	2 => (int)$catDao->addCategory(['id' => 2, 'name' => '工程与前端']),
	3 => (int)$catDao->addCategory(['id' => 3, 'name' => '长文与刊物']),
	4 => (int)$catDao->addCategory(['id' => 4, 'name' => '开源与工具']),
	5 => (int)$catDao->addCategory(['id' => 5, 'name' => '空分类示例']),
];

if ($preview) {
	foreach ($catIds as $index => $id) {
		$catDao->updateCategory($id, ['name' => $preview['categories'][$index - 1]]);
	}
}

// 2. Feeds (IDs 1..8; Feed #1 = 少数派精选, Feed #3 = errored feed in same category as healthy siblings)
$feedsSpec = [
	[1, 1, '少数派精选', 'https://sandbox.aurora.local/feeds/sspai.xml', 'https://sandbox.aurora.local/sspai', 0, '#22684F', 'S'],
	[2, 1, 'CSS Craft Weekly', 'https://sandbox.aurora.local/feeds/css-craft.xml', 'https://sandbox.aurora.local/css', 0, '#111111', 'C'],
	[3, 1, '失联测试源（超时示例）', 'https://sandbox.aurora.local/feeds/broken.xml', 'https://sandbox.aurora.local/broken', 1, '#C62828', '!'],
	[4, 2, 'Web Platform Notes', 'https://sandbox.aurora.local/feeds/web-platform.xml', 'https://sandbox.aurora.local/web', 0, '#1E5E47', 'W'],
	[5, 2, 'Systems Digest', 'https://sandbox.aurora.local/feeds/systems.xml', 'https://sandbox.aurora.local/sys', 0, '#1F1D1A', 'D'],
	[6, 3, 'Paper & Ink Review', 'https://sandbox.aurora.local/feeds/paper-ink.xml', 'https://sandbox.aurora.local/paper', 0, '#92400E', 'P'],
	[7, 3, 'Visual Archive', 'https://sandbox.aurora.local/feeds/visual.xml', 'https://sandbox.aurora.local/visual', 0, '#4B463D', 'V'],
	[8, 4, 'FreshRSS Release Radar', 'https://sandbox.aurora.local/feeds/freshrss.xml', 'https://sandbox.aurora.local/frss', 0, '#166534', 'F'],
];

$faviconsDir = $dataDir . '/favicons';
if (!is_dir($faviconsDir)) {
	mkdir($faviconsDir, 0775, true);
}

foreach ($feedsSpec as [$id, $catId, $name, $url, $website, $err, $bgColor, $glyph]) {
	if ($preview) {
		$name = [1 => 'Field Letters', 3 => 'City Atlas'][$id] ?? $name;
		$err = 0;
	}
	$addedFeedId = $feedDao->addFeed([
		'id' => $id,
		'url' => $url,
		'kind' => FreshRSS_Feed::KIND_RSS,
		'category' => $catId,
		'name' => $name,
		'website' => $website,
		'description' => "Aurora sandbox feed: $name",
		'lastUpdate' => $err ? $now - 86400 * 3 : $now - 300,
		'priority' => FreshRSS_Feed::PRIORITY_MAIN_STREAM,
		'error' => $err,
		'ttl' => FreshRSS_Feed::TTL_DEFAULT,
	]);
	if ($addedFeedId === false) {
		fwrite(STDERR, "[seed] Failed inserting feed #{$id} ({$name})\n");
		exit(1);
	}
	$feedObj = $feedDao->searchById($id);
	if ($feedObj !== null) {
		$hash = $feedObj->hash();
		$icoSvg = sprintf(
			'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="%s"/><text x="16" y="22" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="700" fill="#FFFFFF">%s</text></svg>',
			$bgColor,
			$glyph
		);
		file_put_contents($faviconsDir . '/' . $hash . '.ico', $icoSvg);
	}
}

// 3. User Labels (4 labels)
$labelNames = ['精读', '排版', '性能', '待整理'];
$labelIds = [];
foreach ($labelNames as $i => $lname) {
	$tid = $tagDao->addTag(['name' => $preview['labels'][$i] ?? $lname]);
	if ($tid === false) {
		fwrite(STDERR, "[seed] Failed inserting user label ({$lname}) — check for category name collision\n");
		exit(1);
	}
	$labelIds[$lname] = (int)$tid;
}

// 4. Deterministic Rich Article Corpus (newest first)
// Preserve the real parser's link resolution, escaping and attribute renaming.
function parseFootnotes(string $fixture): array {
	$rss = new FreshRSS_SimplePieCustom();
	$rss->enable_cache(false);
	$rss->set_raw_data(file_get_contents(__DIR__ . '/fixtures/' . $fixture));
	if (!$rss->init()) {
		throw new RuntimeException("Failed to parse $fixture: " . $rss->error());
	}
	$feed = new FreshRSS_Feed('https://sandbox.aurora.local/' . $fixture, false);
	// Feed order can differ from file order. Match each excerpt by article.
	$entries = [];
	foreach ($feed->loadEntries($rss) as $entry) {
		$entries[basename(parse_url($entry->link(), PHP_URL_PATH))] = $entry;
	}
	return $entries;
}
['001' => $notesEntry, '010' => $rssQuery] = parseFootnotes('footnotes.xml');
['016' => $atomQuery] = parseFootnotes('footnotes.atom');
$parsedNotes = $notesEntry->content();

$longFormBody = <<<HTML
<p>这是一篇用于检验 <strong>Aurora v3（Refined Paper）</strong> 中英混排排印、脚注跳转、长代码块、宽表格与暗色图像可见性的综合长文样张。Good typography balances line measure, vertical rhythm, and quiet visual hierarchy across both <code>3-pane</code> and <code>Reader</code> views.<sup id="fnref1"><a href="#fn1">[1]</a></sup></p>

<h2>一、层叠架构与零克隆三栏设计原则</h2>
<p>在 FreshRSS 1.31.0 宿主环境中，将 <code>article.flux_content</code> 保留在原有 <code>.flux</code> 节点内部，既能维持原生的快捷键、未读切换与第三方扩展钩子，又避免了 DOM 克隆带来的事件监听丢失问题。连续阅读长段落时，左右留白与行高 <code>1.78</code> 共同决定眼动疲劳度。</p>

<blockquote>
  <p>设计系统不是把控件堆得花哨，而是在连续阅读一小时后依然感到平静、克制且信息层级清晰。</p>
  <p>引用块尾段不应出现不均衡的多余底部留白，嵌套引用与正文间保持自然呼吸感。</p>
</blockquote>

<h2>二、超长横向滚动代码块</h2>
<pre><code>// Aurora v3 layout stress line — intentionally wider than narrow 3-pane reading column to verify horizontal scrolling reaches end-of-line cleanly
const clampReadingListWidth = ({ viewportWidth, asideWidth, preferredWidth, minList = 240, maxList = 640, minReaderReserve = 376 }) =&gt; {
  const dynamicMax = Math.max(minList, Math.min(maxList, viewportWidth - asideWidth - minReaderReserve));
  return Math.round(Math.min(dynamicMax, Math.max(minList, preferredWidth)));
}; // END_OF_LONG_CODE_LINE_MARKER</code></pre>

$parsedNotes

<h2>三、宽表格（8 列横向滚动）与窄表格（2 列防塌陷）</h2>
<table>
  <thead>
    <tr>
      <th>路由 / 场景</th>
      <th>桌面 1440px</th>
      <th>紧凑 1081px</th>
      <th>窄桌 841px</th>
      <th>移动 375px</th>
      <th>亮色对比度</th>
      <th>暗色对比度</th>
      <th>末尾列验收标记</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Normal 三栏</td>
      <td>零克隆右侧固定</td>
      <td>连续渐进留白</td>
      <td>保底 360px</td>
      <td>单列原位展开</td>
      <td>15.98:1</td>
      <td>13.44:1</td>
      <td>LAST_COL_OK_1</td>
    </tr>
    <tr>
      <td>Global 浮层</td>
      <td>多列卡片网格</td>
      <td>居中 1040px</td>
      <td>单列回退</td>
      <td>全宽抽屉阅读</td>
      <td>7.26:1</td>
      <td>8.69:1</td>
      <td>LAST_COL_OK_2</td>
    </tr>
    <tr>
      <td>Reader 视图</td>
      <td>四档宽度生效</td>
      <td>卡片圆角边界</td>
      <td>零横向溢出</td>
      <td>舒适触控行高</td>
      <td>6.64:1</td>
      <td>5.64:1</td>
      <td>LAST_COL_OK_3</td>
    </tr>
  </tbody>
</table>

<table>
  <thead>
    <tr><th>Token 名称</th><th>用途说明</th></tr>
  </thead>
  <tbody>
    <tr><td><code>--bg-canvas</code></td><td>主阅读画布底色</td></tr>
    <tr><td><code>--accent-solid</code></td><td>松针绿主操作色</td></tr>
  </tbody>
</table>

<h2>四、图像、透明黑线架构图、HTML5 媒体与异常图片边界</h2>
<figure>
  <img src="{$transparentBlackDiagram}" alt="透明底黑色线条架构图">
  <figcaption>图 1：透明背景黑色线条 SVG 架构图（用于检验暗色模式下的可见性防护）</figcaption>
</figure>

<figure>
  <img src="{$lightPhotoCard}" alt="亮色白底截图样张">
  <figcaption>图 2：纯白背景界面截图（用于检验亮色纸面 1px 轮廓与暗色柔化效果）</figcaption>
</figure>

<video controls preload="none" poster="{$landscapeImg}">
  <source src="https://sandbox.aurora.local/media/sample.mp4" type="video/mp4">
</video>

<audio controls preload="none">
  <source src="https://sandbox.aurora.local/media/sample.mp3" type="audio/mpeg">
</audio>

<p>缺图容错测试：<img src="/i/aurora-sandbox-missing-404.png" alt="损坏图片占位样张"></p>

<dl>
  <dt>Zero-Clone 3-Pane</dt>
  <dd>不克隆文章 DOM，直接通过 CSS 固定定位渲染当前激活文章，兼容 FreshRSS 原生扩展生态。</dd>
  <dt>Refined Paper</dt>
  <dd>亚麻暖纸与深暖炭纸双态体系，全量正文与按钮配对严格满足 WCAG AA。</dd>
</dl>

<p>补充长文段落 A：在长时间浏览 RSS 订阅源时，列表密度、标题清晰度与正文阅读节奏缺一不可。通过合理的字号阶梯、等宽数字对齐（tabular-nums）与克制的动效，用户在连续翻阅几十篇内容后依然不会产生视觉疲劳。</p>
<p>补充长文段落 B：键盘快捷键（<code>j</code>/<code>k</code> 切换条目、<code>PageDown</code> 直接滚动右侧阅读区、<code>Escape</code> 分层关闭下拉菜单与浮层）让桌面端阅读无需频繁往返鼠标。</p>

<hr>
<ol>
  <li id="fn1">脚注 1：本段用于验证长文滚到底部与页内锚点跳转的排版效果。<a href="#fnref1">↩</a></li>
</ol>
<p>END_OF_LONG_ARTICLE_MARKER</p>
HTML;

$shortThirteenTagsBody = <<<HTML
<p>这是一篇仅有一行的短文章，专门挂载了 13 个文章标签，用于检验默认展开流中底栏向上展开的标签/分享菜单是否会被卡片 <code>overflow: hidden</code> 裁切。</p>
HTML;

// Keep the paired review stories in the database so manual checks and browser
// tests see the same host-generated markup, links and lazy image handling.
$morning = svgDataUri(file_get_contents(__DIR__ . '/fixtures/ferry.svg'));
$routeMap = svgDataUri(file_get_contents(__DIR__ . '/fixtures/route.svg'));
$evening = svgDataUri(file_get_contents(__DIR__ . '/fixtures/dusk.svg'));
$riverNotes = <<<HTML
<p>天还没亮，沿江路上已经有人推着车出摊。每天清晨6 点 15 分，第一班轮渡从北岸出发。冬天雾大，在对岸只能听见两声很轻的汽笛。<sup id="river-ref"><a href="#river-note">1</a></sup></p>
<h2>沿着旧码头走一公里</h2>
<p>去年秋天起，我们用GPS记下了每一次步行的路线。地图上的蓝线几乎重合，翻到随手写下的日记里，每天的景色又都不一样。</p>
<blockquote><p>把船靠岸和离岸的声音分开听。船靠岸时响的是铁链，离岸时响的是水。</p><p>摘自十一月的观察笔记</p></blockquote>
<h3>随身带些什么</h3><ul><li>一本口袋大小的素描本<ul><li>用铅笔记时间，蓝墨水画水位。</li></ul></li><li>小相机，35mm定焦镜头。</li></ul>
<details open><summary>路线与渡口时间</summary><p>从石阶下到栈桥，再沿着堤岸向东走。全程约20分钟，遇到大雾时请留意渡口通知。</p></details>
<figure class="enclosure"><p class="enclosure-content"><a href="{$routeMap}" download="route.svg">沿江慢行指南.svg</a></p><figcaption class="enclosure-description">从渡口到灯塔的三站路线图</figcaption></figure>
<details><summary>附录：江边的竖屏短片</summary>
<h1>渡口的早晨</h1><h2>靠岸</h2><h3>冬季班次</h3><h6>画面示例</h6>
<figure class="enclosure"><p class="enclosure-content"><video controls preload="none" width="360" height="640" poster="{$portraitImg}"></video></p>
<figcaption class="enclosure-description">靠岸前的最后一段航程（竖屏封面示例）</figcaption></figure></details>
<hr><ol><li id="river-note">时间为冬季班次，以当日安排为准。<a href="#river-ref">↩</a></li></ol>
HTML;

$riverGallery = <<<HTML
<p>从清晨的第一班船出发，沿着江岸走到旧灯塔。三段路，三幅图，记下沿途的光和水。</p>
<figure>
  <img src="{$morning}" alt="渡口的晨光">
  <figcaption>沿江慢行，清晨的第一班轮渡。顺着渡口向东走，沿途经过一段老堤岸和两排香樟。等到傍晚，隔江的山影映在水里。回到这里时，可以看见回程的轮渡慢慢靠岸。</figcaption>
</figure>
<h2>从渡口走到灯塔</h2>
<p>下面是这一天的路线和停留时间。</p>
<figure><img src="{$routeMap}" alt="沿江慢行指南"><figcaption>从渡口到灯塔的三站路线</figcaption></figure>
<p>越过最后一道弯，水面的颜色慢慢深下来。</p>
<figure><img src="{$evening}" alt="落日之后的江面"></figure>
<p><img src="{$squareImg}" width="20" alt=""> 往期封面
  <a href="https://sandbox.aurora.local/cover"><img src="{$portraitImg}" width="96" alt="查看纸本杂志封面"></a>
</p>
HTML;

// Three adjacent paragraphs with distinct text but the same tag. A path
// saved after a temporary split can still match the wrong paragraph on reload.
$readingLog = '<p>记录在 1000+ 条目下增量格式化相对时间的访问次数与回流开销。</p>';
foreach (['加载前', '加载中', '加载后'] as $phase) {
	$lines = [];
	for ($i = 1; $i <= 80; $i++) {
		$lines[] = sprintf('%s · 第 %02d 批记录', $phase, $i);
	}
	$readingLog .= '<p>' . implode('<br>', $lines) . '</p>';
}

$articlesSpec = [
	// [feedId, offsetSec, title, author, isRead, isFav, tags, userLabels, content, optional source URL]
	[1, 45, '深入打磨 CSS 单引擎主题与 Refined Paper 长文排印实战', '林墨', 0, 1, '#CSS #Typography #Aurora', ['精读', '排版'], $longFormBody],
	[2, 720, 'CSS Container Queries 在复杂多栏工作台中的克制落地', 'Alex Chen', 0, 0, '#CSS #Layout', ['排版'], '<p>探讨如何将容器查询精确施加在局部行容器上，避免干扰兄弟节点的固定定位包含块。</p><p>附带一段中等长度的正文用于滚动与移动端展开测试。</p>'],
	[4, 2880, 'Browser Rendering Pipeline: Eliminating Read-After-Write Layout Thrashing', 'M. Sato', 0, 0, '#Performance #Browser', ['性能'], '<p>Writing a CSS custom property on <code>:root</code> and immediately reading <code>getBoundingClientRect()</code> inside a pointermove handler forces synchronous full-document layout.</p>'],
	[1, 7200, '少数派精选：高信息密度阅读器的微交互与视觉减法', '青杉', 0, 0, '#Design #Reading', ['精读'], '<p>好的阅读工具应当在读完一篇文章后让人忘记界面本身的存在，只留下内容与思考。</p><figure><img src="' . $landscapeImg . '" alt="横图样张"></figure>'],
	[5, 18000, 'Linux 终端工作流与本地隔离测试环境的确定性构造', 'K. Wu', 0, 0, '#Engineering #Docker', ['性能'], '<p>通过声明式隔离容器与确定性本地种子，把所有回归测试从脆弱的外部网络状态中解放出来。</p>'],
	[6, 50400, '短文多标签菜单裁切回归样张（13 标签测试）', '审校组', 0, 0, '#tag01 #tag02 #tag03 #tag04 #tag05 #tag06 #tag07 #tag08 #tag09 #tag10 #tag11 #tag12 #tag13', ['待整理'], $shortThirteenTagsBody],
	[1, 86400, '少数派精选：构建零构建链的原生 CSS 主题维护规范', '林墨', 0, 0, '#CSS #Engineering', ['精读'], '<p>这是 Feed #1 的第 3 篇未读文章（用于 MarkPreviousAsRead 同源标已读验证）。在它上方同时存在 Feed #1 与其他源的未读条目。</p><p>第二段用于确认阅读区内容高度充足。</p>'],
	[7, 86400 * 2, '竖图缩略图比例测试：纸本杂志封面构图分析', '周衡', 0, 0, '#Visual #Portrait', ['排版'], '<p>包含 2:3 竖版插图，用于验证不同缩略图模式下的裁切与比例。</p><figure><img src="' . $portraitImg . '" alt="竖图样张"></figure>'],
	[2, 86400 * 3, '方图缩略图比例测试：图标栅格与光学对齐手册', 'H. Lin', 0, 0, '#Icons #CSS', [], '<p>1:1 方形封面示例。</p><figure><img src="' . $squareImg . '" alt="方图样张"></figure>'],
	[8, 86400 * 4, 'FreshRSS 1.31.0 主题宿主契约与暗色模式变更摘录', 'FreshRSS Bot', 0, 1, '#FreshRSS #Release', ['待整理'], '<p>FreshRSS 1.31.0 仅在自动暗色模式下输出 <code>html.darkMode_auto</code>，关闭时无暗色类。</p>' . $rssQuery->content(), $rssQuery->link()],
	[4, 86400 * 5, 'Understanding CSS Cascade Layers and :where() Specificity Discipline', 'R. Meyer', 0, 0, '#CSS #Cascade', [], '<p>Keeping base selectors at zero specificity via <code>:where()</code> eliminates specificity wars across interactive states.</p>'],
	[5, 86400 * 7, '无图纯文本条目：终端工具链的最小依赖哲学', '陈实', 0, 0, '#Minimalism', [], '<p>本文刻意不包含任何图片或媒体标签，用于检验开启缩略图设置时无图条目的对齐与空间回收。</p>'],
	[6, 86400 * 10, '中英混排标点挤压与字间距的微妙平衡', '沈言', 0, 0, '#Typography', ['排版'], '<p>中文方块字与拉丁字母混排时，恰当的字距与行高能够明显提升扫读舒适度。</p>'],
	[1, 86400 * 12, '少数派精选：周末深度阅读清单与信息源整理术', '青杉', 1, 0, '#Workflow', [], '<p>已读状态示例文章，用于对比未读加粗标题与已读柔和字色的层次区分。</p>'],
	[7, 86400 * 16, '暗色界面中的低饱和度暖炭纸配色实验', '周衡', 0, 0, '#Color #DarkMode', [], '<p>相比纯黑 OLED 极高对比带来的眩光，暖炭纸色系在夜间长文阅读中更加温和。</p>'],
	[8, 86400 * 21, 'FreshRSS 扩展生态与原生 DOM 钩子兼容要点', 'FreshRSS Bot', 0, 0, '#FreshRSS #Extensions', [], '<p>梳理 MarkPreviousAsRead、YouTube 嵌入提示等扩展的真实注入节点与事件时序。</p>' . $atomQuery->content(), $atomQuery->link()],
	[2, 86400 * 28, 'Modern Customizable Select Elements and Graceful Fallbacks', 'Alex Chen', 0, 0, '#CSS #Forms', [], '<p>Using <code>@supports (appearance: base-select)</code> provides bespoke dropdown styling in Chromium while degrading cleanly in Firefox and Safari.</p>'],
	[4, 86400 * 40, '跨月短日期格式验证：MM-DD 紧凑列表对齐检查', 'M. Sato', 0, 0, '#Date #I18n', [], '<p>发布于 40 天前的条目，用于验证列表紧凑日期切换为 MM-DD 且与悬停完整时间一致。</p>'],
	[5, 86400 * 65, '长列表增量 DOM 观察器性能基线记录', 'K. Wu', 1, 0, '#Performance', ['性能'], $readingLog],
	[6, 86400 * 95, '打印样式表与长文 PDF 导出归档实践', '沈言', 0, 0, '#Print #CSS', [], '<p>确保在 Normal、Reader 与 Global 浮层中打印长文都能完整分页，且代码块不烧黑墨。</p>'],
	[1, 86400 * 130, '少数派精选：为什么离线可用的本地字体栈越来越重要', '林墨', 1, 1, '#Fonts', [], '<p>零外链字体既保护隐私，又彻底消除首屏 FOIT/FOUT 闪烁。</p>'],
	[7, 86400 * 200, '移动端安全区适配与单手拇指操作热区复盘', '周衡', 0, 0, '#Mobile #PWA', [], '<p>在带 Home Indicator 的全面屏手机上，底部固定栏必须预留 env(safe-area-inset-bottom)。</p>'],
	[8, 86400 * 395, '跨年短日期格式验证：YYYY-MM 历史归档条目', 'FreshRSS Bot', 1, 0, '#Archive', [], '<p>发布于去年（395 天前）的归档条目，用于验证列表紧凑日期输出 YYYY-MM。</p>'],
	[4, 86400 * 410, 'Historical RFC Notes on Accessible Focus Indicators and Forced Colors', 'R. Meyer', 1, 0, '#A11y', [], '<p>Ensuring focus rings remain unmistakable under both default themes and Windows forced-colors mode.</p>'],
	[6, 86400 * 411, '精读样文 · 在江边，等清晨的第一班船', '沈言', 1, 0, '#Reading #Notes', [], $riverNotes],
	[7, 86400 * 412, '精读样文 · 江岸观察手记，从渡口到灯塔', '周衡', 1, 0, '#Reading #Gallery', [], $riverGallery],
];

$seq = 900000;
foreach ($articlesSpec as $idx => [$feedId, $offsetSec, $title, $author, $isRead, $isFav, $tags, $userLabels, $content]) {
	if ($preview) {
		$title = $preview['titles'][$idx];
		$author = $preview['author'];
		$tags = '#Cities #Walking';
		$content = $preview['body'];
	}
	$pubDate = $now - $offsetSec;
	$entryId = sprintf('%016d', $pubDate * 1000000 + ($seq - $idx * 100));
	$guid = sprintf('urn:aurora:sandbox:entry:%03d', $idx + 1);
	$link = $articlesSpec[$idx][9] ?? sprintf('https://sandbox.aurora.local/articles/%03d', $idx + 1);

	$entry = new FreshRSS_Entry(
		$feedId,
		$guid,
		$title,
		$author,
		$content,
		$link,
		$pubDate,
		$isRead,
		$isFav,
		$tags
	);
	$entry->_id($entryId);
	$entry->_lastSeen($now);
	if (preg_match('/<img[^>]+src="(data:image\/[^"]+)"/i', $content, $thumbMatch)) {
		$entry->_attribute('thumbnail', [
			'url' => $thumbMatch[1],
			'medium' => 'image',
		]);
	}

	$arr = $entry->toArray();
	$ok = $entryDao->addEntry($arr, false);
	if (!$ok) {
		fwrite(STDERR, "[seed] Failed inserting entry #{$idx} ($title)\n");
		exit(1);
	}

	foreach ($userLabels as $lname) {
		if (!isset($labelIds[$lname])) {
			fwrite(STDERR, "[seed] Missing label ID for ({$lname}) on entry #{$idx}\n");
			exit(1);
		}
		if ($tagDao->tagEntry($labelIds[$lname], $entryId, true) === false) {
			fwrite(STDERR, "[seed] Failed linking label ({$lname}) to entry #{$idx}\n");
			exit(1);
		}
	}
}

$feedDao->updateCachedValues();

// 5. Write deterministic RFC-2822 log lines directly to the user's log.txt
//    (in CLI mode Minz_Log writes to stderr rather than USERS_PATH/<user>/log.txt)
//    so c=index&a=logs always renders #loglist regardless of network/proxy state.
$logStamp = date('r', $now);
$userLogPath = FreshRSS_LogDAO::logPath();
$seedLogLines = implode("\n", [
	"[{$logStamp}] [notice] --- Aurora sandbox initialized with {$expectedEntries} deterministic articles.",
	"[{$logStamp}] [warning] --- Feed #3 (失联测试源) simulated timeout for error-dot UI verification.",
	"[{$logStamp}] [error] --- Sample error entry for #loglist severity icon and contrast verification.",
]) . "\n";
if (file_put_contents($userLogPath, $seedLogLines, FILE_APPEND) === false) {
	fwrite(STDERR, "[seed] Failed to write user log file: {$userLogPath}\n");
	exit(1);
}

runStep('fix data permissions', ['chown', '-R', 'www-data:www-data', $dataDir]);

if (count($articlesSpec) !== $expectedEntries) {
	fwrite(STDERR, "[seed] Entry count mismatch: expected {$expectedEntries}, got " . count($articlesSpec) . "\n");
	exit(1);
}
if (file_put_contents($readyMarkerPath, json_encode($expectedMarker, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n") === false) {
	fwrite(STDERR, "[seed] Failed to write completion marker {$readyMarkerPath}\n");
	exit(1);
}
chmod($readyMarkerPath, 0640);
chown($readyMarkerPath, 'www-data');
chgrp($readyMarkerPath, 'www-data');

echo "[seed] Done! Seeded FreshRSS " . FRESHRSS_VERSION . " user={$user}, 5 categories, 8 feeds, 4 labels, " . count($articlesSpec) . " articles.\n";
