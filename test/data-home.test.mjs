// HDFull's HomeData (src/data/home.js): the rows, genre / lang / logo maps and staleness, from a catalog + TMDB fixture.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const N = 14;
const ids = Array.from({ length: N }, (_, i) => i + 1);
const catalog = {
  version: "t1",
  movies: ids.map((n) => `${n}:${n === 1 ? "LAAA,SAAA" : n === 2 ? "EAAA" : "AAA"}${n}`).join("\n"),
  series: ids.map((n) => `${n}:1.1=${n === 1 ? "LBBB" : "BBB"}${n}`).join("\n"),
};
const genres = { Drama: [...ids.slice(0, 8).map((n) => `m:${n}`), ...ids.slice(0, 8).map((n) => `s:${n}`)].join(","), Anime: "m:5,s:5" };
const fetchImpl = async (url) => {
  const u = String(url);
  const body = u === BASE + "catalog.json" ? catalog : u === BASE + "genres.json" ? { genres } : null;
  return body ? new Response(JSON.stringify(body)) : new Response("nope", { status: 404 });
};
const item = (id, tv) => ({ id, ...(tv ? { name: "S" + id, first_air_date: "2024-01-01" } : { title: "M" + id, release_date: "2024-01-01" }), poster_path: id === ctl.noPoster ? null : "/p" + id + ".jpg", backdrop_path: "/b.jpg" });
const list = (tv) => ({ results: ids.map((id) => item(id, tv)), total_pages: 1 });
// calls: every TMDB answer; images: logo lookups; failAfter: answers after this many calls fail (the rate limit)
const ctl = { calls: 0, images: 0, failAfter: Infinity, noPoster: 0, gone: null, failPath: null };
const tmdbFixture = new Proxy({}, {
  getOwnPropertyDescriptor: (_, p) => (ctl.gone && ctl.gone.test(String(p)) ? undefined : { value: 1, enumerable: true, configurable: true }),
  has: () => true,
  get: (_, p) => {
    p = String(p);
    if (++ctl.calls > ctl.failAfter) throw new Error("rate_limited");
    if (/\/images/.test(p)) ctl.images++;
    if (ctl.failPath && ctl.failPath.test(p)) throw new Error("down");
    if (/^\/(movie|tv)\/\d+\/images/.test(p)) return { logos: [{ file_path: "/first.svg" }, { file_path: "/logo.png" }, { file_path: "/other.png" }] };
    if (/^\/(movie|tv)\/\d+/.test(p)) return item(Number(/\d+/.exec(p)[0]), p.startsWith("/tv"));
    if (p.startsWith("/discover")) return { results: [5, 6].map((id) => item(id, p.includes("/tv"))), total_pages: 1 }; // anime: m5/m6, s5/s6
    return list(p.includes("/tv"));
  },
});

let clock = 1e12;
async function boot(over = {}) {
  globalThis.kino = createKino(manifest, { lang: "es-CO", fetchImpl, tmdbFixture, now: () => (clock += 1000), ...over }).kino; // a clock that refills the TMDB bucket
  const plugin = await import("../src/plugin.js");
  const home = await import("../src/data/home.js");
  const seen = await import("../src/data/seen.js");
  home.resetHome();
  Object.assign(ctl, { calls: 0, images: 0, failAfter: Infinity, noPoster: 0, gone: null, failPath: null });
  for (let i = 0; i < 100; i++) if ((await plugin.setupRun()).done) break;
  return { plugin, home, seen };
}

test("loadHome builds the rows from a catalog + TMDB fixture", async () => {
  const { home } = await boot();
  const d = await home.loadHome();
  assert.deepEqual(d.rows.map((r) => r.id), ["home.1", "recent", "recentTv", "pop.m", "pop.s", "cat.1.airing", "cat.1.top", "cat.1.movies", "home.2", "home.3",
    "sec.m.genre.Drama", "sec.s.genre.Drama", "sec.m.genre.Anime", "sec.s.genre.Anime"].filter((id) => d.rows.some((r) => r.id === id)));
  assert.deepEqual(d.rows.slice(0, 5).map((r) => r.title), ["Tendencias", "Recién agregadas a HDFull", "Series recién agregadas", "Populares", "Series populares"]);
  assert.ok(d.rows.some((r) => r.id === "sec.m.genre.Drama") && d.rows.some((r) => r.id === "sec.s.genre.Drama"));
  assert.ok(d.rows[0].items.length <= 20 && d.rows[0].items.length > 0);
  assert.ok(d.fresh.length > 0 && d.fresh.length <= 20);
  for (const c of [...d.rows.flatMap((r) => r.items), ...d.fresh]) assert.ok(c.ids.tmdb);
  assert.deepEqual(home.readHome(), d);
  assert.equal(home.homeStale(), false);
  assert.equal(home.preItem("m:1").ref, "m:1");
  assert.equal(JSON.parse(kino.storage.get("home2")).rows.length, d.rows.length);
});

test("anime cards are marked \"anime\" in genre", async () => {
  const { home } = await boot();
  const d = await home.loadHome();
  const airing = d.rows.find((r) => r.id === "cat.1.airing").items;
  assert.ok(airing.length > 0);
  for (const c of airing) assert.equal(d.genre[c.id], "anime");
  assert.equal(d.genre.m5, "anime"); // in HDFull's Anime genre
  assert.equal(d.genre.m7, "Drama");
});

test("lang letters come from catalog codes", async () => {
  const { home } = await boot();
  const d = await home.loadHome();
  assert.equal(d.lang.m1, "LS");
  assert.equal(d.lang.m2, "E");
  assert.equal(d.lang.s1, "L");
});

test("logos: never more than 5 lookups, only for hero candidates", async () => {
  const { home } = await boot();
  const d = await home.loadHome();
  const n = Object.keys(d.logo).length;
  assert.ok(n > 0 && n <= 5, "logos: " + n);
  assert.ok(ctl.images <= 5, "logo lookups: " + ctl.images);
  assert.ok(Object.values(d.logo).every((u) => u === "https://image.tmdb.org/t/p/w500/logo.png"));
});

test("TMDB failing -> loadHome rejects, readHome keeps the previous copy", async () => {
  const { home } = await boot();
  const d = await home.loadHome();
  globalThis.kino = createKino(manifest, { lang: "es-CO", fetchImpl, tmdbFixture: {} }).kino; // TMDB answers nothing; the module keeps its memory
  await assert.rejects(home.loadHome());
  assert.equal(home.readHome().at, d.at);
});

test("homeStale after the catalog version changes", async () => {
  const { home } = await boot();
  await home.loadHome();
  assert.equal(home.homeStale(), false);
  kino.storage.set("catVersion", "t2");
  assert.equal(home.homeStale(), true);
});

test("a seen title goes first in a `seen` row", async () => {
  const { home, seen } = await boot();
  seen.noteSeen("m:3");
  seen.noteSeen("e:2:1:1");
  const d = await home.loadHome();
  assert.equal(d.rows[0].id, "seen");
  assert.deepEqual(d.rows[0].items.map((c) => c.ref), ["s:2", "m:3"]);
});

test("famili's pre HomeData is read while there is no data of its own, and goes stale once the catalog is in", async () => {
  const { home } = await boot();
  const { fetchPreHome, dropPreHome } = await import("../src/prehome.js");
  dropPreHome();
  const pre = { id: "home.1", title: "Tendencias", items: [{ id: "m9", ref: "m:9", title: "F", kind: "movie", ids: { tmdb: 9 } }] };
  const { gzipSync } = await import("node:zlib");
  const gz = gzipSync(JSON.stringify({ v: 2, at: 1, tabs: { home: { at: 1, rows: [pre], fresh: [], genre: {} } } }));
  globalThis.kino = createKino(manifest, { fetchImpl: async () => new Response(gz) }).kino;
  home.resetHome();
  assert.equal(await fetchPreHome(), true);
  assert.equal(home.readHome().pre, true);
  assert.equal(home.preItem("m:9").title, "F");
  assert.equal(home.homeStale(), false);
  kino.storage.set("catVersion", "t1");
  assert.equal(home.homeStale(), true);
});

test("loadHome loads seen and home.1 before genres (a tmdb fixture that fails after N calls still yields seen + home.1 + hero logos)", async () => {
  const { home, seen } = await boot();
  seen.noteSeen("m:3"); seen.noteSeen("s:4");
  ctl.failAfter = 2 + 2 + 5; // seen titles, the two trending lists, five logos
  const d = await home.loadHome();
  assert.deepEqual(d.rows.slice(0, 2).map((r) => r.id), ["seen", "home.1"]);
  assert.equal(d.rows[0].items.length, 2);
  assert.equal(Object.keys(d.logo).length, 5);
  // only the titles the seen row had already cached come through the genre rows: the limit cut the rest
  assert.ok(d.rows.filter((r) => r.id.startsWith("sec.")).every((r) => r.items.length <= 1));
  assert.equal(d.partial, true);
});

test("a rate-limited load is kept partial and stale after 30 s", async () => {
  const { home } = await boot();
  ctl.failAfter = 9;
  const d = await home.loadHome();
  assert.equal(d.partial, true);
  assert.equal(home.homeStale(), false);
  const now = Date.now;
  Date.now = () => now() + 31000;
  try { assert.equal(home.homeStale(), true); } finally { Date.now = now; }
  ctl.failAfter = Infinity;
  const full = await home.loadHome();
  assert.ok(!full.partial);
  assert.equal(home.homeStale(), false);
});

test("a second load reuses cards of the previous copy (no TMDB call for known refs)", async () => {
  const { home, seen } = await boot();
  seen.noteSeen("m:3");
  await home.loadHome();
  ctl.calls = 0;
  const d = await home.loadHome();
  assert.equal(ctl.calls, 0);
  assert.equal(d.rows[0].id, "seen");
});

test("seen capped at 40 inside loadHome", async () => {
  const { home, seen } = await boot();
  for (let i = 1; i <= 60; i++) seen.noteSeen("m:" + (i % N + 1));
  const d = await home.loadHome();
  assert.ok(d.rows[0].items.length <= 14); // only 14 titles exist: duplicates collapse
  for (let i = 100; i < 160; i++) seen.noteSeen("m:" + i);
  assert.equal(seen.seenRefs().length, 40);
});

const later = async (fn) => { const now = Date.now; Date.now = () => now() + 31000; try { return await fn(); } finally { Date.now = now; } };

test("a poster-less title does not make the copy partial (homeStale false after 31 s)", async () => {
  const { home } = await boot();
  ctl.noPoster = 2;
  const d = await home.loadHome();
  assert.ok(!d.partial);
  assert.equal(await later(() => home.homeStale()), false);
});

test("an unknown TMDB id does not make the copy partial", async () => {
  const { home } = await boot();
  ctl.gone = /^\/movie\/3(\?|$)/;
  const d = await home.loadHome();
  assert.ok(!d.rows.find((r) => r.id === "recent").items.some((c) => c.id === "m3"));
  assert.ok(!d.partial);
  assert.equal(await later(() => home.homeStale()), false);
});

test("a rate-limited title does (stale after 30 s) and fills in on the next load", async () => {
  const { home } = await boot();
  ctl.failAfter = 9;
  const d = await home.loadHome();
  assert.equal(d.partial, true);
  assert.equal(await later(() => home.homeStale()), true);
  ctl.failAfter = Infinity;
  const full = await home.loadHome();
  assert.ok(!full.partial);
  assert.ok(full.rows.find((r) => r.id === "recent").items.length > d.rows.find((r) => r.id === "recent").items.length);
});

test("a failed pop list marks partial", async () => {
  const { home } = await boot();
  ctl.failPath = /^\/movie\/popular/;
  const d = await home.loadHome();
  assert.equal(d.partial, true);
  assert.ok(!d.rows.some((r) => r.id === "pop.m"));
});
