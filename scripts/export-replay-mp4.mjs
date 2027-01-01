#!/usr/bin/env node
/**
 * 无头后台导出回放视频（含完整同步音轨：BGM / 尼尔 / 好运来 / 点击音效 / 流星音效）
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
import { outputSize, meteorClips } from './replay-timeline.mjs';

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

export function buildStageHtml(width, height, clips) {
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
          maxScale: 0,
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

    const clips = ${JSON.stringify(clips)};
    const animationStarts = new WeakMap();
    let clipIndex = 0;
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    function waitForVideo(name) {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(fail, 10000);
        function cleanup() {
          clearTimeout(timeout);
          video.removeEventListener(name, done);
          video.removeEventListener('error', fail);
        }
        function done() { cleanup(); resolve(); }
        function fail() { cleanup(); reject(new Error('流星视频解码失败：' + name)); }
        video.addEventListener(name, done);
        video.addEventListener('error', fail);
      });
    }

    // A WebP runs on the wall clock and cannot seek. Use the matching local MP4
    // for both mobile and desktop recordings and draw only the requested frame.
    async function drawMeteor(doc, ms) {
      while (clips[clipIndex]?.endMs <= ms) clipIndex++;
      const clip = clips[clipIndex];
      const overlay = doc.getElementById('videoOverlay');
      if (!clip || ms < clip.startMs || !overlay || overlay.classList.contains('hidden')) return;
      if (video.dataset.key !== clip.key) {
        const response = await fetch('/assets/gi/videos/' + clip.key + '.mp4');
        if (!response.ok) throw new Error('缺少流星视频：' + clip.key);
        const blob = await response.blob();
        if (video.src) URL.revokeObjectURL(video.src);
        const loaded = waitForVideo('loadeddata');
        video.src = URL.createObjectURL(blob);
        video.dataset.key = clip.key;
        await loaded;
      }
      const time = Math.min((ms - clip.startMs) / 1000, Math.max(0, video.duration - 0.04));
      if (Math.abs(time - video.currentTime) > 0.001) {
        const sought = waitForVideo('seeked');
        video.currentTime = time;
        await sought;
      }
      let canvas = overlay.querySelector('[data-export-frame]');
      if (!canvas) {
        canvas = doc.createElement('canvas');
        canvas.dataset.exportFrame = '1';
        canvas.style.cssText = 'width:106%;height:106%;object-fit:cover;z-index:1;';
        overlay.appendChild(canvas);
      }
      if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
      if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
    }

    window.__seekFrame = async function (ms) {
      window.__replayer.pause(ms);
      const doc = window.__replayer.iframe.contentDocument;
      if (!doc?.body) throw new Error('未能重建回放首帧');
      doc.querySelectorAll('audio, video').forEach(el => {
        el.muted = true;
        if (!el.paused) el.pause();
      });
      // rrweb freezes CSS animations on pause. Advance them by replay time.
      for (const anim of doc.getAnimations()) {
        if (!animationStarts.has(anim)) animationStarts.set(anim, ms);
        anim.pause();
        anim.currentTime = ms - animationStarts.get(anim);
      }
      await drawMeteor(doc, ms);
      await doc.fonts.ready;
    };
  </script>
</body>
</html>`;
}

function startLocalServer(events, width, height, clips) {
  const eventsBuf = Buffer.from(JSON.stringify(events));
  const stageHtml = buildStageHtml(width, height, clips);

  return new Promise((resolve, reject) => {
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
        'Content-Length': fs.statSync(fullPath).size,
      });
      fs.createReadStream(fullPath).on('error', () => res.destroy()).pipe(res);
    });
    server.once('error', reject);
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
    this.ws.addEventListener('close', () => {
      for (const task of this.pending.values()) task.reject(new Error('Chrome 连接已关闭'));
      this.pending.clear();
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
    '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    `--window-size=${width},${height}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp;
  function cleanup() {
    cdp?.close();
    proc.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
  try {
    const wsBrowserUrl = await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => reject(new Error('启动无头 Chrome 超时')), 15000);
      proc.once('error', error => { clearTimeout(timer); reject(error); });
      proc.stderr.on('data', (chunk) => {
        stderrBuf = (stderrBuf + chunk.toString()).slice(-4096);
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
    if (!pageTarget) throw new Error('未找到 Chrome 渲染页');
    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.ready;
    return { cdp, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export function buildMixedAudioTrack(events, totalMs, outAudioPath, clips, assetRoot = PUBLIC_DIR) {
  const t0 = events[0].timestamp || 0;
  const totalSec = Math.max(0.001, totalMs / 1000);

  const trackFiles = {
    bgm: { file: path.join(assetRoot, 'assets/gi/sfx/wish-backsound.m4a'), vol: 0.18, loop: true },
    nier: { file: path.join(assetRoot, 'assets/nier-weight-of-the-world.m4a'), vol: 0.28, loop: false },
    nywin: { file: path.join(assetRoot, 'assets/ny2027-win.m4a'), vol: 0.45, loop: false },
  };
  const clickFile = path.join(assetRoot, 'assets/gi/sfx/ui-click.m4a');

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
    for (let i = 0; i < bgmEvs.length; i++) {
      const cur = bgmEvs[i];
      const nextOffset = i + 1 < bgmEvs.length ? bgmEvs[i + 1].offsetMs : totalMs;
      const durMs = nextOffset - cur.offsetMs;
      if (cur.track !== 'none' && Object.hasOwn(trackFiles, cur.track) && durMs > 0) {
        segments.push({ track: cur.track, startMs: cur.offsetMs, endMs: nextOffset, srcStartSec: cur.t });
      }
    }
  }

  const clickMsList = [];
  let lastClickMs = -999;
  let muted = false;
  for (const e of events) {
    if (e.type === 5 && e.data?.tag === 'bgm_state') muted = !!e.data.payload?.muted;
    if (muted) continue;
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
    if (!fs.existsSync(spec.file)) throw new Error('缺少音频：' + spec.file);
    const durSec = Math.max(0.001, (seg.endMs - seg.startMs) / 1000);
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

  for (const { key, startMs, endMs, muted } of clips) {
    if (muted) continue;
    const label = '[meteor' + inputIdx + ']';
    ffArgs.push('-i', path.join(assetRoot, 'assets/gi/sfx/meteor-' + key + '.m4a'));
    const duration = (endMs - startMs) / 1000;
    filterParts.push('[' + inputIdx + ':a]atrim=duration=' + duration.toFixed(3)
      + ',asetpts=PTS-STARTPTS,volume=0.38,adelay=' + Math.round(startMs) + ':all=1' + label);
    mixLabels.push(label);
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
    p.once('error', reject);
    p.stderr.on('data', (d) => { err = (err + d).slice(-4096); });
    p.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 混音失败 (code=${code}):\n${err.slice(-500)}`));
    });
  });
}

export function muxArgs(fps, tmpAudio, outMp4) {
  return [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(fps),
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
  ];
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

  if (sessionId && /\.json$/i.test(sessionId) && !fs.existsSync(sessionId)) {
    throw new Error('找不到本地回放文件：' + sessionId);
  }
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

  if (!events.some(e => e.type === 2 && e.data?.node)) throw new Error('录制缺失 DOM 快照，无法导出画面。');
  const totalMs = events.at(-1).timestamp - events[0].timestamp;
  if (!Number.isFinite(totalMs) || totalMs <= 0) throw new Error('录制时间线无效。');
  const { width, height } = outputSize(events);
  const clips = meteorClips(events);
  // rrweb stores absolute asset URLs. Use this checkout, including for offline exports.
  const rebase = value => typeof value === 'string'
    ? value.replace(/https?:\/\/[^/"'\s]+\/assets\//g, '/assets/') : value;
  for (const e of events) {
    if (e.type === 2 || (e.type === 3 && e.data?.source === 0)) {
      e.data = JSON.parse(JSON.stringify(e.data, (_, value) => rebase(value)));
    }
  }
  sessionId = String(sessionId).replace(/[\\/:*?"<>|\s]+/g, '_');
  const safeName = String(playerName).replace(/[\\/:*?"<>|\s]+/g, '_');
  const outMp4 = args.out
    ? path.resolve(args.out)
    : path.join(os.homedir(), 'Downloads', `replay_${safeName}_${sessionId}.mp4`);
  if (path.extname(outMp4).toLowerCase() !== '.mp4') throw new Error('输出文件必须使用 .mp4 扩展名。');
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });

  const chromeBin = findChromeBinary(args.chrome);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-export-'));
  const tmpAudio = path.join(tmpDir, 'mixed.m4a');
  let chrome, server, ff;

  try {
    const local = await startLocalServer(events, width, height, clips);
    server = local.server;
    const port = local.port;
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
    async function evaluate(expression) {
      const response = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 30000 });
      if (response.exceptionDetails) {
        throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
      }
      return response.result.value;
    }
    const deadline = Date.now() + 10000;
    while (!await evaluate("typeof window.__initExport === 'function'")) {
      if (Date.now() > deadline) throw new Error('回放组件加载超时。');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await evaluate('window.__initExport()');

    console.log(`会话总时长 ${(totalMs / 1000).toFixed(1)}s，正在合成同步音轨...`);
    await buildMixedAudioTrack(events, totalMs, tmpAudio, clips);

    const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * args.fps));
    const stepMs = 1000 / args.fps;
    console.log(`开始后台渲染 ${totalFrames} 帧并封装 MP4 -> ${outMp4}`);

    const stagedOutput = path.join(tmpDir, 'export.mp4');
    ff = spawn('ffmpeg', muxArgs(args.fps, tmpAudio, stagedOutput), { stdio: ['pipe', 'ignore', 'pipe'] });

    let ffErr = '';
    ff.stderr.on('data', (d) => { ffErr = (ffErr + d).slice(-4096); });
    const ffDone = new Promise((resolve, reject) => {
      ff.once('error', reject);
      ff.stdin.on('error', reject);
      ff.once('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg 封装失败 (code=${code}):\n${ffErr.slice(-500)}`));
      });
    });

    let encoderError;
    ffDone.catch(err => { encoderError = err; });
    const tStart = Date.now();
    for (let frame = 0; frame < totalFrames; frame++) {
      const ms = Math.min(totalMs, Math.round(frame * stepMs));
      if (encoderError) throw encoderError;
      await evaluate('window.__seekFrame(' + ms + ')');
      const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
      const buf = Buffer.from(shot.data, 'base64');
      if (encoderError) throw encoderError;
      await new Promise((resolve, reject) => {
        ff.stdin.write(buf, error => error ? reject(error) : resolve());
      });
      if (frame % (args.fps * 5) === 0 || frame === totalFrames - 1) {
        const pct = (((frame + 1) / totalFrames) * 100).toFixed(1);
        const elapsed = ((Date.now() - tStart) / 1000).toFixed(1);
        process.stdout.write(`\r  进度: ${pct}% (${frame + 1}/${totalFrames} 帧, 已耗时 ${elapsed}s)`);
      }
    }
    process.stdout.write('\n');
    ff.stdin.end();
    await ffDone;
    fs.copyFileSync(stagedOutput, outMp4);
    console.log(`导出完成：${outMp4}`);
  } finally {
    if (ff && ff.exitCode === null) ff.kill();
    if (chrome) chrome.cleanup();
    server?.close();
    server?.closeAllConnections();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) main().catch((err) => {
  console.error('导出失败:', err.message || err);
  process.exit(1);
});
