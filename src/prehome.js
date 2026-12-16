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
export function dropPreHome() { memo = null; try { kino.storage.remove(KEY); } catch { /* none */ } }

/** 2397 -> "2.397" (es) / "2,397" (en). */
const thousands = (n, sep) => String(Math.max(0, Math.trunc(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, sep);

/** The card on top while the catalog comes in: phase "downloading" (moving bar), "importing" (percent, bar, count) or "failed" (retry banner). */
export function importingCard({ phase, done = 0, total = 0 }) {
  if (phase === "failed") return [{ type: "MaterialBanner", key: "importingFailed", role: "error",
    text: "No se pudo descargar el catálogo.", textEn: "We could not download the catalog.",
    action: { label: "Reintentar", labelEn: "Retry", onTap: "download" } }];
  const importing = phase === "importing";
  const t = Math.max(0, Number(total) || 0), d = Math.min(t, Math.max(0, Number(done) || 0));
  const pct = t ? Math.min(99, Math.floor((d / t) * 100)) : 0;
  const head = importing ? [`Descargando catálogo… ${pct} %`, `Downloading catalog… ${pct} %`] : ["Descargando catálogo…", "Downloading catalog…"];
  return [{ type: "Card", key: "importing", variant: "filled", children: [{ type: "Column", key: "importingIn", padding: 16, gap: 8, children: [
    { type: "Row", key: "importingHead", gap: 8, crossAxisAlignment: "center", children: [
      { type: "Icon", key: "importingIcon", name: "download", color: "primary" },
      { type: "Text", key: "importingText", style: "label", bold: true, flex: 1, text: head[0], textEn: head[1] },
    ] },
    { type: "LinearProgressIndicator", key: "importingBar", ...(importing ? { value: pct / 100 } : {}) },
    ...(importing && t ? [{ type: "Text", key: "importingCount", style: "label",
      text: `${thousands(d, ".")} de ${thousands(t, ".")} títulos`, textEn: `${thousands(d, ",")} of ${thousands(t, ",")} titles` }] : []),
    { type: "Text", key: "importingHint", style: "caption", color: "muted",
      text: "Puedes ir viendo el contenido mientras termina de descargarse.", textEn: "You can start watching while it finishes downloading." },
  ] }] }];
}
