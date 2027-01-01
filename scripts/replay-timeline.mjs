// The first viewport is often just the portrait "rotate your phone" screen.
// Use the size displayed for the longest time; fit other sizes without stretching.
export function outputSize(events) {
  const durations = new Map();
  let previous;
  for (const e of events) {
    const { width, height, source } = e.data || {};
    if (!(e.type === 4 || (e.type === 3 && source === 4))) continue;
    if (![width, height].every(n => Number.isFinite(n) && n > 0)) continue;
    if (previous) previous.total += Math.max(0, e.timestamp - previous.start);
    const key = width + 'x' + height;
    previous = durations.get(key) || { width, height, total: 0 };
    previous.start = e.timestamp;
    durations.set(key, previous);
  }
  if (!previous) return { width: 960, height: 540 };
  previous.total += Math.max(0, events.at(-1).timestamp - previous.start);
  const { width, height } = [...durations.values()].sort((a,b) => b.total - a.total)[0];
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const even = value => Math.max(2, Math.round(value * scale / 2) * 2);
  return { width: even(width), height: even(height) };
}

// rrweb assigns numeric IDs in a full snapshot and reuses them in DOM mutations.
// A snapshot during a pull must not restart the sound or the video.
export function meteorClips(events) {
  const nodes = new Map();
  const clips = [];
  const t0 = events[0].timestamp;
  let active;
  function visit(node) {
    if (!node) return;
    if (['videoOverlay', 'wishVideo', 'meteorImg'].includes(node.attributes?.id)) {
      nodes.set(node.id, { ...node.attributes });
    }
    node.childNodes?.forEach(visit);
  }
  function close(ms) {
    if (active && ms > active.startMs) clips.push({ ...active, endMs: ms });
    active = null;
  }
  for (const { type, data, timestamp } of events) {
    if (type === 2) {
      nodes.clear();
      visit(data.node);
    } else if (type === 3 && data?.source === 0) {
      for (const rm of data.removes || []) nodes.delete(rm.id);
      for (const add of data.adds || []) visit(add.node);
      for (const change of data.attributes || []) {
        const node = nodes.get(change.id);
        if (node) Object.assign(node, change.attributes);
      }
    } else continue;
    const ms = timestamp - t0;
    const visible = [...nodes.values()].filter(n => !String(n.class || '').split(/\s+/).includes('hidden'));
    const overlay = visible.find(n => n.id === 'videoOverlay');
    if (!overlay || overlay['data-meteor-ready'] === '0') { close(ms); continue; }
    const media = visible.find(n => n.id === 'meteorImg') || visible.find(n => n.id === 'wishVideo');
    const src = overlay['data-meteor-key'] || media?.['data-replay-src'] || media?.src || '';
    const key = String(src).match(/(?:^|\/)([345]star-single|[45]star)(?:\.(?:mp4|webp)(?:[?#].*)?)?$/)?.[1];
    if (!key || key === active?.key) continue;
    close(ms);
    active = { key, startMs: ms, muted: overlay['data-meteor-muted'] === '1' };
  }
  close(events.at(-1).timestamp - t0);
  return clips;
}
