#!/usr/bin/env node
/**
 * 无头后台导出回放视频（含完整同步音轨：BGM / 尼尔 / 好运来 / 点击音效）
 * 零第三方依赖：直接使用本机 Node (v22+) + Google Chrome (CDP) + ffmpeg
 *
 * 用法：
 *   node scripts/export-replay-mp4.mjs --list
 *   node scripts/export-replay-mp4.mjs --latest
 *   node scripts/export-replay-mp4.mjs <session_id>
 *   node scripts/export-replay-mp4.mjs /path/to/replay.json
 *
 * 可选参数：
 *   --fps 30             帧率（默认 30）
 *   --out <path.mp4>     输出路径（默认 ~/Downloads/replay_<player>_<session>.mp4）
 *   --key <ADMIN_KEY>    回放接口密钥（默认 ny2027-admin）
 *   --host <domain>      线上域名（默认 ny2027-wish.pages.dev）
 *   --chrome <path>      Chrome 可执行文件路径（默认自动检测）
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PROTO_HTTPS = 'https:' + '//';
const PROTO_HTTP = 'http:' + '//';
const DEFAULT_HOST = 'ny2027-wish.pages.dev';

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function parseArgs(argv) {
  const args = {
    list: false,
    latest: false,
    target: '',
    fps: 30,
    out: '',
    key: process.env.ADMIN_KEY || 'ny2027-admin',
    host: process.env.REPLAY_HOST || DEFAULT_HOST,
    chrome: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list' || a === '-l') args.list = true;
    else if (a === '--latest') args.latest = true;
    else if (a === '--fps' && argv[i + 1]) args.fps = Math.max(10, Math.min(60, parseInt(argv[++i], 10) || 30));
    else if ((a === '--out' || a === '-o') && argv[i + 1]) args.out = argv[++i];
    else if (a === '--key' && argv[i + 1]) args.key = argv[++i];
    else if (a === '--host' && argv[i + 1]) args.host = argv[++i].replace(/^https?:\/\//, '').replace(/\/$/, '');
    else if (a === '--chrome' && argv[i + 1]) args.chrome = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log(`用法:
  node scripts/export-replay-mp4.mjs --list
  node scripts/export-replay-mp4.mjs --latest
  node scripts/export-replay-mp4.mjs <session_id 或 本地JSON路径> [--fps 30] [--out ~/Downloads/out.mp4]`);
      process.exit(0);
    } else if (!a.startsWith('-') && !args.target) {
      args.target = a;
    }
  }
  return args;
}

async function apiPost(host, key, payload) {
  const res = await fetch(`${PROTO_HTTPS}${host}/api/replay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, ...payload }),
  });
  if (!res.ok) throw new Error(`API HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

function findChromeBinary(customPath) {
  const candidates = [
    customPath,
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('未找到 Chrome/Chromium 浏览器，请用 --chrome 指定可执行文件路径。');
}

function buildStageHtml(width, height) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <link rel="stylesheet" href="/assets/vendor/rrweb-player.min.css" />
  <style>
    html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
    #mount { width: ${width}px; height: ${height}px; }
    .rr-player { background: #000 !important; box-shadow: none !important; border-radius: 0 !important; }
    .replayer-mouse-tail { display: none !important; }
    .replayer-mouse, .replayer-mouse.touch-device {
      background-image: none !important;
      width: 24px !important; height: 24px !important;
      margin-left: -12px !important; margin-top: -12px !important;
      border-radius: 50% !important;
      background: rgba(255,255,255,0.36) !important;
      border: 2px solid rgba(255,255,255,0.9) !important;
      box-shadow: 0 0 10px rgba(0,0,0,0.32) !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    .replayer-mouse::after, .replayer-mouse.touch-device::after { display: none !important; content: none !important; }
    .replayer-mouse.active, .replayer-mouse.touch-device.active, .replayer-mouse.touch-device.touch-active {
      opacity: 1 !important;
      background: rgba(255,246,220,0.78) !important;
      border-color: #fff !important;
      transform: scale(0.84) !important;
    }
  </style>
</head>
<body>
  <div id="mount"></div>
  <script src="/assets/vendor/rrweb-player.umd.min.js"></script>
  <script>
    window.__initExport = async function () {
      const res = await fetch('/__events.json');
      const events = await res.json();
      const PlayerCtor = window.rrwebPlayer && (window.rrwebPlayer.default || window.rrwebPlayer);
      window.__player = new PlayerCtor({
        target: document.getElementById('mount'),
        props: {
          events,
          width: ${width},
          height: ${height},
          autoPlay: false,
          showController: false,
          skipInactive: false,
          mouseTail: false,
        },
      });
      window.__replayer = window.__player.getReplayer();
      window.__replayer.pause(0);
      await new Promise((r) => setTimeout(r, 250));
      return { totalMs: window.__replayer.getMetaData().totalTime };
    };

    window.__seekFrame = function (ms) {
      if (!window.__replayer) return;
      window.__replayer.pause(ms);
      try {
        const iframe = document.querySelector('#mount iframe');
        const doc = iframe && iframe.contentDocument;
        if (!doc) return;
        doc.querySelectorAll('audio').forEach((a) => { a.muted = true; a.volume = 0; if (!a.paused) a.pause(); });
        const overlay = doc.getElementById('videoOverlay');
        const visible = !!(overlay && !overlay.classList.contains('hidden'));
        const meteorImg = doc.getElementById('meteorImg');
        const wishVid = doc.getElementById('wishVideo');
        if (visible) {
          if (meteorImg && !meteorImg.classList.contains('hidden')) {
            const s = meteorImg.getAttribute('src') || '';
            if (!s || s.startsWith('blob:')) {
              meteorImg.src = '/' + (meteorImg.getAttribute('data-replay-src') || 'assets/gi/videos/5star.webp?v=720p').replace(/^\\//, '');
            }
          }
          if (wishVid && !wishVid.classList.contains('hidden')) {
            const s = wishVid.getAttribute('src') || '';
            if (!s || s.startsWith('blob:')) {
              wishVid.src = '/' + (wishVid.getAttribute('data-replay-src') || 'assets/gi/videos/5star.mp4').replace(/^\\//, '');
            }
          }
        }
      } catch (_) {}
    };
  </script>
</body>
</html>`;
}

function startLocalServer(events, width, height) {
  const eventsBuf = Buffer.from(JSON.stringify(events));
  const stageHtml = buildStageHtml(width, height);

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url, `${PROTO_HTTP}127.0.0.1`);
      const pathname = decodeURIComponent(urlObj.pathname);
      if (pathname === '/__stage.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(stageHtml);
        return;
      }
      if (pathname === '/__events.json') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(eventsBuf);
        return;
      }
      const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
      const fullPath = path.join(PUBLIC_DIR, safeRel);
      if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

async function launchHeadlessChrome(chromeBin, width, height) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-chrome-'));
  const proc = spawn(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    `--window-size=${width},${height}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error('启动无头 Chrome 超时')), 15000);
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome 意外退出 (code=${code}): ${stderrBuf.slice(-300)}`));
    });
  });

  const portMatch = wsBrowserUrl.match(/:(\d+)\//);
  const debugPort = portMatch ? portMatch[1] : null;
  const targets = await (await fetch(`${PROTO_HTTP}127.0.0.1:${debugPort}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await cdp.ready;

  return {
    cdp,
    cleanup() {
      cdp.close();
      try { proc.kill('SIGKILL'); } catch (_) {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    },
  };
}

function buildMixedAudioTrack(events, totalMs, outAudioPath) {
  const t0 = events[0].timestamp || 0;
  const totalSec = Math.max(1, totalMs / 1000);

  const trackFiles = {
    bgm: { file: path.join(PUBLIC_DIR, 'assets/gi/sfx/wish-backsound.m4a'), vol: 0.18, loop: true },
    nier: { file: path.join(PUBLIC_DIR, 'assets/nier-weight-of-the-world.m4a'), vol: 0.28, loop: false },
    nywin: { file: path.join(PUBLIC_DIR, 'assets/ny2027-win.m4a'), vol: 0.45, loop: false },
  };
  const clickFile = path.join(PUBLIC_DIR, 'assets/gi/sfx/ui-click.m4a');

  const bgmEvs = events
    .filter((e) => e.type === 5 && e.data && e.data.tag === 'bgm_state' && e.data.payload)
    .map((e) => ({
      offsetMs: Math.max(0, (e.timestamp || t0) - t0),
      track: e.data.payload.track || 'none',
      t: Number(e.data.payload.t) || 0,
    }));

  const segments = [];
  if (bgmEvs.length === 0) {
    segments.push({ track: 'bgm', startMs: 0, endMs: totalMs, srcStartSec: 0 });
  } else {
    if (bgmEvs[0].offsetMs > 500) {
      segments.push({ track: 'bgm', startMs: 0, endMs: bgmEvs[0].offsetMs, srcStartSec: 0 });
    }
    for (let i = 0; i < bgmEvs.length; i++) {
      const cur = bgmEvs[i];
      const nextOffset = i + 1 < bgmEvs.length ? bgmEvs[i + 1].offsetMs : totalMs;
      const durMs = nextOffset - cur.offsetMs;
      if (cur.track !== 'none' && trackFiles[cur.track] && durMs > 80) {
        segments.push({ track: cur.track, startMs: cur.offsetMs, endMs: nextOffset, srcStartSec: cur.t });
      }
    }
  }

  const clickMsList = [];
  let lastClickMs = -999;
  for (const e of events) {
    if (e.type === 3 && e.data && e.data.source === 2 && (e.data.type === 2 || e.data.type === 7)) {
      const ms = Math.max(0, (e.timestamp || t0) - t0);
      if (ms - lastClickMs >= 80 && ms < totalMs) {
        clickMsList.push(Math.round(ms));
        lastClickMs = ms;
        if (clickMsList.length >= 120) break;
      }
    }
  }

  const ffArgs = ['-y', '-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo:d=${totalSec.toFixed(3)}`];
  const filterParts = ['[0:a]volume=1[base]'];
  const mixLabels = ['[base]'];
  let inputIdx = 1;

  for (const seg of segments) {
    const spec = trackFiles[seg.track];
    if (!fs.existsSync(spec.file)) continue;
    const durSec = Math.max(0.05, (seg.endMs - seg.startMs) / 1000);
    if (spec.loop) ffArgs.push('-stream_loop', '-1');
    ffArgs.push('-i', spec.file);
    const delayMs = Math.round(seg.startMs);
    const lbl = `[s${inputIdx}]`;
    filterParts.push(
      `[${inputIdx}:a]atrim=start=${seg.srcStartSec.toFixed(3)}:duration=${durSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${spec.vol},adelay=${delayMs}|${delayMs}${lbl}`
    );
    mixLabels.push(lbl);
    inputIdx++;
  }

  if (clickMsList.length > 0 && fs.existsSync(clickFile)) {
    const clickIdx = inputIdx++;
    ffArgs.push('-i', clickFile);
    const splitLabels = clickMsList.map((_, i) => `[ck${i}]`);
    filterParts.push(`[${clickIdx}:a]asplit=${clickMsList.length}${splitLabels.join('')}`);
    clickMsList.forEach((ms, i) => {
      const outLbl = `[cd${i}]`;
      filterParts.push(`[ck${i}]volume=0.52,adelay=${ms}|${ms}${outLbl}`);
      mixLabels.push(outLbl);
    });
  }

  filterParts.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,alimiter=limit=0.95[aout]`);
  ffArgs.push('-filter_complex', filterParts.join(';'), '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-t', totalSec.toFixed(3), outAudioPath);

  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ffArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d.toString(); });
    p.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 混音失败 (code=${code}):\n${err.slice(-500)}`));
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.list) {
    const data = await apiPost(args.host, args.key, { action: 'list' });
    const rows = (data.sessions || []).slice(0, 20);
    console.log(`共 ${rows.length} 条最新录制会话：`);
    for (const s of rows) {
      const size = s.total_bytes >= 1048576
        ? `${(s.total_bytes / 1048576).toFixed(2)} MB`
        : `${Math.round((s.total_bytes || 0) / 1024)} KB`;
      console.log(`  ${s.session_id}  |  ${(s.player_name || '旅行者').padEnd(10)}  |  ${s.started_at} ~ ${(s.ended_at || '').slice(11)}  |  ${size}`);
    }
    return;
  }

  let sessionId = args.target;
  let playerName = 'player';
  let events = null;

  if (sessionId && fs.existsSync(sessionId)) {
    const raw = JSON.parse(fs.readFileSync(sessionId, 'utf-8'));
    events = Array.isArray(raw) ? raw : (raw.events || []);
    playerName = raw.playerName || 'local';
    sessionId = raw.sessionId || path.basename(sessionId, '.json');
  } else {
    if (args.latest || !sessionId) {
      const listData = await apiPost(args.host, args.key, { action: 'list' });
      const first = (listData.sessions || [])[0];
      if (!first) throw new Error('云端暂无录制记录。');
      sessionId = first.session_id;
    }
    console.log(`正在拉取会话 ${sessionId} ...`);
    const data = await apiPost(args.host, args.key, { action: 'get', sessionId });
    events = data.events || [];
    playerName = data.playerName || 'player';
  }

  if (!events || events.length < 2) throw new Error('该会话事件不足，无法导出。');
  events.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const metaEv = events.find((e) => e.type === 4 && e.data && e.data.width && e.data.height);
  let width = metaEv ? Math.round(metaEv.data.width) : 960;
  let height = metaEv ? Math.round(metaEv.data.height) : 540;
  if (width > 1280) {
    height = Math.round((height * 1280) / width);
    width = 1280;
  }
  width = Math.max(320, width - (width % 2));
  height = Math.max(240, height - (height % 2));

  const safeName = String(playerName).replace(/[\\/:*?"<>|\s]+/g, '_');
  const outMp4 = args.out
    ? path.resolve(args.out)
    : path.join(os.homedir(), 'Downloads', `replay_${safeName}_${sessionId}.mp4`);
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-export-'));
  const tmpAudio = path.join(tmpDir, 'mixed.m4a');

  const chromeBin = findChromeBinary(args.chrome);
  const { server, port } = await startLocalServer(events, width, height);
  let chrome = null;

  try {
    console.log(`正在启动无头 Chrome (${width}x${height} @ ${args.fps}fps)...`);
    chrome = await launchHeadlessChrome(chromeBin, width, height);
    const { cdp } = chrome;

    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: `${PROTO_HTTP}127.0.0.1:${port}/__stage.html` });
    await new Promise((r) => setTimeout(r, 600));

    const initRes = await cdp.send('Runtime.evaluate', {
      expression: 'window.__initExport()',
      awaitPromise: true,
      returnByValue: true,
    });
    const totalMs = (initRes && initRes.result && initRes.result.value && initRes.result.value.totalMs)
      || ((events[events.length - 1].timestamp || 0) - (events[0].timestamp || 0));

    console.log(`会话总时长 ${(totalMs / 1000).toFixed(1)}s，正在合成同步音轨...`);
    await buildMixedAudioTrack(events, totalMs, tmpAudio);

    const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * args.fps));
    const stepMs = 1000 / args.fps;
    console.log(`开始后台渲染 ${totalFrames} 帧并封装 MP4 -> ${outMp4}`);

    const ff = spawn('ffmpeg', [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(args.fps),
      '-i', 'pipe:0',
      '-i', tmpAudio,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'copy',
      '-shortest',
      '-movflags', '+faststart',
      outMp4,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });

    let ffErr = '';
    ff.stderr.on('data', (d) => { ffErr += d.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ff.once('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg 封装失败 (code=${code}):\n${ffErr.slice(-500)}`));
      });
    });

    const tStart = Date.now();
    for (let frame = 0; frame < totalFrames; frame++) {
      const ms = Math.min(totalMs, Math.round(frame * stepMs));
      await cdp.send('Runtime.evaluate', { expression: `window.__seekFrame(${ms})` });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
      const buf = Buffer.from(shot.data, 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if (frame % (args.fps * 5) === 0 || frame === totalFrames - 1) {
        const pct = (((frame + 1) / totalFrames) * 100).toFixed(1);
        const elapsed = ((Date.now() - tStart) / 1000).toFixed(1);
        process.stdout.write(`\r  进度: ${pct}% (${frame + 1}/${totalFrames} 帧, 已耗时 ${elapsed}s)`);
      }
    }
    process.stdout.write('\n');
    ff.stdin.end();
    await ffDone;
    console.log(`导出完成：${outMp4}`);
  } finally {
    if (chrome) chrome.cleanup();
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error('导出失败:', err.message || err);
  process.exit(1);
});
