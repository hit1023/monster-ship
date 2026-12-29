// Play clips: V records this tab (picture, HUD and sound), C saves the last 30 seconds as an MP4 (H.264 + AAC) for posting.
// Encoded chunks are kept in memory only, older ones are dropped, and nothing is uploaded.
const KEEP = 30e6;          // microseconds
const KEY_EVERY = 2e6;

export const canClip = () => !!(window.VideoEncoder && window.AudioEncoder && window.MediaStreamTrackProcessor && navigator.mediaDevices?.getDisplayMedia);

/* ---------- MP4 ---------- */
const u8 = (...n) => new Uint8Array(n);
const u16 = n => u8(n >> 8 & 255, n & 255);
const u32 = n => u8(n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255);
const str = s => new TextEncoder().encode(s);
const zero = n => new Uint8Array(n);
function cat(list) {
  const out = new Uint8Array(list.reduce((n, a) => n + a.length, 0)); let o = 0;
  for (const a of list) { out.set(a, o); o += a.length; }
  return out;
}
const box = (type, ...parts) => { const body = cat(parts); return cat([u32(body.length + 8), str(type), body]); };
const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
const matrix = cat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);
const desc = (tag, ...parts) => { const body = cat(parts); return cat([u8(tag, body.length), body]); };

function stts(durs) {
  const runs = [];
  for (const d of durs) { const r = runs[runs.length - 1]; if (r && r[1] === d) r[0]++; else runs.push([1, d]); }
  return full('stts', 0, u32(runs.length), ...runs.map(([n, d]) => cat([u32(n), u32(d)])));
}

function trak(t, id, offset) {
  const video = t.kind === 'video', total = t.durs.reduce((a, b) => a + b, 0);
  const entry = video
    ? box('avc1', zero(6), u16(1), zero(16), u16(t.width), u16(t.height), u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32), u16(24), u16(0xffff), box('avcC', t.config))
    : box('mp4a', zero(6), u16(1), zero(8), u16(t.channels), u16(16), u32(0), u16(t.rate), u16(0),
      full('esds', 0, desc(3, u16(id), u8(0), desc(4, u8(0x40, 0x15), zero(3), u32(160000), u32(160000), desc(5, t.config)), desc(6, u8(2)))));
  const stbl = box('stbl',
    full('stsd', 0, u32(1), entry),
    stts(t.durs),
    ...(video ? [full('stss', 0, u32(t.keys.length), ...t.keys.map(u32))] : []),
    full('stsc', 0, u32(1), u32(1), u32(t.samples.length), u32(1)),
    full('stsz', 0, u32(0), u32(t.samples.length), ...t.samples.map(s => u32(s.length))),
    full('stco', 0, u32(1), u32(offset)));
  return box('trak',
    full('tkhd', 3, u32(0), u32(0), u32(id), u32(0), u32(Math.round(total / t.scale * 1000)), zero(8), u16(0), u16(0), u16(video ? 0 : 0x100), u16(0), matrix, u32(video ? t.width * 65536 : 0), u32(video ? t.height * 65536 : 0)),
    box('mdia',
      full('mdhd', 0, u32(0), u32(0), u32(t.scale), u32(total), u16(0x55c4), u16(0)),
      full('hdlr', 0, u32(0), str(video ? 'vide' : 'soun'), zero(12), str('clip\0')),
      box('minf',
        video ? full('vmhd', 1, zero(8)) : full('smhd', 0, zero(4)),
        box('dinf', full('dref', 0, u32(1), full('url ', 1))),
        stbl)));
}

function mp4(tracks) {
  const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
  const sizes = tracks.map(t => t.samples.reduce((n, s) => n + s.length, 0));
  const length = Math.max(...tracks.map(t => t.durs.reduce((a, b) => a + b, 0) / t.scale));
  const moov = start => {
    let at = start;
    return box('moov',
      full('mvhd', 0, u32(0), u32(0), u32(1000), u32(Math.round(length * 1000)), u32(0x10000), u16(0x100), zero(10), matrix, zero(24), u32(tracks.length + 1)),
      ...tracks.map((t, i) => { const b = trak(t, i + 1, at); at += sizes[i]; return b; }));
  };
  const head = moov(ftyp.length + moov(0).length + 8);
  return new Blob([ftyp, head, u32(sizes.reduce((a, b) => a + b, 0) + 8), str('mdat'), ...tracks.flatMap(t => t.samples)], { type: 'video/mp4' });
}

/* ---------- recorder ---------- */
let rec = null;
export const recording = () => !!rec;

export async function startClip({ stream, onStop } = {}) {
  if (rec) return rec;
  stream = stream || await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 60, width: { max: 1920 }, height: { max: 1080 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    preferCurrentTab: true, selfBrowserSurface: 'include'
  });
  const r = rec = { stream, video: [], audio: [], vCfg: null, aCfg: null, vEnc: null, aEnc: null, readers: [], onStop, sound: false, error: null };
  const vTrack = stream.getVideoTracks()[0], aTrack = stream.getAudioTracks()[0];
  vTrack.addEventListener('ended', stopClip);

  const pump = async (track, each) => {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader(); r.readers.push(reader);
    let base = null;
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }));
      if (done || rec !== r) { value?.close(); break; }
      if (base === null) base = performance.now() * 1000 - value.timestamp;   // put both tracks on the same clock
      try { each(value, value.timestamp + base); } catch (e) { r.error = e; console.warn('clip', e); }
      value.close();
    }
  };
  const fail = e => { r.error = e; console.warn('clip encoder', e); };

  let size = '', lastKey = -Infinity; const vTimes = new Map();
  pump(vTrack, (frame, ts) => {
    const w = frame.displayWidth & ~1, h = frame.displayHeight & ~1;
    if (w < 2 || h < 2) return;
    if (size !== w + 'x' + h) {                    // first frame, or the window changed size: one clip cannot hold two sizes
      size = w + 'x' + h;
      try { r.vEnc?.close(); } catch (e) {}
      r.video = []; r.vCfg = null; lastKey = -Infinity; vTimes.clear();
      const enc = r.vEnc = new VideoEncoder({
        error: fail,
        output: (chunk, meta) => {
          if (enc !== r.vEnc) return;
          if (meta?.decoderConfig?.description) r.vCfg = { config: new Uint8Array(meta.decoderConfig.description.slice(0)), width: w, height: h };
          const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
          r.video.push({ data, ts: vTimes.get(chunk.timestamp) ?? chunk.timestamp, key: chunk.type === 'key' }); vTimes.delete(chunk.timestamp);
          prune(r);
        }
      });
      enc.configure({ codec: 'avc1.640034', width: w, height: h, bitrate: 8e6, framerate: 60, latencyMode: 'realtime', avc: { format: 'avc' } });
    }
    if (r.vEnc.encodeQueueSize > 4) return;        // a busy machine drops clip frames, never game frames
    const keyFrame = ts - lastKey >= KEY_EVERY; if (keyFrame) lastKey = ts;
    vTimes.set(frame.timestamp, ts);
    r.vEnc.encode(frame, { keyFrame });
  });

  if (aTrack) {
    r.sound = true;
    let shift = 0;
    pump(aTrack, (data, ts) => {
      if (!r.aEnc) {
        const rate = data.sampleRate, channels = data.numberOfChannels;
        shift = ts - data.timestamp;
        r.aEnc = new AudioEncoder({
          error: fail,
          output: (chunk, meta) => {
            const d = meta?.decoderConfig;
            if (d?.description) r.aCfg = { config: new Uint8Array(d.description.slice(0)), rate, channels };
            const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes);
            r.audio.push({ data: bytes, ts: chunk.timestamp + shift });
          }
        });
        r.aEnc.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: channels, bitrate: 160000 });
      }
      r.aEnc.encode(data);
    });
  }
  return r;
}

// keep from the newest key frame that is at least 30 s old
function prune(r) {
  const cut = performance.now() * 1000 - KEEP - 1e6;
  let from = 0;
  for (let i = 0; i < r.video.length && r.video[i].ts <= cut; i++) if (r.video[i].key) from = i;
  if (from) r.video.splice(0, from);
  if (r.video.length) { let n = 0; while (n < r.audio.length && r.audio[n].ts < r.video[0].ts) n++; if (n) r.audio.splice(0, n); }
}

// the last 30 s, or the stretch between two moments (microseconds on the page clock); it starts on the key frame before
export function clipBlob(start, stop) {
  const r = rec; if (!r || !r.vCfg || !r.video.length) return null;
  let end = Math.max(r.video[r.video.length - 1].ts + 16667, r.audio.length ? r.audio[r.audio.length - 1].ts : 0);
  if (stop) end = Math.min(end, stop);
  start = start || end - KEEP;
  let from = 0;
  for (let i = 0; i < r.video.length; i++) if (r.video[i].key && r.video[i].ts <= start) from = i;
  while (from < r.video.length && !r.video[from].key) from++;
  const video = r.video.slice(from).filter(c => c.ts < end); if (!video.length) return null;
  const t0 = video[0].ts, at = ts => Math.round((ts - t0) * 0.09);   // 90 kHz
  const tracks = [{
    kind: 'video', scale: 90000, ...r.vCfg,
    samples: video.map(c => c.data),
    durs: video.map((c, i) => Math.max(1, at(i + 1 < video.length ? video[i + 1].ts : end) - at(c.ts))),
    keys: video.flatMap((c, i) => c.key ? [i + 1] : [])
  }];
  const audio = r.audio.filter(c => c.ts >= t0 && c.ts < end);
  if (r.aCfg && audio.length) tracks.push({ kind: 'audio', scale: r.aCfg.rate, ...r.aCfg, samples: audio.map(c => c.data), durs: audio.map(() => 1024) });
  return mp4(tracks);
}

export function stopClip() {
  const r = rec; if (!r) return;
  rec = null;
  for (const x of r.readers) x.cancel().catch(() => {});
  for (const t of r.stream.getTracks()) t.stop();
  for (const e of [r.vEnc, r.aEnc]) try { e?.close(); } catch (err) {}
  r.onStop?.();
}

/* ---------- best shot ---------- */
// The liveliest few seconds of a deck, chosen by these points: a kill 10, a drum going off 15, a boss 80, and a kill made
// on 25 health or less 15 more. The best 8 s total wins, and the clip around it (about 11 s) is kept until the deck ends.
export function bestShot() {
  let last = null, events = [], best = 0, peak = 0, blob = null;
  const reset = () => { events = []; best = 0; peak = 0; blob = null; };
  const cut = () => { if (!peak) return; blob = clipBlob((peak - 8500) * 1000, (peak + 2500) * 1000) || blob; peak = 0; };
  return {
    reset, cut,
    get blob() { return blob; },
    get score() { return best; },
    sample(s, now = performance.now()) {
      if (last && (s.kills < last.kills || (last.state === 'over' && s.state === 'play'))) { reset(); last = null; }   // a new try
      if (last) {
        const kills = s.kills - last.kills;
        const points = kills * (s.hp > 0 && s.hp <= 25 ? 25 : 10) + Math.max(0, s.barrels - last.barrels) * 15 + s.big.filter((d, i) => d && !last.big[i]).length * 80;
        if (points > 0 && recording()) events.push({ t: now, points });
      }
      last = s;
      events = events.filter(e => now - e.t <= 8000);
      const sum = events.reduce((n, e) => n + e.points, 0);
      if (sum > best && sum >= 40) { best = sum; peak = now; }
      if (peak && now - peak >= 2500) cut();       // 2.5 s later, so the aftermath is in it
    }
  };
}

/* ---------- keys and on-screen marks ---------- */
export function installClipper(probe) {
  if (!canClip()) return;                          // Chrome and Edge on a computer
  const mark = document.createElement('div'), note = document.createElement('div');
  mark.style.cssText = 'position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:10;display:none;pointer-events:none;font:700 11px/1 monospace;letter-spacing:.12em;color:#ff5a4a;text-shadow:0 0 4px #000;opacity:.75';
  note.style.cssText = 'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);z-index:30;display:none;pointer-events:none;padding:8px 16px;background:rgba(0,0,0,.75);border:1px solid #ff5a4a;font:700 13px/1.4 monospace;letter-spacing:.08em;color:#fff;white-space:nowrap';
  mark.textContent = '● REC  C: SAVE 30s';
  document.body.append(mark, note);
  let hide = 0;
  const say = text => { note.textContent = text; note.style.display = 'block'; clearTimeout(hide); hide = setTimeout(() => note.style.display = 'none', 2600); };
  const download = (blob, tag) => {
    const a = document.createElement('a'), d = new Date(), p = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(blob);
    a.download = `monster-ship-${tag}${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.mp4`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    say('CLIP SAVED TO DOWNLOADS');
  };
  const shot = bestShot();
  document.getElementById('bCard')?.insertAdjacentHTML('afterend', '<button id="bShot" style="display:none;margin:8px auto 0;font-size:16px;padding:6px 20px 5px">SAVE BEST SHOT</button>');
  const button = document.getElementById('bShot');
  if (button) button.onclick = () => { if (shot.blob) download(shot.blob, 'best-'); };
  if (probe) setInterval(() => {
    const s = probe(); shot.sample(s);
    if (button) button.style.display = s.state === 'over' && s.win && shot.blob ? 'block' : 'none';
  }, 200);
  let busy = false;
  async function toggle() {
    if (busy) return;
    if (recording()) { shot.cut(); stopClip(); say('RECORDING OFF'); return; }
    busy = true;
    try {
      const r = await startClip({ onStop: () => mark.style.display = 'none' });
      mark.style.display = 'block';
      say(r.sound ? 'RECORDING  //  C: SAVE LAST 30s  //  V: STOP' : 'RECORDING WITHOUT SOUND  //  V TWICE AND SHARE TAB AUDIO');
    } catch (e) { stopClip(); say('RECORDING NOT ALLOWED'); }
    busy = false;
  }
  function save() {
    if (!recording()) { say('PRESS V TO START RECORDING FIRST'); return; }
    const blob = clipBlob(); if (!blob) { say('NOTHING TO SAVE YET'); return; }
    download(blob, '');
  }
  addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
    if (e.code === 'KeyV') toggle(); else if (e.code === 'KeyC') save();
  });
  installClipper.shot = shot;
  const keys = document.querySelector('#start .keys');
  keys?.insertAdjacentHTML('beforeend', '<kbd>V</kbd><span>record</span><kbd>C</kbd><span>save clip</span>');
}
