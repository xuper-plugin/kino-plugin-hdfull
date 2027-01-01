// The shortcut to HDFull on the phone's home screen: the window that offers it once, and the home's last line.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";
import { checkScreenTree, checkScreenAnswer } from "../sdk/screen.mjs";
import { homeView } from "../src/ui/home.js";
import { screen, screenEvent } from "../src/plugin.js";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const installed = { "xuper-plugin/kino-plugin-kino-resolver": true };
const route = { name: "main", params: {} };
const CAPS = ["immersive"]; // any: a Kino that sends `caps` is one that can pin (both came in 0.9.94)
const ADD = { addShortcut: true };

/** A device that passed the welcome, with its catalog in: an opening goes straight to the home. */
async function boot() {
  globalThis.kino = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl: async () => new Response("no", { status: 404 }), tmdbFixture: {} }).kino;
  await kino.catalog.upsert([{ id: "m:1", title: "x", data: { c: "Lvabcdef" } }]);
  await screenEvent({ name: "pwEnter", state: {}, route, device: "phone", installed, caps: CAPS });
}
const open = (o = {}) => screenEvent({ name: "open", device: "phone", state: {}, route, installed, caps: CAPS, ...o });
const nodes = (n, out = []) => { if (n && typeof n === "object") { if (n.type) out.push(n); for (const v of Object.values(n)) nodes(v, out); } return out; };
const dropped = (t) => checkScreenTree(JSON.parse(JSON.stringify(t)), "es", undefined, { apiVersion: manifest.apiVersion }).dropped;

test("the window comes once, on a phone, and its buttons do not go through the plugin", async () => {
  await boot();
  assert.equal((await open({ device: "tv" })).dialog, undefined, "a TV has no home screen of icons");
  assert.equal((await open({ caps: undefined })).dialog, undefined, "nor can a Kino older than 0.9.94 pin it");
  const out = await open();
  assert.equal(out.dialog.title, "Agrega HDFull a tu pantalla de inicio");
  assert.deepEqual(checkScreenAnswer(JSON.parse(JSON.stringify(out)), "es", { apiVersion: manifest.apiVersion }).dropped, []);
  // An event's answer waits behind whatever is loading and Kino drops the shortcut after 5 s: the button carries it.
  const taps = nodes(out.dialog.body).filter((n) => n.onPressed).map((n) => n.onPressed);
  assert.deepEqual(taps.map((t) => [t.event, t.go]), [[undefined, ADD], [undefined, undefined]]);
  // Both close it, with a declared window that has to be in the tree under it.
  const off = taps[0].ui[0].open;
  for (const t of taps) assert.deepEqual(t.ui, [{ open: off }, { close: off }]);
  const tree = await screen({ device: "phone", installed, route, caps: CAPS, state: out.state });
  assert.ok(nodes(tree).some((n) => n.key === off && n.type === "AlertDialog"));
  assert.deepEqual(dropped(tree), []);
  assert.equal((await open()).dialog, undefined, "once");
});

test("it waits for another opening: the one that just passed the welcome, Telegram's, the resolver's gate, a catalog on its way, a deep link", async () => {
  await boot();
  assert.equal((await open({ tgAfterPaywall: true })).dialog, undefined);
  assert.equal((await open({ installed: {} })).dialog, undefined);
  assert.equal((await open({ route: { name: "main", args: { id: "m:1" } } })).dialog, undefined);
  kino.storage.set("tgConfig", JSON.stringify({ at: Date.now(), cfg: { enabled: true, welcome: true, button: true, welcomeVersion: 1, url: "https://t.me/Kinoapptv",
    imageTv: "https://x.test/tv.jpg", imagePhone: "https://x.test/phone.jpg" } }));
  const tg = await open();
  assert.ok(tg.state.tg.welcome && !tg.dialog);
  kino.storage.remove("tgConfig");
  kino.storage.set("catAssetRaw", "x"); // an import in flight
  const busy = await open();
  kino.storage.remove("catAssetRaw");
  assert.ok(busy.state.importing && !busy.dialog);
  assert.ok((await open()).dialog, "and it still had its turn");
});

test("the home's last line can always add it, on a phone that can", () => {
  const tile = (o, more) => nodes(homeView({ device: "phone", state: {}, caps: CAPS, ...o }, { at: 1, seenAt: 0, hidden: 0, genre: {}, fresh: [], rows: [] }, more)).find((n) => n.key === "home-pin");
  assert.deepEqual(tile().onTap, { go: ADD });
  assert.equal(tile({ device: "tv" }), undefined);
  assert.equal(tile({ caps: undefined }), undefined);
  assert.equal(tile({}, { section: "kind.m", kind: "m" }), undefined, "only on Inicio");
});
