# 疯狂星期四限定祈愿（原神风格 H5）

全群共享卡池：前端零外部 CDN 依赖（QQ 内置浏览器秒开），完整接入 5 段原版原神抽卡 MP4 动画与按钮音效；后端通过 SQLite / Cloudflare D1 原子锁**暗中保证全局最多只出 1 道五星金光（¥50 疯狂星期四基金）**，界面仅按原神常规样式展示概率，不剧透“全局唯一”。

## 1. 本地先体验（带原版 MP4 抽卡视频 + 音效）

```bash
cd /Users/will/Code/-Genshin-Wish-Simulator/kfc-wish-h5
python3 server_local.py
```

启动后浏览器打开本地 8080 端口即可测试：
- 普通群友视角：根路径 `/`
- 群主私密后台（看谁中了金光、全员补抽、重置卡池）：`/?admin=kfc-admin-2026`

## 2. 免费部署到公网（Cloudflare Pages + D1，免信用卡）

1. 将 `kfc-wish-h5/` 推送到你的 GitHub 仓库（5 个 MP4 文件均在 12–14MB，符合 Cloudflare Pages 单文件 ≤25MB 免费限制）。
2. 登录 Cloudflare 控制台：
   - 进入 **Storage & Databases → D1 SQL Database**，新建数据库 `kfc-wish-db`。
   - 进入该数据库的 **Console** 标签页，把 `schema.sql` 里的建表语句粘贴执行一次。
3. 进入 **Workers & Pages → Create → Pages → Connect to Git**：
   - 选择你的仓库，**Root directory** 填 `kfc-wish-h5`（如果单独建仓则留空），**Build output directory** 填 `public`，Build command 留空，点击部署。
4. 部署完成后进入项目 **Settings → Bindings**：
   - 添加 **D1 database** 绑定：Variable name 填 `DB`，选择 `kfc-wish-db`。
   - 添加环境变量（可选）：`ADMIN_KEY`（群主密钥，默认 `kfc-admin-2026`）、`DEFAULT_FATES`（每人初始抽数，默认 `10`）。
5. 触发一次 **Retry deployment** 即可上线。把生成的 `.pages.dev` 链接发到 QQ 群就能直接点开玩，群主在链接后加上 `?admin=你的密钥` 即可打开私密后台。
