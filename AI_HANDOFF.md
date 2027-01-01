# AI Handoff Guide — 2027 新年祈愿 H5 (`ny2027-wish`)

> 本文件面向接手此项目的 AI 编程助手（Claude / Gemini / Codex / Cursor 等），汇总了项目架构、线上环境、已验证的工程决策、不可违背的约束、踩坑墓碑以及当前待办项。

---

## 1. 项目概览与线上环境

- **本地仓库路径**：`/Users/will/Code/kfc-wish-h5`
- **当前开发分支**：`feat/new-year-2027`（**严禁直接修改或污染 `main` 分支**，`main` 保留为原疯狂星期四版本）
- **线上生产站点**：`ny2027-wish.pages.dev`（Cloudflare Pages 项目 `ny2027-wish`）
- **回放控制台**：`ny2027-wish.pages.dev/replay?admin=ny2027-admin`
- **旧站重定向**：`kfc-wish-h5-v2.pages.dev`
- **Cloudflare D1 数据库**：`ny2027-wish-db`（`database_id: 824deacb-2287-4f25-84bf-6305e6f1a91b`）
- **管理员密钥**：`ADMIN_KEY = "ny2027-admin"`（定义在 `wrangler.toml`）
- **当前 HEAD 提交**：`784762d`（`feat/new-year-2027`）

### 常用命令（macOS 需先加载 Homebrew PATH）

```bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

# 1. 部署到线上（Cloudflare Pages）
npx wrangler pages deploy public --project-name ny2027-wish --branch main

# 2. 查询线上 D1 最新回放会话
npx wrangler d1 execute ny2027-wish-db --remote --json --command \
  "SELECT session_id, player_name, COUNT(*) AS chunks, MIN(created_at) AS started_at, MAX(created_at) AS ended_at FROM replay_chunks GROUP BY session_id ORDER BY MAX(id) DESC LIMIT 10"

# 3. 校验单文件 HTML 内联 JS 语法（每次改完 index.html / replay.html 必跑）
python3 - << 'EOF'
import re, subprocess, tempfile
for path in ['public/index.html', 'public/replay.html']:
    html = open(path, encoding='utf-8').read()
    for i, s in enumerate(re.findall(r'<script[^>]*>([\s\S]*?)</script>', html)):
        if not s.strip(): continue
        tf = tempfile.NamedTemporaryFile('w', suffix='.js', delete=False)
        tf.write(s); tf.close()
        r = subprocess.run(['node', '--check', tf.name], capture_output=True, text=True)
        if r.returncode != 0:
            raise SystemExit(f"{path} script #{i} error:\n{r.stderr}")
print("ALL INLINE SCRIPTS OK")
EOF

# 4. 本机后台导出带完整音轨的回放 MP4（零 npm 依赖，依赖本机 Node v22+ / Chrome / ffmpeg）
node scripts/export-replay-mp4.mjs --list
node scripts/export-replay-mp4.mjs --latest
```

---

## 2. 仓库目录与核心文件

| 路径 | 大小 / 说明 |
| :--- | :--- |
| `public/index.html` | ~332 KB 单文件主应用：祈愿 UI、单 `<audio id="bgmAudio">` 音乐引擎、Web Audio 音效引擎、尼尔逐字歌词同步、Android/HarmonyOS 720p WebP 动图流星、`rrweb` 录屏上传。**体积较大，建议用 Python 脚本或按行范围查看/修改，避免整文件塞入上下文。** |
| `public/replay.html` | ~40 KB 回放控制台：基于 `rrweb-player`，支持本地 Blob 同步 BGM、点击音效、流星动画修复与流星音效、手机录屏式触控波纹、以及浏览器端 `MediaRecorder` 导出。 |
| `scripts/export-replay-mp4.mjs` | 零依赖 Node 脚本：无头 Chrome (CDP) 逐帧渲染 + `ffmpeg` 混音导出带声音 `.mp4` 到 `~/Downloads/`。 |
| `public/_headers` | Cloudflare 缓存头：`/, /index.html, /sw.js` 为 `no-cache`，**`/assets/*` 为 `public, max-age=31536000, immutable`（1 年强缓存）**。 |
| `public/sw.js` | Service Worker：缓存 `/assets/*` 静态资源，**显式跳过 `Range` 请求与 `.m4a/.mp4/.webm`**，避免破坏媒体 seek。 |
| `functions/api/_pool.js` | 抽卡池与 24 位角色祝福文案（内容锁定，勿擅改）。 |
| `functions/api/wish.js` | 抽卡核心接口与保底/纠缠之缘计数。 |
| `functions/api/state.js` | 玩家状态同步与初始化。 |
| `functions/api/nier.js` | 尼尔救援协议接口（+10 纠缠之缘 / 支援）。 |
| `functions/api/replay.js` | `rrweb` 分片上传、列表查询、单会话拉取、删除接口（写 D1 `replay_chunks` 表）。 |
| `functions/api/admin.js` | 管理员面板与强制出金调试接口。 |
| `wrangler.toml` | Cloudflare Pages 与 D1 绑定配置。 |

---

## 3. 绝对不可违背的业务与内容约束

1. **分支保护**：所有修改一律提交到 `feat/new-year-2027`，不要改动 `main`。
2. **文案与时间轴锁定**：
   - `functions/api/_pool.js` 中的 24 位角色新年祝福文案保持原样，不剧透。
   - `public/index.html` 中 `NIER_LYRICS` 的歌词文本与时间戳保持原样（首句人声 `27.11s`）。
   - 「初日大吉签」祝福文案保持原样，且「好运来」(`nywin`) 必须严格在祝福语结束后播放。
3. **强缓存防坑规则**：
   - `public/_headers` 对 `/assets/*` 设置了 `max-age=31536000, immutable`。
   - **任何时候替换 `public/assets/` 下的既有文件，必须在引用处追加或递增 `?v=...` 查询参数**（例如已用的 `?v=720p`、`?v=2`），否则用户浏览器/CDN 会永久命中旧缓存。

---

## 4. 核心工程架构与已落地修复（不要破坏）

### 4.1 音频系统（`public/index.html`）
- **单 `<audio id="bgmAudio">` 架构**：全部 3 首背景音乐统一通过 `BGM_TRACKS = { bgm, nier, nywin }` 和 `playBgmTrack()` 切换，物理杜绝多首 BGM 重叠播放。
- **全量 `.m4a`（AAC）兼容**：全部 11 个原 `.ogg` 音频已转码为 `.m4a`，100% 兼容 iOS WebKit / 微信 / 安卓浏览器。
- **零延迟切歌与去开头静音**：
  - `nier-weight-of-the-world.m4a?v=2` 已无损 remux（`ffmpeg -c copy -movflags +faststart`，`moov` 原子在 byte 28，总时长 `344.491247s`，开头 `0.000s–0.973s` 为静音）。
  - 页面加载 1.5s 后后台将 3 首 BGM 预加载到 `mediaBlobUrls`（本地 Blob URL），切歌 0ms 响应。
  - 新播跳过开头死寂静音：`savedNierTime = 0.85`，`nywin` `seekTo: 0.95`，配快速淡入（`260–420ms` / `300ms`）。
  - `stopNyWinBgm()` 已移除 `nyWinFadingOut` 阻塞锁，关闭「初日大吉签」时在当前手势内同步恢复背景音。
- **零延迟短音效**：`uiSfx`（8 个）与 `giSfx`（4 个）加载 300ms 后预解码为 Web Audio `AudioBufferSourceNode`，并挂载全局 `pointerdown` 点击音（240ms 防抖），安卓点击延迟 `<15ms`。

### 4.2 安卓 / 鸿蒙浏览器 `<video>` 防劫持（`public/index.html`）
- 华米 OV / 鸿蒙等国产浏览器（尤其是 OPPO ColorOS 伪装成纯 Chrome UA）会劫持 `<video>` 弹出系统全屏播放器并抢占音频焦点。
- **现行方案**：`isOemVideoHijackBrowser` 覆盖所有 `Android|HarmonyOS|OpenHarmony` 及国产浏览器 UA，启动时直接移除 DOM 中的所有 `<video>`；抽卡流星改用 `<img id="meteorImg">` 播放 **720p 24fps q80 动态 WebP**（`3star-single.webp` / `4star-single.webp` / `5star-single.webp` / `4star.webp` / `5star.webp`，均带 `?v=720p`），每次抽卡重新生成 `URL.createObjectURL(blob)` 确保从第 0 帧起播，并由 Web Audio 同步播放分离后的 `meteor-*.m4a` 音轨。

### 4.3 尼尔逐字歌词同步（当前线上版本：`b4e76e0` = `fb88d7c`）
- **硬件延迟实测**：`getActualAudioOutputLatency()` 读取 `AudioContext.outputLatency`、`baseLatency` 及 `getOutputTimestamp()`，减去电脑基准 `0.02s` 作为净补偿，并用 EMA（`α = 0.12`）平滑防抖（若旧 WebView 全返回 0 则兜底 `0.10s`）。
- **60fps 单调时钟插值**：`getSmoothNierAudioTime()` 以 `bgmAudioEl.currentTime` 为锚点，用 `performance.now()` 做 60fps 单调插值（上限钳制 `rawT + 0.28s` 防止缓冲卡死时跑飞），并在 `play/playing/seeked/pause/hideNierLyric` 重置，彻底消除安卓 `currentTime` 隔 100–250ms 阶梯跳字问题。

### 4.4 回放控制台（`public/replay.html`）
- **本地 Blob 同步音轨**：启动时将 3 首 BGM 预加载为本地 Blob URL，彻底避免 HTTP Range 异常导致 `currentTime` 重置回 `0s`；仅在切歌、`bgm_state` 锚点变更、或真实进度条拖动/跳段（`timelineJumped`）时才 `seek`，默认 `skipInactive: false`。
- **流星黑屏修复 + 流星音效**：主页面在 `#meteorImg` 和 `#wishVideo` 上写入 `data-replay-src`；回放页 `syncIframeVisualMedia()` 自动替换失效的 `blob:` 地址、驱动 `<video>` 播放，并按对应星级同步播放预加载的 `meteor-*.m4a` 音轨（对历史已录制旧会话同样有效）。
- **点击音效 + 手机录屏式触控反馈**：`.replayer-mouse` 平时 `opacity: 0 !important` 彻底隐藏，仅在 `.active / .touch-active` 点击瞬间显现并扩散白圈；同时在 `document` `pointerdown/click` 解锁 `AudioContext`，播放预解码 `ui-click.m4a`（带本地 Blob `Audio` 兜底，音量 `0.58`）。

---

## 5. 已踩坑与废弃方案（Tombstones — 切勿重试）

1. **禁止在安卓端对 `#bgmAudio` 使用 `audioCtx.createMediaElementSource()`**（曾在 `1eb881e` 尝试，已在 `106d135` / `b4e76e0` 回滚）：会触发安卓 Chromium 软件解码队列重缓冲，导致背景音乐起播/切歌延迟数秒。
2. **不要再给安卓歌词叠加固定 `0.18s` 或 `0.28s` 深缓冲偏移**（已在 `b4e76e0` 应用户要求回退到 `fb88d7c`）：用户确认 `fb88d7c`（纯 `AudioContext` 硬件实测 + 60fps 插值）听感正常。
3. **禁止在 `replay.html` 定时器里按 `drift > 0.65s` 盲目周期性 `seek` HTTP 音频**：一旦音频流未就绪或 Range 受限，会每隔 `900ms` 重置回 `0s` 形成鬼畜死循环（已在 `1639491` 改为本地 Blob + 仅跳变时 seek 根治）。
4. **禁止仅靠 OEM 关键词判断安卓视频劫持**：OPPO ColorOS 浏览器 UA 伪装成纯 Chrome，必须统一覆盖全部 `Android|HarmonyOS|OpenHarmony`。
5. **禁止拆分回多 `<audio>` BGM 标签或恢复 `unlockNierBgm()` / `unlockNyWinBgm()`**：必然导致背景音串台重叠。

---

## 6. 当前待办 / 可选优化项

1. **网页端「导出视频」按钮补齐音频（最高优先级待办）**：
   - 位置：`public/replay.html` 中的 `startVideoExport()` 与 `pickVideoMimeType()`。
   - 现状：`getDisplayMedia` 里写着 `audio: false`，导致网页直接录屏导出的 `.webm` 无声。
   - 改法：改为 `audio: true`（可附 `systemAudio: 'include'` / `selfBrowserSurface: 'include'`），并在 `pickVideoMimeType()` 中优先匹配 `video/webm;codecs=vp9,opus`、`video/webm;codecs=vp8,opus`，让网页端导出也能自带完整标签页音轨。
2. **本机后台导出脚本（`scripts/export-replay-mp4.mjs`）可选增强**：
   - 目前已支持混入 BGM / 尼尔 / 好运来 / 点击音效；如需 100% 还原抽卡瞬间，可进一步解析 `#videoOverlay` 打开时刻的 DOM 变更，将对应星级的 `meteor-*.m4a` 也混入 `ffmpeg` 音轨。
3. **回放页标题文案**：
   - `public/replay.html` `<title>` 和顶部标题目前仍写着「疯狂星期四祈愿 · 真实操作回放控制台」，若用户有需要可统一改为「2027 新年祈愿 · 真实操作回放控制台」。
