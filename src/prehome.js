// famili's Home (home-screen.json.gz in the `catalog` release, v2: tabs.home is the HomeData, tabs.movies / series the std rows), kept while the catalog imports.
export const PRE_URL = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/home-screen.json.gz";
export const PRE_TIMEOUT_MS = 8000;
const KEY = "preHome", MAX_CHARS = 900000;
let memo = null;

const valid = (d) => !!d && d.v === 2 && !!d.tabs && !!d.tabs.home && Array.isArray(d.tabs.home.rows) && d.tabs.home.rows.length > 0;

function read() {
  if (memo) return memo;
  try { const s = kino.storage.get(KEY); const d = s && JSON.parse(s); if (valid(d)) { d.tabs.home.pre = true; memo = d; } } catch { /* unreadable copy: none */ }
  return memo;
}

/** True when a valid copy is kept (this one or the one there was). */
export async function fetchPreHome() {
  if (read()) return true;
  try {
    const r = await kino.fetch(PRE_URL, { timeoutMs: PRE_TIMEOUT_MS });
    if (!r.ok) return false;
    const d = JSON.parse(kino.crypto.gunzip(r.base64()));
    if (!valid(d)) return false;
    const text = JSON.stringify(d);
    if (text.length > MAX_CHARS) return false;
    d.tabs.home.pre = true;
    memo = d;
    try { kino.storage.set(KEY, text); } catch { /* no storage: memory only */ }
    return true;
  } catch { return false; }
}

export const preRows = (tab) => { const d = read(); const t = d && d.tabs[tab]; return t && Array.isArray(t.rows) && t.rows.length ? t.rows : null; };
/** famili's HomeData (marked `pre`), or null: what readHome gives while there is no data of its own. */
export const preHome = () => { const d = read(); return d ? d.tabs.home : null; };
export const hasPreHome = () => !!read();
/** Removes a kept copy that is not a valid v2 one (a 0.8.x copy). */
export function dropInvalidPreHome() { if (!read()) try { kino.storage.remove(KEY); } catch { /* none */ } }
export function dropPreHome() { memo = null; try { kino.storage.remove(KEY); } catch { /* none */ } }
