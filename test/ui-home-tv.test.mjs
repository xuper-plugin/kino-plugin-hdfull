// The TV's home: the focused title's backdrop and text in slots (focusDetails) or fixed, the rows below, the top tabs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkScreenTree, countNodes } from "../sdk/screen.mjs";

const fixture = () => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "homedata.json"), "utf8"));
const nodes = (t, out = []) => {
  if (Array.isArray(t)) { for (const x of t) nodes(x, out); return out; }
  if (!t || typeof t !== "object") return out;
  if (typeof t.type === "string") out.push(t);
  for (const v of Object.values(t)) if (v && typeof v === "object") nodes(v, out);
  return out;
};
const check = (tree) => checkScreenTree(tree, "es", undefined, { apiVersion: 35 });
const INSETS = { top: 37, bottom: 24, left: 8, right: 12 };
const PHONE = (state = {}) => ({ device: "phone", state, caps: ["immersive", "focusDetails"], insets: INSETS });
const TV = (state = {}, caps = ["immersive", "focusDetails"]) => ({ device: "tv", state, caps, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
const BAD = /live|radio|fourk|col|pin|mood/i; // nothing of FYLMOTV's live TV, radio, 4K, Colecciones, pin invite or moods
const noBad = (tree) => assert.deepEqual(nodes(tree).filter((n) => typeof n.key === "string" && BAD.test(n.key)).map((n) => n.key), []);
const noSeen = (d) => ({ ...d, rows: d.rows.filter((r) => r.id !== "seen") });
import { tvHomeView, focusDataOf } from "../src/ui/tv.js";
import { homeView } from "../src/ui/home.js";

test("focusDataOf: backdrop, title, line with languages, the card's own ref; the logo only when asked", () => {
  const d = fixture();
  const c = d.rows[0].items[0];
  const f = focusDataOf(d, c);
  assert.deepEqual(f, { backdrop: "https://img.test/b/m1.jpg", title: "Pelicula 1", titleEn: "Pelicula 1", subtitle: "Película · 2021 · Acción · Latino · Castellano",
    subtitleEn: "Movie · 2021 · Action · Latin Spanish · Castilian", ref: "m:1", kind: "movie", id: "m1" });
  assert.equal(focusDataOf(d, c, true).logo, "https://img.test/logo/m1.png");
  assert.ok(!("backdrop" in focusDataOf(d, d.rows[0].items[1])), "m:2 has no backdrop");
});

test("tvHomeView with focusDetails: slots Kino fills, every card carries focusData, no Ver más card, the tree is valid", () => {
  const tree = tvHomeView(TV(), fixture());
  const all = nodes(tree);
  assert.ok(all.some((n) => n.focusSlot === "backdrop") && all.some((n) => n.focusSlot === "title") && all.some((n) => n.focusSlot === "subtitle"));
  const cards = all.filter((n) => n.type === "titleCard");
  assert.ok(cards.length > 10 && cards.every((n) => n.focusData && n.focusData.ref));
  assert.ok(!all.some((n) => /-more$/.test(n.key || "")), "no FYLMOTV 'Ver más' art card");
  assert.ok(all.some((n) => n.key === "top10") && all.some((n) => n.key === "tvNav"));
  assert.equal(all.find((n) => n.type === "tabs").tabs.length, 5);
  assert.deepEqual(check(tree).dropped, []);
  assert.ok(countNodes(tree) <= 1200, "node count: " + countNodes(tree));
  noBad(tree);
});

test("tvHomeView without focusDetails: the first slide's backdrop and title are fixed, rails are Kino's titleRail", () => {
  const tree = tvHomeView(TV({}, ["immersive"]), fixture());
  const all = nodes(tree);
  assert.ok(!all.some((n) => n.focusSlot || n.focusData));
  assert.equal(all.find((n) => n.key === "tvLogo").alt, "Pelicula 1", "m:1 has a title logo");
  assert.equal(nodes(tvHomeView(TV({}, ["immersive"]), { ...fixture(), logo: {} })).find((n) => n.key === "tvTitle").text, "Pelicula 1");
  assert.equal(all.find((n) => n.key === "tvBackdrop").url, "https://img.test/b/m1.jpg");
  assert.ok(all.some((n) => n.type === "titleRail" && n.key === "rail-recent" && n.ref === "browse:recent"));
  assert.deepEqual(check(tree).dropped, []);
});

test("tvHomeView: no data falls back to the loading view; the import banner tops the rows", () => {
  assert.equal(tvHomeView(TV(), null).every.event, "homeTick");
  const tree = tvHomeView(TV({ importing: true, importPct: 10, importTitles: 5, importTotal: 50 }), fixture());
  assert.equal(nodes(tree).find((n) => n.key === "tvRows").children[0].key, "importing");
  assert.deepEqual(check(tree).dropped, []);
  assert.equal(homeView(TV(), fixture()).body.children.length > 0, true);
});

test("tvHomeView: a section keeps its own selected tab and goes Back to Inicio", () => {
  const tree = tvHomeView(TV(), fixture(), { section: "kind.m", kind: "m" });
  assert.equal(nodes(tree).find((n) => n.type === "tabs").value, "kind.m");
  assert.equal(tree.onBack, "nav.home");
});
