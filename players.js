/* Player name, auto save and ranking report.  The name is unique on the server; the browser that registered it keeps a random token (no password).
   Everything here is optional: without a name, or with the server down, the game plays the same and progress stays in this browser. */
const KEY = 'c3d.player';
export const player = () => { try { const p = JSON.parse(localStorage.getItem(KEY)); return p && p.token ? p : null; } catch (e) { return null; } };
const call = async (path, body) => {
  const p = player(), h = {}; if (p) h['X-Token'] = p.token; if (body) h['Content-Type'] = 'application/json';
  return fetch(path, { method: body ? 'POST' : 'GET', headers: h, body: body && JSON.stringify(body), cache: 'no-store', keepalive: !!body, signal: AbortSignal.timeout(6000) });
};
const localSave = () => ({ stage: +(localStorage.getItem('c3d.stage') || 1), diff: localStorage.getItem('c3d.diff') || 'normal', carry: JSON.parse(localStorage.getItem('c3d.carry') || 'null') });
export const pushSave = () => player() ? call('/api/save', localSave()).catch(() => {}) : Promise.resolve();
export const pushScore = (score, deck, diff) => player() ? call('/api/score', { score: Math.max(0, Math.round(score)), deck, diff }).catch(() => {}) : Promise.resolve();

export async function register(name) {
  let r; try { r = await call('/api/player', { name }); } catch (e) { return 'サーバーにつながりません'; }
  if (r.status === 409) return 'その名前は使われています';
  if (r.status === 422) return '2〜12文字(日本語・英数字・_ - .)で入れてください';
  if (r.status === 429) return 'しばらくしてから試してください';
  if (!r.ok) return 'サーバーにつながりません';
  const p = await r.json(); localStorage.setItem(KEY, JSON.stringify(p)); localStorage.setItem('c3d.handle', p.name);
  const reached = +(localStorage.getItem('c3d.stage') || 1);   // records made before the name was chosen go on the board too
  for (const d of ['easy', 'normal', 'hard']) { const b = +(localStorage.getItem('c3d.best.' + d) || 0); if (b) await pushScore(b, reached, d); }
  await pushSave();
  return '';
}

/* The server's save wins only when it is further on than this browser (the browser lost its progress, or was reset elsewhere). */
export async function restoreSave() {
  if (!player()) return false;
  try {
    const r = await call('/api/save'); if (!r.ok) return false;
    const s = (await r.json()).save; if (!s || !(s.stage > +(localStorage.getItem('c3d.stage') || 1))) return false;
    localStorage.setItem('c3d.stage', s.stage); localStorage.setItem('c3d.diff', s.diff); if (s.carry) localStorage.setItem('c3d.carry', JSON.stringify(s.carry));
    return true;
  } catch (e) { return false; }
}
