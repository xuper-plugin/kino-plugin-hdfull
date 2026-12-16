// HDFull 0.9.0: the screen is MegaVideo's UI (src/ui) around HDFull's import flow; std stays for the resolver gate and Settings.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const RESOLVER = "xuper-plugin/kino-plugin-kino-resolver";
const installed = { [RESOLVER]: true };
const route = { name: "main", params: {} };
const N = 14;
const ids = Array.from({ length: N }, (_, i) => i + 1);
const catalog = {
  version: "t1",
  movies: ids.map((n) => `${n}:Lvabcdef${n}`).join("\n"),
  series: ids.map((n) => `${n}:1.1=Lvabcdef${n}`).join("\n"),
};
const genres = { Drama: [...ids.slice(0, 8).map((n) => `m:${n}`), ...ids.slice(0, 8).map((n) => `s:${n}`)].join(","), Anime: "m:5,s:5" };
const fetchImpl = async (url) => {
  const u = String(url);
  const body = u === BASE + "catalog.json" ? catalog : u === BASE + "genres.json" ? { genres } : u === BASE + "catalog.version.json" ? { version: "t1" } : null;
  return body ? new Response(JSON.stringify(body)) : new Response("nope", { status: 404 });
};
const item = (id, tv) => ({ id, ...(tv ? { name: "S" + id, first_air_date: "2024-01-01" } : { title: "M" + id, release_date: "2024-01-01" }), poster_path: "/p" + id + ".jpg", backdrop_path: "/b.jpg" });
const ctl = { fail: false };
const tmdbFixture = new Proxy({}, {
  getOwnPropertyDescriptor: () => ({ value: 1, enumerable: true, configurable: true }),
  has: () => true,
  get: (_, p) => {
    p = String(p);
    if (ctl.fail) throw new Error("down");
    if (/^\/(movie|tv)\/\d+\/images/.test(p)) return { logos: [{ file_path: "/logo.png" }] };
    if (/^\/(movie|tv)\/\d+/.test(p)) return item(Number(/\d+/.exec(p)[0]), p.startsWith("/tv"));
    if (p.startsWith("/discover")) return { results: [5, 6].map((id) => item(id, p.includes("/tv"))), total_pages: 1 };
    return { results: ids.map((id) => item(id, p.includes("/tv"))), total_pages: 1 };
  },
});

let clock = 1e12, plugin, n = 0;
async function boot({ entered = true, device = "phone", catalogIn = true } = {}) {
  ctl.fail = false;
  const k = createKino(manifest, { lang: "es-CO", device, fetchImpl, tmdbFixture, now: () => (clock += 1000) }).kino;
  const call = async () => ({ streams: [{ url: "https://cdn.example/v.m3u8", kind: "hls" }] });
  globalThis.kino = Object.create(k, { plugins: { value: { call } } }); // the shim freezes plugins: shadow it
  if (entered) kino.storage.set("supporter", "{}");
  plugin = await import("../src/plugin.js?scr" + ++n);
  const home = await import("../src/data/home.js");
  home.resetHome();
  const ui = await import("../src/ui/section.js");
  ui.clearTreeCache();
  if (catalogIn) for (let i = 0; i < 100; i++) if ((await plugin.setupRun()).done) break;
  return { home };
}
const merge = (st, r) => ({ ...st, ...((r && r.state) || {}) });
const ev = (name, state, extra = {}, device = "phone") => plugin.screenEvent({ name, state, route, device, ...extra });
const view = (state, device = "phone", r = route, inst = installed) => plugin.screen({ state, device, installed: inst, route: r });
const nodes = (t, out = []) => {
  if (Array.isArray(t)) { for (const x of t) nodes(x, out); return out; }
  if (!t || typeof t !== "object") return out;
  if (typeof t.type === "string") out.push(t);
  for (const v of Object.values(t)) if (v && typeof v === "object") nodes(v, out);
  return out;
};
const keys = (t) => nodes(t).map((x) => x.key);
const txt = (t) => JSON.stringify(t);
const everyOf = (tree) => [].concat(tree.every || []);
const isNew = (tree) => keys(tree).includes("cine");
async function opened(device) { // open, then the home loads on its timer
  let st = merge({}, await ev("open", {}, {}, device));
  for (let i = 0; i < 3 && st.homeLoad; i++) st = merge(st, await ev("homeTick", st, {}, device));
  return st;
}

test("an entered install with a catalog: the new UI, the home loaded on its timer, never std's tabs", async () => {
  await boot();
  let st = merge({}, await ev("open", {}));
  assert.equal(st.ready, true); assert.equal(st.homeLoad, true);
  let tree = await view(st);
  assert.ok(isNew(tree)); assert.ok(!keys(tree).includes("tabs"));
  assert.ok(everyOf(tree).some((e) => e.event === "homeTick" && e.ms === 1000));
  assert.ok(everyOf(tree).every((e) => e.event === "homeTick"), "no import tick while a home load is due");
  st = merge(st, await ev("homeTick", st));
  assert.equal(st.homeLoad, false); assert.equal(st.homeFailed, false);
  tree = await view(st);
  assert.ok(txt(tree).includes("Recién agregadas a HDFull"));
  assert.deepEqual(everyOf(tree), []);
});

test("loadHome failing: the retry banner over no blank screen; Retry loads again under a new timer name", async () => {
  await boot();
  let st = merge({}, await ev("open", {}));
  ctl.fail = true;
  st = merge(st, await ev("homeTick", st));
  assert.equal(st.homeFailed, true); assert.equal(st.homeLoad, false);
  let tree = await view(st);
  assert.ok(nodes(tree).some((x) => x.type === "MaterialBanner" && x.action && x.action.onTap === "homeRetry"));
  assert.ok(isNew(tree));
  st = merge(st, await ev("homeRetry", st));
  assert.equal(st.homeLoad, true); assert.equal(st.homeFailed, false); assert.equal(st.homeGen, 1);
  assert.ok(everyOf(await view(st)).some((e) => e.event === "homeTick.1"));
  ctl.fail = false;
  st = merge(st, await ev("homeTick.1", st));
  assert.equal(st.homeFailed, false);
  assert.ok(txt(await view(st)).includes("Recién agregadas a HDFull"));
});

test("nav.kind.m / nav.cat.1 / nav.seen draw their sections", async () => {
  await boot();
  let st = await opened();
  for (const id of ["kind.m", "kind.s", "cat.1", "seen", "home"]) {
    st = merge(st, await ev("nav." + id, st));
    assert.equal(st.section, id);
    const tree = await view(st);
    assert.ok(isNew(tree), id);
    if (id !== "seen") assert.equal(nodes(tree).find((x) => x.key === "chip." + id).background, "primary", id + " is the current chip");
  }
  st = merge(st, await ev("nav.seen", st));
  assert.ok(keys(await view(st)).includes("seenTitle"));
});

test("TV: the tabs, nav with a value, and the Más menu with Seguir viendo and Ajustes", async () => {
  await boot({ device: "tv" });
  let st = await opened("tv");
  let tree = await view(st, "tv");
  const tabs = nodes(tree).find((x) => x.key === "tvTabs");
  assert.deepEqual(tabs.tabs.map((x) => x.value), ["home", "kind.m", "kind.s", "cat.1", "menu"]);
  st = merge(st, await ev("nav", st, { value: "kind.s" }, "tv"));
  assert.equal(st.section, "kind.s");
  st = merge(st, await ev("nav", st, { value: "menu" }, "tv"));
  assert.equal(st.section, "menu");
  tree = await view(st, "tv");
  assert.ok(keys(tree).includes("menu-seen") && keys(tree).includes("menu-settings"));
  assert.ok(!keys(tree).includes("menu-kind.m"), "the tabs are not repeated");
});

test("openSettings goes to std's settings; the settings route draws std, not the new UI", async () => {
  await boot();
  const st = await opened();
  const r = await ev("openSettings", st);
  assert.ok(r && (r.route || r.go || r.state), JSON.stringify(r));
  const tree = await view(st, "phone", { name: "settings", params: {} });
  assert.ok(!isNew(tree));
});

test("resolver missing: std's install gate", async () => {
  await boot();
  const st = await opened();
  const tree = await view(st, "phone", route, { [RESOLVER]: false });
  assert.ok(nodes(tree).some((x) => x.onPressed && x.onPressed.go && x.onPressed.go.installPlugin));
  assert.ok(!isNew(tree));
});

test("search while importing: the bar sends searchWait, which toasts the percent", async () => {
  await boot();
  const st = { ...(await opened()), importing: true, cursor: 50, total: 200 };
  const bar = nodes(await view(st)).find((x) => x.key === "searchButton");
  assert.equal(bar && bar.onPressed, "searchWait");
  const r = await ev("searchWait", st);
  assert.equal(r.toast.text, "Espera a que termine de importarse el catálogo (25 %). La búsqueda se activa al terminar.");
  assert.equal(r.toast.role, "info");
  const idle = nodes(await view(await opened())).find((x) => x.key === "searchButton");
  assert.notEqual(idle.onPressed, "searchWait");
});

test("0.8.x upgrade with a catalog: the new UI from the catalog; browse1:* and a v1 preHome are removed once", async () => {
  await boot();
  kino.storage.set("browse1:movies", "{}"); kino.storage.set("browse1:series", "{}");
  kino.storage.set("preHome", JSON.stringify({ v: 1, at: 1, tabs: { movies: { rows: [{ id: "x", items: [] }] } } }));
  const st = merge({}, await ev("open", {}));
  assert.ok(!kino.storage.keys().some((k) => k.startsWith("browse1:")));
  assert.equal(kino.storage.get("preHome"), null);
  assert.equal(st.homeLoad, true);
  assert.ok(isNew(await view(st)));
});

test("resolve notes the title: it is the first card of Seguir viendo", async () => {
  const { home } = await boot();
  const s = await plugin.resolve("m:3");
  assert.equal(s.url, "https://cdn.example/v.m3u8");
  await plugin.resolve("e:2:1:1"); // an episode notes its series
  home.resetHome();
  let st = merge({}, await ev("open", {}));
  st = merge(st, await ev("homeTick", st));
  const d = home.readHome();
  assert.deepEqual(d.rows.find((r) => r.id === "seen").items.map((c) => c.ref), ["s:2", "m:3"]);
  st = merge(st, await ev("nav.seen", st));
  assert.ok(txt(await view(st)).includes("seenGrid"));
});

test("every row ref the home produces is one browse() understands", async () => {
  const { home } = await boot();
  const d = await home.loadHome();
  const refs = [...new Set(d.rows.map((r) => r.ref).filter(Boolean))];
  assert.ok(refs.length > 5);
  for (const ref of refs) {
    const page = await plugin.browse(ref);
    assert.ok(page && Array.isArray(page.items), ref);
  }
});

test("a refresh (Recargar) reloads the home with a toast; while importing it says it still downloads", async () => {
  await boot();
  let st = await opened();
  const r = await ev("refreshCatalog", st);
  assert.equal(r.toast.role, "info"); assert.equal(r.state.homeLoad, true);
  const busy = await ev("refreshCatalog", { ...st, importing: true, cursor: 1, total: 9 });
  assert.match(busy.toast.text, /descargando/i); assert.ok(!busy.state || !busy.state.homeLoad);
});
