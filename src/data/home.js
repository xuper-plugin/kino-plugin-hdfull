// What the HDFull home draws (the same HomeData as MegaVideo's): the rows, the newest titles (`fresh`), each card's genre and
// languages and the logo of the hero's candidates. The screen is a pure view: loadHome reads it (TMDB + the catalog), keeps it
// in memory and in kino.storage, readHome gives it back synchronously.
import {
  filtered, catRecentIds, idsToItems, titleCached, langsForIds, ensureGenres, genreRailsFor, animeIds, LISTS, HOME_LISTS, ANIME_LISTS,
} from "../plugin.js";
import { preHome } from "../prehome.js";
import { seenRefs } from "./seen.js";

const KEY = "home2";
const MAX_AGE_MS = 10 * 60 * 1000;
const PARTIAL_AGE_MS = 30 * 1000; // a short copy (rate limit) is read again soon
/** The kept copy's size limit: a value of storageLarge is at most 2 MiB (a text of accents is up to two bytes a character). */
export const limits = { maxChars: 900000 };
const RECENT_N = 12, GENRE_ROWS = 6, GENRE_N = 10, TREND_N = 20, FRESH_N = 20, HERO_N = 5;
const IMG = "https://image.tmdb.org/t/p/w500";
const DAY = 24 * 3600 * 1000;

/** @typedef {{ id: string, title: string, titleEn?: string, ref?: string, items: any[] }} HomeRow */
/** @typedef {{ at: number, seen?: string, cat?: string, partial?: boolean, pre?: boolean, rows: HomeRow[], fresh: any[], genre: Record<string, string>, lang?: Record<string, string>, logo?: Record<string, string> }} HomeData */

let memo = /** @type {HomeData | null} */ (null);

/** The catalog the data was read from: its version and the moment it was imported or updated (the plugin's own markers). */
const catKey = () => JSON.stringify([kino.storage.get("catVersion"), kino.storage.get("catAt")]);
const seenKey = () => seenRefs().join(",");

/** The home data in memory, else the kept copy, else famili's (marked `pre`), else null. Synchronous: the screen calls it. */
export function readHome() {
  if (memo) return memo;
  try {
    const s = kino.storage.get(KEY), d = s && JSON.parse(s);
    if (d && Array.isArray(d.rows) && Array.isArray(d.fresh)) memo = d;
  } catch { /* unreadable copy: none */ }
  return memo || preHome();
}

/** The card of the data (rows and fresh) with this ref ("m:<id>" / "s:<id>"), or null. */
export function preItem(ref) {
  const d = readHome();
  if (!d || !/^[ms]:[^:]+$/.test(String(ref || ""))) return null;
  return [...d.rows.flatMap((r) => r.items || []), ...d.fresh].find((c) => c && c.ref === ref) || null;
}

/** The data has to be read again: none, famili's once the catalog is in, a copy too old, a trimmed one, or the catalog or the history moved. */
export function homeStale() {
  const d = readHome();
  if (!d) return true;
  if (d.pre) return !!kino.storage.get("catVersion"); // famili's Home stays while the catalog imports
  return Date.now() - Number(d.at) > MAX_AGE_MS || d.cat !== catKey() || (d.seen || "") !== seenKey() || (d.partial === true && Date.now() - Number(d.at) > PARTIAL_AGE_MS);
}

const mix = (a, b) => { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) { if (i < a.length) o.push(a[i]); if (i < b.length) o.push(b[i]); } return o; };

/** A TMDB logo URL for a card (the first logo, kept 14 days), "" when it has none, null when the lookup failed. */
async function logoFor(c) {
  const key = "logo2:" + c.id;
  try { const hit = kino.storage.get(key); if (hit !== null && hit !== undefined) return hit; } catch { /* no cache */ }
  let url = "";
  try {
    const r = await kino.tmdb(`/${c.kind === "series" ? "tv" : "movie"}/${c.ids.tmdb}/images`, { include_image_language: "es,en,null" });
    const l = (r.logos || []).find((x) => x && /\.png$/i.test(x.file_path || "")); // Kino draws no SVG: PNG logos only
    url = l ? IMG + l.file_path : "";
  } catch { return null; }
  try { kino.storage.set(key, url, { ttlMs: 14 * DAY }); } catch { /* no cache */ }
  return url;
}

/**
 * Reads the rows from TMDB and the catalog, keeps them and returns them. Throws when the trending lists fail (the screen offers a
 * retry). Kino lets ~20 TMDB calls through per 10 s, so it loads in priority order (seen, Tendencias, hero logos, recent, popular,
 * anime, genres), takes the cards the previous copy already has, and marks the copy `partial` when something came back short.
 */
export async function loadHome() {
  await ensureGenres().catch(() => {});
  const prev = readHome();
  const known = new Map(prev ? [...prev.rows.flatMap((r) => r.items || []), ...prev.fresh].map((c) => [c.ref, c]) : []);
  let partial = false;
  /** The cards of [refs] in order: the known ones are not asked for again; a title that did not come marks the copy partial. */
  const cardsFor = async (refs, tv) => {
    const miss = refs.filter((r) => !known.has(r));
    const got = new Map((miss.length ? await idsToItems(miss, tv).catch(() => []) : []).map((c) => [c.ref, c]));
    const out = refs.map((r) => known.get(r) || got.get(r)).filter(Boolean);
    // short for a lookup that may still come in (not cached: rate limit / network); a poster-less or unknown title is settled
    if (refs.some((r) => !(known.has(r) || got.has(r)) && !titleCached(r.slice(2), tv))) partial = true;
    return out;
  };
  const soft = (p) => p.catch(() => { partial = true; return []; });
  const list = (id) => filtered(LISTS[id].path, {}, 1, !!LISTS[id].tv, 1).then((r) => r.items);

  const refs = seenRefs();
  const seenCards = new Map();
  for (const tv of [false, true]) for (const c of await cardsFor(refs.filter((r) => r[0] === (tv ? "s" : "m")), tv)) seenCards.set(c.ref, c);
  const [tm, ts] = await Promise.all([list("trending"), list("trendingTv")]); // fatal
  const home1 = mix(tm, ts).slice(0, TREND_N);
  const logo = {};
  for (const c of home1.slice(0, HERO_N)) { const u = await logoFor(c); if (u === null) partial = true; else if (u) logo[c.id] = u; }
  const recM = await cardsFor(catRecentIds("movies").slice(0, RECENT_N), false);
  const recS = await cardsFor(catRecentIds("series").slice(0, RECENT_N), true);
  const [pm, ps] = await Promise.all([soft(list("popular")), soft(list("popularTv"))]);
  const animeKeys = Object.keys(ANIME_LISTS);
  const an = await Promise.all(animeKeys.map((k) => soft(filtered(ANIME_LISTS[k].path, ANIME_LISTS[k].params(), 1, ANIME_LISTS[k].tv, 1).then((r) => r.items))));
  const anime = Object.fromEntries(animeKeys.map((k, i) => [k, an[i]]));
  const genres = [];
  for (const k of ["m", "s"]) for (const g of genreRailsFor(k === "s").slice(0, GENRE_ROWS)) genres.push({ k, name: g.name, items: await cardsFor(g.ids.slice(0, GENRE_N), k === "s") });

  const T = (id, title, titleEn, ref, items) => ({ id, title, titleEn, ...(ref ? { ref } : {}), items });
  const hdAnime = animeIds().length ? "browse:hdgenre:" + encodeURIComponent("Anime") : "browse:anime";
  const rows = [
    T("seen", "Seguir viendo", "Continue watching", null, refs.map((r) => seenCards.get(r)).filter(Boolean)),
    T("home.1", "Tendencias", "Trending", "browse:trending", home1),
    T("recent", "Recién agregadas a HDFull", "Recently added to HDFull", "browse:recent", recM),
    T("recentTv", "Series recién agregadas", "Recently added series", "browse:recentTv", recS),
    T("pop.m", "Populares", "Popular", "browse:popular", pm),
    T("pop.s", "Series populares", "Popular series", "browse:popularTv", ps),
    T("cat.1.airing", "Anime en emisión", "Airing anime", "browse:animeAiring", anime.animeAiring),
    T("cat.1.top", "Anime", "Anime", hdAnime, anime.anime),
    T("cat.1.movies", "Películas de anime", "Anime movies", "browse:animeMovies", anime.animeMovies),
    T("home.2", "Películas en tendencia", "Trending movies", "browse:trending", tm),
    T("home.3", "Series en tendencia", "Trending series", "browse:trendingTv", ts),
    ...genres.map((g) => T(`sec.${g.k}.genre.${g.name}`, g.name, g.name, "browse:hdgenre:" + encodeURIComponent(g.name), g.items)),
  ].filter((r) => r.items.length);
  if (!rows.length) throw kino.error("unavailable", "the home has no rows");

  // fresh: the newest of recent + recentTv, alternating
  const fresh = mix(recM, recS).slice(0, FRESH_N);
  const all = [...rows.flatMap((r) => r.items), ...fresh];
  const byRef = new Map(all.map((c) => [c.ref, c]));
  // genre: the first HDFull genre of each card; anime (its rows, or in HDFull's anime genre) is "anime"
  const genre = {};
  let map = {};
  try { map = JSON.parse(kino.storage.get("catGenres") || "{}"); } catch { /* none */ }
  for (const name of Object.keys(map)) for (const id of String(map[name]).split(",")) { const c = byRef.get(id); if (c && !genre[c.id]) genre[c.id] = name; }
  const isAnime = new Set([...animeIds(), ...Object.values(anime).flat().map((c) => c.ref)]);
  for (const c of all) if (isAnime.has(c.ref)) genre[c.id] = "anime";
  // lang: letters of the catalog's codes
  const lang = {};
  const refList = [...byRef.keys()];
  for (let i = 0; i < refList.length; i += 200) {
    const langs = await langsForIds(refList.slice(i, i + 200)).catch(() => ({}));
    for (const [ref, set] of Object.entries(langs)) if (set.size) lang[byRef.get(ref).id] = [...set].join("");
  }
  /** @type {HomeData} */
  const data = { at: Date.now(), seen: seenKey(), cat: catKey(), ...(partial ? { partial: true } : {}), rows, fresh, genre, lang, logo };
  keep(data);
  return data;
}

/** [data] in memory and as the kept copy (over the limit: the genre rows go first, then all but six rows; `partial` says so). */
function keep(data) {
  memo = data;
  try {
    let text = JSON.stringify(data);
    if (text.length > limits.maxChars) text = JSON.stringify(trimmed(data, data.rows.filter((r) => !/^sec[.]/.test(r.id))));
    if (text.length > limits.maxChars) text = JSON.stringify(trimmed(data, data.rows.filter((r) => !/^sec[.]/.test(r.id)).slice(0, 6)));
    if (text.length <= limits.maxChars) kino.storage.set(KEY, text);
  } catch { /* no storage: the copy in memory is all there is */ }
}

function trimmed(data, rows) {
  const ids = new Set([...rows.flatMap((r) => r.items), ...data.fresh].map((c) => c.id));
  const cut = (m) => Object.fromEntries(Object.entries(m || {}).filter(([id]) => ids.has(id)));
  return { ...data, rows, partial: true, genre: cut(data.genre), lang: cut(data.lang), logo: cut(data.logo) };
}

/** Forgets what is in memory (tests start from a clean sandbox). */
export function resetHome() { memo = null; }
