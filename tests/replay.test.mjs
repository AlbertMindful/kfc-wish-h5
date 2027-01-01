import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { outputSize, meteorClips } from '../scripts/replay-timeline.mjs';
import { buildMixedAudioTrack, buildStageHtml, muxArgs } from '../scripts/export-replay-mp4.mjs';

const read = file => readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
const captureSource = read('replay-capture.js');
const meta = (width,height) => ({ type:4, timestamp:1000, data:{width,height} });
const change = (timestamp, attrs) => ({ type:3, timestamp, data:{ source:0, attributes:attrs } });
const snapshot = (timestamp, hidden = true) => ({ type:2, timestamp, data:{ node:{ childNodes:[
  { id:8, attributes:{ id:'videoOverlay', class:hidden ? 'video-overlay hidden' : 'video-overlay' } },
  { id:9, attributes:{ id:'meteorImg', src:'blob:expired', 'data-replay-src':'assets/gi/videos/4star-single.webp?v=720p' } },
] } } });

test('inline scripts and generated export stage compile', () => {
  for (const source of [read('index.html'), read('replay.html'), buildStageHtml(844,390,[])]) {
    for (const [, script] of source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) new vm.Script(script);
  }
});

test('rotation and short keyboard resizes do not dictate the MP4 shape', () => {
  const resize = (timestamp,width,height) => ({ timestamp,type:3,data:{ source:4,width,height } });
  assert.deepEqual(outputSize([meta(390,844),resize(1500,844,390),resize(4000,844,156),
    resize(4500,844,390),{timestamp:8000}]), {width:844,height:390});
  assert.deepEqual(outputSize([meta(1080,1920),{timestamp:4000}]),{width:720,height:1280});
  assert.deepEqual(outputSize([meta(1920,1080)]),{width:1280,height:720});
});

test('old mobile WebP, repeated snapshot, skipped clip, muted and repeated pull', () => {
  const events = [meta(820,360),snapshot(1001), change(1200,[{id:8,attributes:{class:'video-overlay'}}]),
    snapshot(1400,false),change(1600,[{id:8,attributes:{class:'hidden'}}]),
    change(2100,[{id:8,attributes:{class:'video-overlay','data-meteor-key':'3star-single','data-meteor-muted':'1'}}]),
    {timestamp:2800}];
  assert.deepEqual(meteorClips(events), [
    {key:'4star-single',startMs:200,endMs:600,muted:false},
    {key:'3star-single',startMs:1100,endMs:1800,muted:true},
  ]);
});

test('desktop MP4 source and unrelated DOM changes', () => {
  const frame = snapshot(1000,false);
  frame.data.node.childNodes[1].attributes = {id:'wishVideo',src:'https://example.invalid/assets/gi/videos/5star.mp4'};
  assert.deepEqual(meteorClips([frame,change(1200,[{id:123,attributes:{class:'hidden'}}]),{timestamp:1600}]),
    [{key:'5star',startMs:0,endMs:600,muted:false}]);
});

function fixture() {
  const recorders = [], downloads = [], calls = [];
  class Recorder extends EventTarget {
    static isTypeSupported(type) { return type.includes('vp8,opus'); }
    constructor(stream, {mimeType}) {
      super();
      this.mimeType = mimeType;
      this.state = 'inactive';
      recorders.push(this);
    }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
    flush() {
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data:new Blob(['frame']) }));
      this.dispatchEvent(new Event('stop'));
    }
  }
  const video = Object.assign(new EventTarget(), {stop(){this.stopped=true;}, getSettings:()=>({displaySurface:'browser'})});
  const audio = { enabled:true, readyState:'live', stop(){this.stopped=true;} };
  const stream = {getVideoTracks:()=>[video], getAudioTracks:()=>[audio], getTracks:()=>[video,audio]};
  const devices = {getDisplayMedia:async opts=>{ calls.push(opts); return stream; }};
  const ctx = {window:{ MediaRecorder:Recorder }, MediaRecorder:Recorder, navigator:{mediaDevices:devices},
    setTimeout,clearTimeout,Blob,confirm:()=>true};
  vm.runInNewContext(captureSource,ctx);
  const button = {classList:{add(){},remove(){}}}, status = {};
  const player = {getReplayer:()=>({on(){},off(){}}), goto(){}, play(){}};
  const capture = ctx.createReplayCapture(button,status,(...args)=>downloads.push(args));
  const start = sessionId => capture.start(player,{sessionId}, {querySelector:()=>null});
  capture.prepare();
  return {capture,button,status,start,stream,video,audio,devices,recorders,downloads,calls};
}

test('missing tab audio cannot silently produce a silent file', async () => {
  const f = fixture();
  f.stream.getAudioTracks = () => [];
  await f.start('a');
  assert.equal(f.calls[0].audio,true);
  assert.equal(f.recorders.length,0);
  assert.match(f.status.textContent,/音轨/);
  assert.ok(f.video.stopped && !f.button.disabled);
});

test('old recorder finishing asynchronously cannot stop or rename the next export', async () => {
  const f = fixture();
  await f.start('first');
  assert.equal(f.recorders[0].mimeType,'video/webm;codecs=vp8,opus');
  f.capture.stop();
  await f.start('second');
  f.recorders[0].flush();
  assert.equal(f.downloads[0][1].sessionId,'first');
  assert.equal(f.recorders[1].state,'recording');
  assert.equal(f.button.textContent,'停止并导出');
  f.capture.stop();
  f.recorders[1].flush();
  assert.equal(f.downloads[1][1].sessionId,'second');
});

test('a late screen picker and a denied request release the UI', async () => {
  const f = fixture();
  const pending = f.start('old');
  f.capture.stop();
  await pending;
  assert.ok(f.video.stopped && f.audio.stopped);
  f.devices.getDisplayMedia = async () => { throw Object.assign(new Error(),{name:'NotAllowedError'}); };
  await f.start('new');
  assert.equal(f.recorders.length,0);
  assert.ok(!f.button.disabled);
  assert.match(f.status.textContent,/取消/);
});

test('FFmpeg places a synthetic sound only inside the visible interval', {
  skip: ['ffmpeg','ffprobe'].some(bin => spawnSync(bin,['-version']).status !== 0),
}, async () => {
  const root = mkdtempSync(join(tmpdir(),'wish-audio-test-'));
  try {
    const sfx = join(root,'assets/gi/sfx');
    mkdirSync(sfx,{recursive:true});
    const output = join(root,'mix.m4a');
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=750:duration=1',join(sfx,'meteor-4star.m4a')]);
    await buildMixedAudioTrack([{timestamp:1000,type:5,data:{tag:'bgm_state',payload:{track:'none'}}}],900,output,
      [{key:'4star',startMs:250,endMs:550},{key:'5star',startMs:600,endMs:850,muted:true}],root);
    const pcm = execFileSync('ffmpeg',['-v','error','-i',output,'-ac','1','-ar','8000','-f','s16le','pipe:1']);
    function peak(ms) {
      let high = 0;
      for (let i=ms*16;i<(ms+80)*16;i+=2) high = Math.max(high,Math.abs(pcm.readInt16LE(i)));
      return high;
    }
    assert.ok(peak(50)<10 && peak(350)>100 && peak(700)<10);
    assert.ok(Math.abs(pcm.length/16-900)<35);
    const mp4 = join(root,'test.mp4');
    const frames = execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=gray:s=320x180:r=10:d=0.9',
      '-vcodec','mjpeg','-f','image2pipe','pipe:1']);
    execFileSync('ffmpeg',['-v','error',...muxArgs(10,output,mp4)],{input:frames});
    const data = JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_streams',mp4]));
    const [video,audio] = data.streams;
    assert.deepEqual([video.codec_name,video.width,video.height,video.nb_frames,audio.codec_name],
      ['h264',320,180,'9','aac']);
    assert.ok(Math.abs(video.duration-audio.duration)<0.04);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('slow Android image loading does not start the exported sound too early', () => {
  const events = [meta(820,360),snapshot(1001),
    change(1100,[{id:8,attributes:{class:'video-overlay','data-meteor-ready':'0'}}]),
    change(2400,[{id:8,attributes:{'data-meteor-ready':'1'}}]),
    change(3200,[{id:8,attributes:{class:'hidden'}}])];
  assert.deepEqual(meteorClips(events),[{key:'4star-single',startMs:1400,endMs:2200,muted:false}]);
});

test('unsupported mobile capture leaves the JSON alternative visible', () => {
  const ctx = {window:{},navigator:{}};
  vm.runInNewContext(captureSource,ctx);
  const button = {}, status = {};
  ctx.createReplayCapture(button,status,()=>{}).prepare();
  assert.ok(button.disabled && !status.hidden);
  assert.match(status.textContent,/JSON/);
});

test('invalid local recording stops before launching Chrome', () => {
  const root = mkdtempSync(join(tmpdir(),'wish-invalid-'));
  try {
    const input = join(root,'fixture.json');
    const args = ['scripts/export-replay-mp4.mjs',input];
    const run = () => spawnSync(process.execPath,args,{encoding:'utf8',cwd:new URL('../',import.meta.url)});
    assert.match(run().stderr,/找不到本地回放文件/);
    writeFileSync(input, JSON.stringify([meta(820,360),{type:5,timestamp:1800}]));
    const result = run();
    assert.equal(result.status,1);
    assert.match(result.stderr,/缺失 DOM 快照/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
