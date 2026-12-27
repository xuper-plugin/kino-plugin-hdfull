// The Telegram welcome and floating button (std/telegram.js, golden copy in _standard/src/std) behind the owner's switch, around
// HDFull's own welcome: the paywall goes first; the Telegram welcome waits for a later opening over the drawn home.
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";
import { checkScreenTree, checkScreenAnswer } from "../sdk/screen.mjs";
import { dropPreHome } from "../src/prehome.js";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const CONFIG = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/config.json";
const TG = "https://t.me/Kinoapptv";
const RESOLVER = "xuper-plugin/kino-plugin-kino-resolver";
const installed = { [RESOLVER]: true };
const route = { name: "main", params: {} };
const ON = { enabled: true, welcome: true, button: true, welcomeVersion: 1, url: TG,
  imageTv: "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-tv.jpg",
  imagePhone: "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-phone.jpg", exclude: [] };
const fam = (id, title) => ({ id, title, ref: "browse:recent", items: [{ id: "m900", ref: "m:900", title: "Famili " + title, kind: "movie", poster: "https://image.tmdb.org/t/p/w342/x.jpg", ids: { tmdb: 900 } }] });
const preFile = { v: 2, at: 1, tabs: { movies: { rows: [fam("browse:recent", "Peliculas")] }, series: { rows: [fam("browse:recentTv", "Series")] }, home: { at: 1, rows: [fam("home.1", "Inicio")], fresh: [], genre: {} } } };

let telegram = ON, n = 0, plugin;
const fetchImpl = async (url) => {
  const u = String(url);
  if (u === CONFIG) return telegram ? new Response(JSON.stringify({ telegram }), { status: 200 }) : new Response("no", { status: 503 });
  if (u === BASE + "home-screen.json.gz") return new Response(gzipSync(JSON.stringify(preFile)), { status: 200 });
  return new Response("nope", { status: 404 });
};
async function boot(tg = ON) {
  telegram = tg;
  globalThis.kino = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl, tmdbFixture: {} }).kino;
  dropPreHome();
  await kino.catalog.upsert([{ id: "m:1", title: "x", data: { c: "Lvabcdef" } }]);
  plugin = await import("../src/plugin.js?tg" + ++n);
}
const nodes = (t, out = []) => {
  if (Array.isArray(t)) { for (const x of t) nodes(x, out); return out; }
  if (!t || typeof t !== "object") return out;
  if (typeof t.type === "string") out.push(t);
  for (const v of Object.values(t)) if (v && typeof v === "object") nodes(v, out);
  return out;
};
const opensWelcome = (a) => !!(a && a.state && a.state.tg && a.state.tg.welcome === true);
const isWelcome = (t) => !!t && !!t.body && t.body.key === "tgWelcome";
const TITLE = "Vas a salir al grupo de Telegram oficial de Kino";
const evArg = (name, state, arg, device = "phone") => plugin.screenEvent({ name, state, arg, route, device, installed });
const hasTg = (t) => nodes(t).some((x) => x.type === "FloatingActionButton" || x.key === "tgWelcome");
const view = (state, device = "phone", r = route) => plugin.screen({ state, device, installed, route: r });
const ev = (name, state, device = "phone") => plugin.screenEvent({ name, state, route, device, installed });
const clean = (t) => checkScreenTree(JSON.parse(JSON.stringify(t)), "es", undefined, { apiVersion: manifest.apiVersion }).dropped;

test("the paywall goes first: no welcome and no button over it", async () => {
  await boot();
  const a = await ev("open", {});
  assert.ok(!opensWelcome(a));
  assert.equal(a.state.tg, undefined);
  assert.ok(!hasTg(await view(a.state)));
});

test("Ingresar never shows the Telegram welcome; the next opening does, in place of the home, until Continuar; the button stays", async () => {
  await boot();
  const entered = await ev("pwEnter", {});
  assert.ok(!opensWelcome(entered), "not in the opening that passed the paywall");
  assert.equal(kino.storage.get("tgSeen"), null);
  const later = await ev("open", { ...entered.state });
  assert.ok(opensWelcome(later), "a later opening shows it");
  assert.equal(later.ui, undefined, "no pop-up");
  assert.equal(kino.storage.get("tgSeen"), null, "the open does not mark it");
  const st = { ...entered.state, ...later.state };
  const welcome = await view(st);
  assert.ok(isWelcome(welcome), "the home IS the welcome while due");
  assert.equal(welcome.floatingActionButton, undefined);
  assert.deepEqual(clean(welcome), []);
  const closed = await evArg("tgJoin", st, "close");
  assert.equal(closed.state.tg.welcome, false);
  assert.ok(kino.storage.get("tgSeen"), "seen on Continuar");
  const after = { ...st, ...closed.state };
  const home = await view(after);
  assert.ok(!isWelcome(home));
  assert.equal(home.floatingActionButton.key, "tgFab");
  assert.deepEqual(home.floatingActionButton.onPressed, { go: { url: { href: TG, title: TITLE } } });
  assert.deepEqual(clean(home), []);
  assert.ok(!opensWelcome(await ev("open", { ...entered.state })), "never again");
  const j = await evArg("tgJoin", after, "join");
  assert.deepEqual(j.go, { url: { href: TG, title: TITLE } });
  assert.deepEqual(checkScreenAnswer(JSON.parse(JSON.stringify(j)), "es", {}).dropped, []);
});

test("TV: the welcome is the home (16:9 picture, Continuar focused), then the home, with no floating button", async () => {
  await boot();
  const entered = await ev("pwEnter", {}, "tv");
  const later = await ev("open", { ...entered.state }, "tv");
  const st = { ...entered.state, ...later.state };
  const welcome = await view(st, "tv");
  assert.ok(isWelcome(welcome));
  assert.equal(nodes(welcome).find((x) => x.type === "Image").aspect, "16:9");
  assert.equal(nodes(welcome).find((x) => x.key === "tgClose").autofocus, true);
  assert.deepEqual(clean(welcome), []);
  const closed = await evArg("tgJoin", st, "close", "tv");
  const home = await view({ ...st, ...closed.state }, "tv");
  assert.ok(!home.floatingActionButton && !nodes(home).some((x) => x.key === "tgFab"));
  assert.deepEqual(clean(home), []);
});

test("switch off or never read: nothing; settings never get them", async () => {
  for (const tg of [{ ...ON, enabled: false }, null]) {
    await boot(tg);
    const entered = await ev("pwEnter", {});
    const later = await ev("open", { ...entered.state });
    assert.ok(!opensWelcome(later));
    assert.ok(!hasTg(await view({ ...entered.state, ...later.state })));
  }
  await boot();
  const entered = await ev("pwEnter", {});
  const later = await ev("open", { ...entered.state });
  assert.ok(!hasTg(await view({ ...entered.state, ...later.state }, "phone", { name: "settings", params: {} })));
});

test("a later opening shows the welcome even while the catalog is still downloading (round 3: it is only drawn with the home)", async () => {
  await boot();
  await kino.catalog.clear();
  const entered = await ev("pwEnter", {});
  const later = await ev("open", { ...entered.state });
  assert.ok(later.state.downloading, "the catalog is still downloading");
  assert.ok(opensWelcome(later), "allowed as soon as the paywall is passed");
  assert.equal(later.ui, undefined, "no pop-up");
});
