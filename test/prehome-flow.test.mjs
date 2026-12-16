// HDFull 0.9.0: famili's v2 Home opens at once on the new UI while the catalog imports behind it (src/plugin.js wiring of src/prehome.js).
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";
import { generate } from "../scripts/gen-home.mjs";
import { hasPreHome, dropPreHome, fetchPreHome, preHome } from "../src/prehome.js";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const RESOLVER = "xuper-plugin/kino-plugin-kino-resolver";
const installed = { [RESOLVER]: true };
const route = { name: "main", params: {} };
const MSG_ES = "El catálogo todavía se está descargando. Inténtalo en unos minutos.";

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
const card = (n, title) => ({ id: "m" + n, ref: "m:" + n, title, kind: "movie", year: 2024, poster: "https://image.tmdb.org/t/p/w342/x.jpg", ids: { tmdb: n } });
const fam = (id, title) => ({ id, title, ref: "browse:recent", items: [card(900, "Famili " + title), card(901, "Famili dos"), card(902, "Famili tres")] });
const preFile = { v: 2, at: 1, tabs: { movies: { rows: [] }, series: { rows: [] }, home: { at: 1, rows: [fam("home.1", "Inicio"), fam("recent", "Recientes")], fresh: [card(900, "Famili Inicio")], genre: {} } } };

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
  (await import("../src/data/home.js")).resetHome();
  (await import("../src/ui/section.js")).clearTreeCache();
}
const restart = async () => { plugin = await import("../src/plugin.js?flow" + ++n); (await import("../src/data/home.js")).resetHome(); };
const merge = (st, r) => ({ ...st, ...((r && r.state) || {}) });
const ev = (name, state) => plugin.screenEvent({ name, state, route, device: "phone" });
const open = async (state = {}) => merge(state, await ev("open", state));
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
const isNew = (tree) => nodes(tree).some((x) => x.key === "cine");
const fromStart = async (o) => { await boot(o); return open(); };
async function importing() { // new install, one fetchCatalog + one importTick
  let st = await fromStart();
  st = merge(st, await ev("fetchCatalog", st));
  return merge(st, await ev("importTick", st));
}

test("new install: famili's v2 Home is drawn at once with the banner, and the download ticks", async () => {
  const st = await fromStart();
  assert.equal(st.ready, true); assert.equal(st.downloading, true);
  const tree = await view(st);
  assert.ok(isNew(tree), "the new UI, not the gate");
  assert.ok(txt(tree).includes("Famili Recientes"), "the file's Home");
  assert.ok(txt(tree).includes("Descargando catálogo…"));
  assert.deepEqual(everyOf(tree).map((e) => [e.ms, e.event]), [[1000, "fetchCatalog"]]);
});

test("import ticks under the new UI; the end loads the own Home on its timer and drops famili's", async () => {
  let st = await importing();
  assert.equal(st.importing, true);
  let tree = await view(st);
  assert.ok(isNew(tree));
  assert.match(txt(tree), /Descargando catálogo… \d+ %/);
  assert.ok(txt(tree).includes("Famili Recientes"));
  assert.deepEqual(everyOf(tree).map((e) => [e.ms, e.event]), [[2500, "importTick"]]);
  for (let i = 0; i < 10 && st.importing; i++) st = merge(st, await ev("importTick", st));
  assert.ok(!st.importing && !st.downloading);
  assert.equal(st.homeLoad, true, "the own Home is due");
  tree = await view(st);
  assert.ok(everyOf(tree).every((e) => e.event === "homeTick"), "only the home timer while it is due");
  assert.ok(!txt(tree).includes("importingText"));
  st = merge(st, await ev("homeTick", st));
  assert.equal(st.homeLoad, false); assert.equal(st.homeFailed, false);
  assert.equal(hasPreHome(), false);
  tree = await view(st);
  assert.ok(!txt(tree).includes("Famili Recientes") && txt(tree).includes("Recién agregadas a HDFull"));
  assert.deepEqual(everyOf(tree), []);
});

test("no famili Home (404 / corrupt): the gate, as before", async () => {
  for (const pre of ["404", "corrupt"]) {
    await boot({ pre });
    const st = await open();
    assert.equal(st.downloading, true);
    const tree = await view(st);
    assert.ok(!isNew(tree));
    assert.ok(nodes(tree).some((x) => x.type === "LinearProgressIndicator" && x.labelText === "Descargando catálogo…"));
    assert.ok(everyOf(tree).some((e) => e.event === "fetchCatalog"));
  }
});

test("download fails: famili's Home stays with the error banner; Reintentar downloads and imports to the end", async () => {
  let st = await fromStart({ catalog500: true });
  const r = await ev("fetchCatalog", st);
  assert.equal(r.toast.role, "error");
  st = merge(st, r);
  let tree = await view(st);
  assert.ok(isNew(tree) && txt(tree).includes("Famili Recientes"));
  const retry = nodes(tree).find((x) => x.type === "MaterialBanner" && x.role === "error");
  assert.equal(retry.action.onTap, "download");
  assert.deepEqual(everyOf(tree).filter((e) => e.event === "fetchCatalog" || e.event === "importTick"), []);
  opts.catalog500 = false;
  st = merge(st, await ev("download", st));
  tree = await view(st);
  assert.ok(everyOf(tree).some((e) => e.event === "fetchCatalog"));
  assert.ok(!nodes(tree).some((x) => x.type === "MaterialBanner" && x.role === "error"));
  st = merge(st, await ev("fetchCatalog", st));
  st = merge(st, await ev("importTick", st));
  assert.ok(everyOf(await view(st)).some((e) => e.event === "importTick"));
  for (let i = 0; i < 10 && st.importing; i++) st = merge(st, await ev("importTick", st));
  assert.ok(!st.importing && st.homeLoad);
});

test("download failed: the search button sends searchWait (search would answer nothing)", async () => {
  let st = await fromStart({ catalog500: true });
  st = merge(st, await ev("fetchCatalog", st));
  assert.equal(st.empty, true);
  const bar = nodes(await view(st)).find((x) => x.key === "searchButton");
  assert.equal(bar.onPressed, "searchWait");
});

test("killed mid-import: reopening resumes on famili's Home", async () => {
  const st0 = await importing();
  await restart();
  const st = await open();
  assert.equal(st.importing, true);
  assert.equal(st.cursor, st0.cursor);
  const tree = await view(st);
  assert.ok(isNew(tree) && txt(tree).includes("Famili Recientes"));
  assert.match(txt(tree), new RegExp(`Descargando catálogo… ${Math.floor((st.cursor / st.total) * 100)} %`));
});

test("existing catalog: no famili fetch", async () => {
  await boot();
  await kino.catalog.upsert([{ id: "m:1", title: "x", data: { c: "Lvabcdef" } }]);
  const st = await open();
  assert.ok(!st.downloading);
  assert.ok(!requests.some((u) => u.endsWith("home-screen.json.gz")));
});

test("a title not imported yet: episodes and resolve say it is still downloading; browse waits for the catalog lists", async () => {
  await importing();
  for (const call of [() => plugin.episodes("s:3"), () => plugin.resolve("m:1100"), () => plugin.browse("browse:recent"), () => plugin.browse("browse:recentTv"), () => plugin.browse("browse:hdgenre:Drama")]) {
    await assert.rejects(call, (e) => e.code === "unavailable" && e.userMessage === MSG_ES);
  }
  assert.ok((await plugin.details("s:3")).title, "details is TMDB only");
  assert.ok(Array.isArray((await plugin.browse("browse:genre:28")).items));
  assert.deepEqual(await plugin.search("x"), []);
});

test("the generator's v2 output reads back through fetchPreHome as the Home", async () => {
  await boot();
  const d = await generate({ fetchImpl, tmdbFixture });
  assert.equal(d.v, 2);
  const gz = gzipSync(JSON.stringify(d));
  globalThis.kino = createKino(manifest, { fetchImpl: async () => new Response(gz, { status: 200 }) }).kino;
  dropPreHome();
  assert.equal(await fetchPreHome(), true);
  assert.deepEqual(preHome().rows.map((r) => r.id), JSON.parse(JSON.stringify(d.tabs.home.rows)).map((r) => r.id));
});

test("the import finished elsewhere (setup): the next importTick ends it and loads the own Home", async () => {
  let st = await fromStart();
  for (let i = 0; i < 20; i++) if ((await plugin.setupRun()).done) break;
  st = merge(st, await ev("importTick", st));
  assert.ok(!st.importing && st.homeLoad);
  st = merge(st, await ev("homeTick", st));
  assert.ok(!hasPreHome());
  const tree = await view(st);
  assert.ok(txt(tree).includes("Recién agregadas a HDFull") && !txt(tree).includes("Famili Recientes"));
});

test("fetchCatalog after setup stashed the catalog resumes the import without downloading; after it finished, it ends", async () => {
  let st = await fromStart();
  await plugin.setupRun();
  requests = [];
  const r = await ev("fetchCatalog", st);
  assert.ok(!requests.some((u) => u.endsWith("catalog.json")), "no second download");
  assert.equal(r.state.importing, true); assert.equal(r.state.downloading, false);
  for (let i = 0; i < 20; i++) if ((await plugin.setupRun()).done) break;
  st = merge(st, await ev("fetchCatalog", st));
  assert.ok(!st.downloading && !st.importing && st.homeLoad);
});
