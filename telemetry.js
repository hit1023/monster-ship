// Anonymous play stats. Sends one small event at the start and at the end of a run. Never throws, never blocks play.
// Stored: a random id kept in this browser, stage, difficulty, time, kills, and where the run ended. No IP, no personal data.
const KEY = 'c3d.pid';
function pid() {
  try {
    let v = localStorage.getItem(KEY);
    if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, '').slice(0, 24); localStorage.setItem(KEY, v); }
    return v;
  } catch (e) { return 'anon'; }
}
export function track(ev, d) {
  if (/custom/.test(location.hash)) return;   // maps from the editor are not counted in the stats
  try {
    const body = JSON.stringify(Object.assign({ pid: pid(), ev }, d));
    if (navigator.sendBeacon && navigator.sendBeacon('api/log', new Blob([body], { type: 'text/plain' }))) return;
    fetch('api/log', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
  } catch (e) {}
}
