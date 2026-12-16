// The Cine sections: Películas / Series (a kind) and a category (Anime) are the home's hero and rows over the part of the data that section is about; Seguir viendo is a grid. They are pure
// views of HomeData (src/data/home.js loads it by an event) and `sectionTree` keeps the last tree of each section.
import { caps } from "./caps.js";
import { shell, sp } from "./shell.js";
import { homeView, sectionRoot, importingRows } from "./home.js";
import { tvHomeView } from "./tv.js";

export const MIN_ROW = 3; // a filtered row with fewer titles is left out (the history and the curated rows may be shorter)
const KIND = { "kind.m": ["m", "movie"], "kind.s": ["s", "series"] };
const CAT_RE = /^cat\.(1)$/;
const twin = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });

/** The rows of the data whose id is `prefix` + something, each renamed to its tail (`sec.m.genre.15` -> `genre.15`: `as` + the tail). */
const tails = (data, prefix, as) => data.rows.filter((r) => r.id.startsWith(prefix) && r.items.length).map((r) => ({ ...r, id: as + r.id.slice(prefix.length) }));

/**
 * What a section draws, in the shape of the home's data: a kind keeps the rows' titles of that kind (rows with fewer than
 * MIN_ROW left go, but the history and the curated rows stay) and has its own genre rows; Anime has the anime-marked titles
 * of the plain rows (and its history) and the newest of them as the hero. `null` while there is no data, or for a key that is no section.
 */
export function sectionData(data, key) {
  if (!data || !Array.isArray(data.rows)) return null;
  if (key === "home") return data;
  const k = KIND[key];
  if (k) {
    // a row of both kinds keeps the titles of this one (and needs MIN_ROW of them, the history and the curated rows one); a row that
    // was this kind's alone stays as it is
    const own = data.rows.filter((r) => !r.id.startsWith("sec.")).map((r) => ({ ...r, was: r.items.length, items: r.items.filter((c) => c.kind === k[1]) }))
      .filter((r) => r.items.length > 0 && (r.items.length === r.was || r.items.length >= (/^(seen|home[.])/.test(r.id) ? 1 : MIN_ROW))).map(({ was, ...r }) => r);
    return { ...data, rows: [...own, ...tails(data, "sec." + k[0] + ".genre.", "genre.")], fresh: data.fresh.filter((c) => c.kind === k[1]) };
  }
  const m = CAT_RE.exec(key);
  if (!m) return null;
  // Anime: the titles the data marks "anime" (data.genre[id]), in the plain rows (not the curated home.* nor the sec.* genre rows);
  // the newest of them with a backdrop are the hero
  const isAnime = (c) => !!(data.genre && data.genre[c.id] === "anime");
  const rows = data.rows.filter((r) => r.id === "seen" || !/^(home|sec)\./.test(r.id)).map((r) => ({ ...r, items: r.items.filter(isAnime) })).filter((r) => r.items.length);
  const pics = [...rows.filter((r) => r.id !== "seen").flatMap((r) => r.items), ...data.fresh.filter(isAnime)].filter((c) => c.backdrop);
  return { ...data, rows, fresh: pics.filter((c, i) => pics.findIndex((x) => x.id === c.id) === i), noMoods: true };
}

const emptyView = (ctx, section) => shell(ctx, { section, root: sectionRoot(ctx && ctx.state, section), body: { type: "Column", key: "sectionEmpty", flex: 1, mainAxisAlignment: "center", crossAxisAlignment: "center", padding: 24, gap: 8, children: [
  { type: "Text", key: "sectionEmptyText", style: "h5", textAlign: "center", ...twin("Todavía no hay títulos aquí.", "No titles here yet.") },
  // the hint only while the catalog is coming in
  ...(ctx && ctx.state && (ctx.state.importing || ctx.state.downloading || ctx.state.updating)
    ? [{ type: "Text", key: "sectionEmptyHint", style: "caption", color: "muted", textAlign: "center", ...twin("Vuelve cuando termine de importarse el catálogo.", "Come back when the catalog has finished importing.") }] : [])] } });

/** The screen of a kind or category section ("kind.m", "kind.s", "cat.1") from [data]; the loading view while there is none. */
export function sectionView(ctx, data, key) {
  const d = sectionData(data, key);
  const kind = KIND[key] ? KIND[key][0] : undefined;
  const view = ctx && ctx.device === "tv" ? tvHomeView : homeView;
  if (data && d && !d.rows.length && !d.fresh.length) return emptyView(ctx, key);
  return view(ctx, d, { section: key, kind });
}

/** Seguir viendo: the history as a grid (a series' card says its episode). */
export function seenView(ctx, data) {
  const c = caps(ctx);
  const state = (ctx && ctx.state) || {};
  const row = data && Array.isArray(data.rows) ? data.rows.find((r) => r.id === "sec.seen") || data.rows.find((r) => r.id === "seen") : null;
  const items = row ? row.items : [];
  const tv = ctx && ctx.device === "tv";
  const heading = { type: "Text", key: "seenTitle", style: "h4", bold: true, ...twin("Seguir viendo", "Continue watching") };
  const side = { top: 0, bottom: 0, start: sp(16 + c.insets.left), end: sp(16 + c.insets.right) };
  const content = !data ? [{ type: "Skeleton", key: "seenSkeleton", shape: "block", height: 160 }]
    : !items.length ? [{ type: "Text", key: "seenEmpty", color: "muted", ...twin("Aún no has visto nada. Lo que reproduzcas aparece aquí.", "You have not watched anything yet. What you play shows up here.") }]
      : [{ type: "titleGrid", key: "seenGrid", items, columns: tv ? 6 : 3, flex: 1, done: true }];
  const body = { type: "Column", key: "seenPage", flex: 1, gap: 12, padding: side, children: [...importingRows(state), heading, ...content] };
  return shell(ctx, { section: "seen", body, root: sectionRoot(state, "seen", !data && state.homeFailed !== true) });
}

// ---- the tree cache ----

const CACHE_MAX = 24;
const cache = new Map();
/** What the tree of [data] depends on: the load (at), the catalog (cat), the curated rows (cur), the history (seenAt) and the hidden titles. */
export const dataVersion = (data) => (data ? JSON.stringify([data.at, data.cat, data.cur, data.seenAt, data.hidden]) : "none");
const cacheKey = (ctx, section, data) => JSON.stringify([section, (ctx && ctx.device) || "phone", caps(ctx), dataVersion(data)]);
/** Forgets the kept trees (tests start clean). */
export const clearTreeCache = () => cache.clear();

/**
 * The tree of [section] ("home", "kind.m", "kind.s", "cat.1", "seen") for [ctx] from [data], kept per
 * (section, device, caps, data version): a revisit with the same data is the same object. A tree that depends on the state
 * (the load timer, the import line, no data yet) is built each time.
 */
export function sectionTree(ctx, data, section) {
  if (section !== "home" && section !== "seen" && !KIND[section] && !CAT_RE.test(section)) section = "home";
  const build = () => (section === "home" ? ((ctx && ctx.device) === "tv" ? tvHomeView(ctx, data) : homeView(ctx, data))
    : section === "seen" ? seenView(ctx, data) : sectionView(ctx, data, section));
  const state = (ctx && ctx.state) || {};
  if (!data || state.homeLoad || state.importing || state.updating || state.importFailed || state.homeFailed) return build();
  const key = cacheKey(ctx, section, data);
  const hit = cache.get(key);
  if (hit) return hit;
  const tree = build();
  cache.set(key, tree);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return tree;
}
