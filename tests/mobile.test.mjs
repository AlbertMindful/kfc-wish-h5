import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
// Exercise the production functions with controllable timers and network responses.
function section(start, end) {
  const offset = html.indexOf(start);
  const limit = html.indexOf(end, offset);
  assert.ok(offset > 0 && limit > offset, start);
  return html.slice(offset, limit);
}
const settle = () => new Promise(resolve => setImmediate(resolve));

function mobile({audio = true, slow = false} = {}) {
  const timers = new Map(), calls = [], actions = [];
  let serial = 0;
  const image = {dataset:{}, classList:{add(){},remove(){}}, removeAttribute(){ delete this.src; }};
  const context = {
    window: audio ? {AudioContext:class {
      decodeAudioData() { return Promise.reject(new Error('decoder unavailable')); }
    }} : {},
    audioCtx:null, muted:false,
    meteorImg:image,videoOverlay:{dataset:{}},
    URL:{createObjectURL:()=> 'blob:test', revokeObjectURL(){}},
    fetch(url) {
      calls.push(url);
      if (slow) return new Promise(()=>{});
      return Promise.resolve({ok:true,blob:()=>new Blob(),arrayBuffer:()=>new ArrayBuffer(0)});
    },
    setTimeout(fn,ms) { timers.set(++serial,{fn,ms}); return serial; },
    clearTimeout(id) { timers.delete(id); },
    playCanvasMeteor() { actions.push('canvas'); }, stopCanvasMeteor(){},
    finishWishVideo() { actions.push('done'); },
  };
  vm.runInNewContext(section('const webAudioBuffers =','function preloadMeteorAudios') +
    section('let videoDoneCb =','function stopCanvasMeteor'),context);
  return {timers,calls,actions,image,context};
}

for (const audio of [true,false]) {
  test('Android animation finishes when audio ' + (audio ? 'decode rejects' : 'is unavailable'),async () => {
    const {timers,actions,image,context} = mobile({audio});
    context.playAnimatedWebpMeteor('4star',4,true,'sound');
    await settle();
    assert.equal(image.src,'blob:test');
    image.onload();
    await settle();
    assert.equal(timers.size,1);
    const [timer] = timers.values();
    assert.equal(timer.ms,6048);
    timer.fn();
    assert.deepEqual(actions,['done']);
  });
}

test('concurrent WebP and audio preloads share one request per URL and can retry',async () => {
  const {context,calls} = mobile();
  const webp = context.fetchMeteorWebpBlob('image');
  assert.equal(context.fetchMeteorWebpBlob('image'),webp);
  const audio = context.preloadWebAudioBuffer('clip');
  assert.equal(context.preloadWebAudioBuffer('clip'),audio);
  await Promise.all([webp,audio]);
  assert.deepEqual(calls,['image','clip']);
  await context.preloadWebAudioBuffer('clip');
  assert.equal(calls.length,3);
});

test('WebP stall falls back once and skip cancels stale work',async () => {
  const {timers,actions,context} = mobile({slow:true});
  context.playAnimatedWebpMeteor('4star',4,true,'sound');
  const [old] = timers.values();
  context.stopWebpMeteor();
  assert.equal(timers.size,0);
  old.fn();
  assert.deepEqual(actions,[]);
  context.playAnimatedWebpMeteor('4star',4,true,'sound');
  const [timeout] = timers.values();
  timeout.fn();
  timeout.fn();
  assert.deepEqual(actions,['canvas']);
});

test('soft keyboard uses the visible viewport and restores the dialog after closing',() => {
  const input = {}, props = {};
  const ctx = {
    innerHeight:360, window:{visualViewport:{height:160,offsetTop:60}},
    document:{activeElement:input,getElementById:()=>input},
    nicknameModal:{style:{setProperty:(key,value)=>props[key]=value},classList:{toggle:(key,on)=>props[key]=on}},
  };
  vm.runInNewContext(section('function fitNicknameDialog()', "nicknameModal.addEventListener('focusin'"),ctx);
  ctx.fitNicknameDialog();
  assert.deepEqual(props,{'--keyboard-height':'160px','--keyboard-top':'60px',compact:true});
  ctx.document.activeElement = null;
  ctx.fitNicknameDialog();
  assert.deepEqual(props,{'--keyboard-height':'360px','--keyboard-top':'0px',compact:false});
});

test('two taps during the asynchronous balance check submit one wish',async () => {
  let requests = 0;
  const ctx = {isPulling:false,skipPending:false,videoDoneCb:null,requestWish:async()=>{ requests++; await settle(); }};
  vm.runInNewContext(section('let wishPending =','async function requestWish'),ctx);
  await Promise.all([ctx.doWish(1),ctx.doWish(10)]);
  assert.equal(requests,1);
  await ctx.doWish(10);
  assert.equal(requests,2);
});

test('background uploads split Chinese text by bytes and fall back if beacon queue is full', () => {
  const events = [1,2].map(timestamp => ({timestamp,detail:'汉'.repeat(10000)}));
  const beacons = [], sent = [];
  const ctx = {Blob, replayState:{buffer:events,chunkIndex:0,sessionId:'test'},
    navigator:{sendBeacon(url,blob){beacons.push(blob.size);return false;}},
    fetch:async (url,{body})=>sent.push(JSON.parse(body))};
  vm.runInNewContext(section('function postReplaySlice','function stopSessionReplay'),ctx);
  ctx.flushReplayBuffer(true);
  assert.equal(beacons.length,2);
  assert.ok(beacons.every(n => n <= 58000));
  assert.deepEqual(sent.map(p=>p.chunkIndex),[0,1]);
});
