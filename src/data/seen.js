// "Seguir viendo": the titles the person played, newest first, from the plugin's own history (no library permission).
const KEY = "seen2";
export const SEEN_MAX = 40;

/** The refs ("m:<id>" / "s:<id>"), newest first. */
export function seenRefs() {
  try { const l = JSON.parse(kino.storage.get(KEY) || "[]"); return Array.isArray(l) ? l.filter((r) => typeof r === "string").slice(0, SEEN_MAX) : []; } catch { return []; }
}

/** A title ref goes first; an episode ref "e:<tv>:S:E" notes its series. Anything else is ignored. */
export function noteSeen(ref) {
  const m = /^(?:([ms]):([^:]+)|e:([^:]+):\d+:\d+)$/.exec(String(ref || ""));
  if (!m) return;
  const r = m[1] ? `${m[1]}:${m[2]}` : `s:${m[3]}`;
  try { kino.storage.set(KEY, JSON.stringify([r, ...seenRefs().filter((x) => x !== r)].slice(0, SEEN_MAX))); } catch { /* storage refused: the row just misses it */ }
}
