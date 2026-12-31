// HDFull 0.8.0: MegaVideo's welcome with "Ingresar" in front of the plugin; Ingresar downloads famili's Home, then enters.
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";
import { dropPreHome, hasPreHome } from "../src/prehome.js";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const RESOLVER = "xuper-plugin/kino-plugin-kino-resolver";
const installed = { [RESOLVER]: true };
const route = { name: "main", params: {} };
const fam = (id, title) => ({ id, title, ref: "browse:recent", items: [{ id: "m900", ref: "m:900", title: "Famili " + title, kind: "movie", poster: "https://image.tmdb.org/t/p/w342/x.jpg", ids: { tmdb: 900 } }] });
const preFile = { v: 2, at: 1, tabs: { movies: { rows: [fam("browse:recent", "Peliculas")] }, series: { rows: [fam("browse:recentTv", "Series")] }, home: { at: 1, rows: [fam("home.1", "Inicio")], fresh: [], genre: {} } } };

let requests = [], opts = {}, n = 0, plugin;
const fetchImpl = async (url) => {
  const u = String(url); requests.push(u);
  if (u === BASE + "home-screen.json.gz") return opts.pre === "404" ? new Response("nope", { status: 404 }) : new Response(gzipSync(JSON.stringify(preFile)), { status: 200 });
  if (u === BASE + "catalog.json" && opts.catalog) return new Response(JSON.stringify(opts.catalog), { status: 200 });
  return new Response("nope", { status: 404 });
};
async function boot(o = {}) {
  opts = o; requests = [];
  globalThis.kino = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl, tmdbFixture: {} }).kino;
  dropPreHome();
  plugin = await import("../src/plugin.js?pw" + ++n);
}
const nodes = (t, out = []) => {
  if (Array.isArray(t)) { for (const x of t) nodes(x, out); return out; }
  if (!t || typeof t !== "object") return out;
  if (typeof t.type === "string") out.push(t);
  for (const v of Object.values(t)) if (v && typeof v === "object") nodes(v, out);
  return out;
};
const keys = (t) => nodes(t).map((x) => x.key);
const view = (state, device = "phone", r = route) => plugin.screen({ state, device, installed, route: r });
const ev = (name, state) => plugin.screenEvent({ name, state, route, device: "phone" });
const flag = () => kino.storage.get("supporter");

test("first open shows the welcome, not the gate or the Home", async () => {
  await boot();
  const r = await ev("open", {});
  assert.deepEqual(r, { state: { ready: true }, focus: "pwEnter" });
  assert.equal(requests.filter((u) => u.endsWith("home-screen.json.gz")).length, 1, "famili's Home downloads behind the welcome");
  const phone = keys(await view(r.state));
  for (const k of ["pwSupportCard", "pwEnter", "pwKofi", "pwCafecito"]) assert.ok(phone.includes(k), k);
  for (const k of ["pwTitle", "pwBody"]) assert.ok(!phone.includes(k), k + " is gone (owner, 2026-12-16)");
  const tv = await view(r.state, "tv");
  assert.ok(keys(tv).includes("pwQr") && keys(tv).includes("pwQr2"));
  for (const k of ["pwQr", "pwQr2"]) assert.equal(nodes(tv).find((x) => x.key === k).size, "medium", k);
  assert.equal(nodes(tv).find((x) => x.key === "pwEnter").autofocus, true);
  assert.ok(!keys(tv).includes("searchButton"));
});

test("Ingresar enters on famili's Home already downloaded by the welcome's open", async () => {
  await boot();
  await ev("open", {});
  const r = await ev("pwEnter", {});
  assert.ok(flag());
  assert.equal(requests.filter((u) => u.endsWith("home-screen.json.gz")).length, 1, "no second download");
  assert.equal(r.state.downloading, true);
  const tree = await view({ ...r.state });
  assert.ok(keys(tree).includes("searchButton"));
  assert.ok(JSON.stringify(tree).includes("Descargando catálogo…"));
});

test("Ingresar with famili's Home missing: enters on the gate", async () => {
  await boot({ pre: "404" });
  assert.deepEqual((await ev("open", {})).state, { ready: true }); // a failed fetch still answers the welcome
  const r = await ev("pwEnter", {});
  assert.ok(flag());
  assert.equal(r.state.downloading, true);
  assert.ok(!keys(await view(r.state)).includes("searchButton"));
});

const CATALOG = { version: "t1", movies: Array.from({ length: 1200 }, (_, i) => `${i + 1}:AAA${i + 1}`).join("\n"), series: "1:1.1=BBB1" };
const downloads = () => requests.filter((u) => u.endsWith("/catalog.json")).length;

test("the catalog comes in while the welcome is read; entering then finds it, with famili's Home on show until the own one is read", async () => {
  await boot({ catalog: CATALOG });
  await ev("open", {});
  const w = await plugin.screen({ state: { ready: true }, device: "phone", installed, route, caps: ["lifecycle"] });
  assert.deepEqual([w.every.event, w.lifecycle], ["ahead", { ready: "ahead" }], "the first step does not wait for the timer");
  let r = null;
  for (let i = 0; i < 20 && !r; i++) r = await ev("ahead", {});
  assert.deepEqual(r, { state: { aheadDone: 1 } });
  assert.equal(await kino.catalog.count(), 1202);
  const after = await view({ ready: true });
  assert.ok(keys(after).includes("pwEnter") && after.every === undefined && after.lifecycle === undefined);
  const e = await ev("pwEnter", {});
  assert.deepEqual([e.state.homeLoad, !!e.state.downloading, !!e.state.importing, downloads()], [true, false, false, 1]);
  assert.ok(hasPreHome() && !nodes(await view(e.state)).some((x) => x.type === "Skeleton"), "never an empty Home in between");
});

test("entering in the middle goes on from there", async () => {
  await boot({ catalog: CATALOG });
  await ev("open", {});
  assert.equal(await ev("ahead", {}), null, "the first step downloads it");
  const e = await ev("pwEnter", {});
  assert.deepEqual([e.state.importing, e.state.total, downloads()], [true, 1202, 1]);
  assert.equal((await plugin.setupRun()).done, true);
});

test("the welcome without a connection: its timer ends, and entering asks again", async () => {
  await boot();
  assert.deepEqual(await ev("ahead", {}), { state: { aheadDone: 1 } });
  assert.equal((await view({ ready: true, aheadDone: 1 })).every, undefined);
  assert.equal((await ev("pwEnter", {})).state.downloading, true);
});

test("Ingresar with a catalog already in: enters the own Home, no famili fetch", async () => {
  await boot();
  await kino.catalog.upsert([{ id: "m:1", title: "x", data: { c: "Lvabcdef" } }]);
  if ((await kino.catalog.count()) === 0) return assert.fail("could not seed the catalog");
  await ev("open", {});
  const r = await ev("pwEnter", {});
  assert.ok(flag());
  assert.equal(requests.filter((u) => u.endsWith("home-screen.json.gz")).length, 0, "a catalog is in: no famili fetch");
});

test("not entered: hidden from Kino", async () => {
  await boot();
  assert.deepEqual(await plugin.home(), []);
  assert.deepEqual(await plugin.search("x"), []);
  await plugin.resolve("c:EvABCDEFGH").catch((e) => assert.notEqual(e.code, "permission_denied"));
  const settings = await view({ ready: true }, "phone", { name: "settings", params: {} });
  assert.ok(!keys(settings).includes("pwEnter"));
});

test("the welcome shows once", async () => {
  await boot();
  await ev("pwEnter", {});
  const r = await ev("open", {});
  assert.ok(!r.focus);
  assert.ok(!keys(await view({ ready: true, ...r.state })).includes("pwEnter"));
});

test("Ko-fi / Cafecito open through Kino's link sheet", async () => {
  await boot();
  const { KOFI, CAFECITO } = await import("../src/paywall.js");
  assert.deepEqual(await ev("pwKofi", {}), { go: { url: { href: KOFI, title: "HDFull" } } });
  assert.deepEqual(await ev("pwCafecito", {}), { go: { url: { href: CAFECITO, title: "HDFull" } } });
});
