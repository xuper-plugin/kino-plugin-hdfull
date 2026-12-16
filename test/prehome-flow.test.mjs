// HDFull 0.8.0: opens at once on famili's Home while the catalog imports behind it (src/plugin.js wiring of src/prehome.js + std topNodes).
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";
import { generate } from "../scripts/gen-home.mjs";
import { hasPreHome, dropPreHome, fetchPreHome, preRows } from "../src/prehome.js";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const RESOLVER = "xuper-plugin/kino-plugin-kino-resolver";
const installed = { [RESOLVER]: true };
const route = { name: "main", params: {} };
const MSG_ES = "El catálogo todavía se está descargando. Inténtalo en unos minutos.";
const MSG_EN = "The catalog is still downloading. Try again in a few minutes.";

const N_MOVIES = 1200;
const catalog = {
  version: "t1",
  movies: Array.from({ length: N_MOVIES }, (_, i) => `${i + 1}:AAA${i + 1}`).join("\n"),
  series: [1, 2, 3, 4, 5].map((n) => `${n}:1.1=BBB${n}`).join("\n"),
};
const item = (id, tv) => ({ id, ...(tv ? { name: "S" + id, first_air_date: "2024-01-01" } : { title: "M" + id, release_date: "2024-01-01" }), poster_path: "/p" + id + ".jpg" });
const tmdbFixture = new Proxy({}, {
  getOwnPropertyDescriptor: () => ({ value: 1, enumerable: true, configurable: true }),
  has: () => true,
  get: (_, p) => (/^\/(movie|tv)\/\d+/.test(String(p)) ? item(Number(String(p).split("/")[2]), String(p).includes("/tv"))
    : { results: [1, 2, 3, 4, 5].map((id) => item(id, String(p).includes("/tv"))), total_pages: 1 }),
});
const fam = (id, title) => ({ id, title, ref: "browse:recent", items: [{ id: "m900", ref: "m:900", title: "Famili " + title, kind: "movie", poster: "https://image.tmdb.org/t/p/w342/x.jpg" }] });
const preFile = { v: 2, at: 1, tabs: { movies: { rows: [fam("browse:recent", "Peliculas")] }, series: { rows: [fam("browse:recentTv", "Series")] }, home: { at: 1, rows: [fam("home.1", "Inicio")], fresh: [], genre: {} } } };

let requests = [], opts = {}, n = 0, plugin;
const fetchImpl = async (url) => {
  const u = String(url); requests.push(u);
  if (u === BASE + "catalog.version.json") return new Response(JSON.stringify({ version: "t1" }), { status: 200 });
  if (u === BASE + "catalog.json") return opts.catalog500 ? new Response("x", { status: 500 }) : new Response(JSON.stringify(catalog), { status: 200 });
  if (u === BASE + "genres.json") return new Response(JSON.stringify({ genres: { Drama: "m:1,m:2,s:1" } }), { status: 200 });
  if (u === BASE + "home-screen.json.gz") {
    if (opts.pre === "404") return new Response("nope", { status: 404 });
    return new Response(opts.pre === "corrupt" ? Buffer.from("not gzip") : gzipSync(JSON.stringify(preFile)), { status: 200 });
  }
  return new Response("nope", { status: 404 });
};
// A tick imports every batch that fits in 3 s; this clock jumps 1.5 s per read so a tick lands 2 batches (1000 of 1205 items) and the import stays in flight across it.
let clock = Date.now();
Date.now = () => (clock += 1500);
async function boot(o = {}) {
  opts = o; requests = [];
  globalThis.kino = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl, tmdbFixture }).kino;
  kino.storage.set("supporter", "{}"); // past the welcome
  dropPreHome();
  plugin = await import("../src/plugin.js?flow" + ++n);
}
const restart = async () => { plugin = await import("../src/plugin.js?flow" + ++n); }; // the app killed: same storage, fresh sandbox
const merge = (st, r) => ({ ...st, ...((r && r.state) || {}) });
const ev = (name, state) => plugin.screenEvent({ name, state, route, device: "phone" });
async function open(state = {}) { return merge(state, await ev("open", state)); }
async function settle(state) { // the tab ticks until nothing is pending
  for (let i = 0; i < 20 && state.pending && state.pending.length; i++) state = merge(state, await ev("tick", state));
  return state;
}
const view = (state) => plugin.screen({ state, device: "phone", installed, route });
const txt = (t) => JSON.stringify(t);
const nodes = (t, out = []) => {
  if (Array.isArray(t)) { for (const x of t) nodes(x, out); return out; }
  if (!t || typeof t !== "object") return out;
  if (typeof t.type === "string") out.push(t);
  for (const v of Object.values(t)) if (v && typeof v === "object") nodes(v, out);
  return out;
};
const everyOf = (tree) => [].concat(tree.every || []);
const isStd = (tree) => nodes(tree).some((x) => x.key === "searchButton");
const fromStart = async (o) => { await boot(o); let st = await open(); st = await settle(st); return st; };
async function importing() { // new install, one fetchCatalog + one importTick
  let st = await fromStart();
  st = merge(st, await ev("fetchCatalog", st));
  return merge(st, await ev("importTick", st));
}

test("a new install opens on famili's Home at once and downloads behind it", async () => {
  const st = await fromStart();
  assert.equal(st.ready, true); assert.equal(st.downloading, true); assert.equal(st.pre, true);
  const tree = await view(st);
  assert.ok(isStd(tree), "the std browse tree, not the gate");
  assert.ok(txt(tree).includes("Famili Peliculas"), "the file's rows");
  assert.ok(txt(tree).includes("Descargando catálogo…"));
  assert.ok(everyOf(tree).some((e) => e.ms === 1000 && e.event === "fetchCatalog"));
});

test("the import runs on the tick under the card", async () => {
  const st = await importing();
  assert.equal(st.importing, true); assert.equal(st.pre, true);
  const tree = await view(st);
  assert.ok(isStd(tree));
  const pct = Math.floor((st.cursor / st.total) * 100);
  assert.ok(txt(tree).includes(`Descargando catálogo… ${pct} %`));
  assert.ok(everyOf(tree).some((e) => e.ms === 2500 && e.event === "importTick"));
  assert.ok(!txt(tree).includes('"fetchCatalog"'));
});

test("the end: own rows replace famili's, card and tick gone, pre copy deleted", async () => {
  let st = await importing();
  for (let i = 0; i < 10 && st.importing; i++) st = merge(st, await ev("importTick", st));
  assert.ok(!st.importing && !st.pre);
  assert.equal(hasPreHome(), false);
  st = await settle(st);
  const tree = await view(st);
  assert.ok(isStd(tree));
  const s = txt(tree);
  assert.ok(!s.includes('"importing"') && !s.includes("importTick"));
  assert.ok(!s.includes("Famili Peliculas"));
  assert.ok(s.includes("Recién agregadas a HDFull"), "loadRows");
});

test("no famili Home (404 / corrupt): the gate, as before", async () => {
  for (const pre of ["404", "corrupt"]) {
    await boot({ pre });
    const st = await open();
    assert.equal(st.downloading, true); assert.ok(!st.pre);
    const tree = await view(st);
    assert.ok(!isStd(tree));
    assert.ok(nodes(tree).some((x) => x.type === "LinearProgressIndicator" && x.labelText === "Descargando catálogo…"));
  }
});

test("download fails under famili's Home: it stays, with Reintentar", async () => {
  let st = await fromStart({ catalog500: true });
  const r = await ev("fetchCatalog", st);
  assert.equal(r.toast.role, "error");
  st = merge(st, r);
  const tree = await view(st);
  assert.ok(isStd(tree));
  assert.ok(txt(tree).includes("Famili Peliculas"));
  assert.ok(nodes(tree).some((x) => x.type === "MaterialBanner" && x.action && x.action.onTap === "download"));
});

test("killed mid-import: reopening resumes on famili's Home", async () => {
  const st0 = await importing();
  await restart();
  const st = await open();
  assert.equal(st.importing, true); assert.equal(st.pre, true);
  assert.equal(st.cursor, st0.cursor);
  const tree = await view(await settle(st));
  assert.ok(isStd(tree));
  assert.ok(txt(tree).includes("Famili Peliculas"));
  assert.ok(txt(tree).includes(`Descargando catálogo… ${Math.floor((st.cursor / st.total) * 100)} %`));
});

test("existing catalog: no famili fetch, as 0.7.4", async () => {
  await boot();
  await kino.catalog.upsert([{ id: "m:1", title: "x", data: { c: "Lvabcdef" } }]);
  const st = await open();
  assert.ok(!st.downloading && !st.pre);
  assert.ok(!requests.some((u) => u.endsWith("home-screen.json.gz")));
});

test("search waits while importing", async () => {
  const st = await importing();
  const bar = nodes(await view(st)).find((x) => x.key === "searchButton");
  assert.equal(bar.onPressed, "searchWait");
  const r = await ev("searchWait", st);
  const N = Math.min(99, Math.floor((st.cursor / st.total) * 100));
  assert.equal(r.toast.text, `Espera a que termine de importarse el catálogo (${N} %). La búsqueda se activa al terminar.`);
  assert.equal(r.toast.textEn, `Wait for the catalog to finish importing (${N} %). Search turns on when it finishes.`);
  assert.equal(r.toast.role, "info");
  assert.deepEqual(await plugin.search("x"), []);
});

test("a title not imported yet: episodes and resolve say it is still downloading", async () => {
  await importing();
  for (const call of [() => plugin.episodes("s:3"), () => plugin.resolve("m:1100")]) {
    await assert.rejects(call, (e) => e.code === "unavailable" && e.userMessage === MSG_ES);
  }
  assert.ok((await plugin.details("s:3")).title, "details is TMDB only");
});

test("see-all on a famili row during import", async () => {
  await importing();
  await assert.rejects(() => plugin.browse("browse:recent"), (e) => e.code === "unavailable" && e.userMessage === MSG_ES);
});

test("the generator's output reads back through fetchPreHome", async () => {
  await boot();
  const d = await generate({ fetchImpl, tmdbFixture });
  // the generator still writes v1 (Task 5 moves it to v2): wrap its tabs as a v2 file
  const gz = gzipSync(JSON.stringify({ ...d, v: 2, tabs: { ...d.tabs, home: { at: 1, rows: d.tabs.movies.rows, fresh: [], genre: {} } } }));
  globalThis.kino = createKino(manifest, { fetchImpl: async () => new Response(gz, { status: 200 }) }).kino;
  dropPreHome();
  assert.equal(await fetchPreHome(), true);
  assert.deepEqual(preRows("movies"), JSON.parse(JSON.stringify(d.tabs.movies.rows))); // through JSON: undefined fields drop
});

test("Reintentar after a failed download restarts the download and the import to the end", async () => {
  let st = await fromStart({ catalog500: true });
  st = merge(st, await ev("fetchCatalog", st));
  assert.ok(nodes(await view(st)).some((x) => x.type === "MaterialBanner" && x.action.onTap === "download"));
  assert.deepEqual(everyOf(await view(st)).filter((e) => e.ms === 1000), []);
  opts.catalog500 = false;
  st = merge(st, await ev("download", st));
  let tree = await view(st);
  assert.ok(everyOf(tree).some((e) => e.event === "fetchCatalog"));
  assert.ok(txt(tree).includes("Descargando catálogo…") && !nodes(tree).some((x) => x.type === "MaterialBanner"));
  st = merge(st, await ev("fetchCatalog", st));
  st = merge(st, await ev("importTick", st));
  tree = await view(st);
  assert.match(txt(tree), /Descargando catálogo… \d+ %/);
  assert.ok(everyOf(tree).some((e) => e.event === "importTick"));
  for (let i = 0; i < 10 && st.importing; i++) st = merge(st, await ev("importTick", st));
  assert.ok(!st.importing && !st.pre && !hasPreHome());
});

test("the import finished elsewhere (setup): the next importTick drops famili's Home for the own rows", async () => {
  let st = await fromStart();
  for (let i = 0; i < 20; i++) if ((await plugin.setupRun()).done) break;
  st = merge(st, await ev("importTick", st));
  assert.ok(!st.pre && !hasPreHome());
  st = await settle(st);
  const tree = await view(st), s = txt(tree);
  assert.ok(s.includes("Recién agregadas a HDFull") && !s.includes("Famili Peliculas"));
  assert.ok(!s.includes('"importing"') && !s.includes("importTick"));
});

test("browse: only the catalog-backed lists wait; a genre tile browses as today", async () => {
  await importing();
  for (const r of ["browse:recentTv", "browse:hdgenre:Drama"]) await assert.rejects(() => plugin.browse(r), (e) => e.code === "unavailable");
  const page = await plugin.browse("browse:genre:28");
  assert.ok(Array.isArray(page.items));
});

test("a tab still pending: only std's tick; the download/import tick comes once the tab is in", async () => {
  await boot();
  let st = await open();
  assert.ok(st.pending && st.pending.length, "open leaves the tab to load");
  let tree = await view(st);
  assert.ok(everyOf(tree).length && everyOf(tree).every((e) => e.event === "tick"), JSON.stringify(everyOf(tree)));
  st = await settle(st);
  tree = await view(st);
  assert.deepEqual(everyOf(tree).map((e) => [e.ms, e.event]), [[1000, "fetchCatalog"]]);
  st = merge(st, await ev("fetchCatalog", st));
  assert.deepEqual(everyOf(await view(st)).map((e) => [e.ms, e.event]), [[2500, "importTick"]]);
  st = merge(st, { state: { pending: ["movies"] } });
  assert.ok(everyOf(await view(st)).every((e) => e.event === "tick"), JSON.stringify([everyOf(await view(st)), st.pending]));
  assert.ok(!everyOf(await view(merge(st, { state: { pending: ["meta:x"] } }))).every((e) => e.event === "tick"), "a meta: job does not hold it back");
});

test("fetchCatalog after setup stashed the catalog: resumes the import without downloading", async () => {
  let st = await fromStart();
  await plugin.setupRun(); // downloads and stashes
  requests = [];
  const r = await ev("fetchCatalog", st);
  assert.ok(!requests.some((u) => u.endsWith("catalog.json")), "no second download");
  assert.equal(r.state.importing, true); assert.equal(r.state.downloading, false);
});

test("fetchCatalog after setup finished the catalog: ends as importTick does, no download", async () => {
  let st = await fromStart();
  for (let i = 0; i < 20; i++) if ((await plugin.setupRun()).done) break;
  requests = [];
  st = merge(st, await ev("fetchCatalog", st));
  assert.ok(!requests.some((u) => u.endsWith("catalog.json")));
  assert.ok(!st.pre && !st.downloading && !st.importing && !hasPreHome());
});
