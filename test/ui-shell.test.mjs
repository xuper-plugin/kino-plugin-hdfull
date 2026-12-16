// The shell: sections, the phone's logo badge and chips, the TV's top tabs, the degraded bar, the menu.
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

import { caps } from "../src/ui/caps.js";
import { LOGO } from "../src/logo.js";
import { shell, navSection, isSection, SECTIONS, navChips, snap, sp } from "../src/ui/shell.js";
import { menuView, fromOf } from "../src/ui/menu.js";
import { nameOf, langsOf } from "../src/ui/names.js";

const body = { type: "Column", key: "b", children: [{ type: "Text", key: "t", text: "x", textEn: "x" }] };

test("SECTIONS: exactly Inicio, Películas, Series, Anime, Seguir viendo", () => {
  assert.deepEqual(SECTIONS.map((s) => [s.id, s.label, s.labelEn]), [
    ["home", "Inicio", "Home"], ["kind.m", "Películas", "Movies"], ["kind.s", "Series", "Series"], ["cat.1", "Anime", "Anime"],
    ["seen", "Seguir viendo", "Continue watching"]]);
});

test("navSection / isSection: only the five sections and the menu", () => {
  for (const id of ["home", "kind.m", "kind.s", "cat.1", "seen", "menu"]) assert.equal(navSection("nav." + id), id);
  for (const n of ["nav.explore", "nav.tv", "nav.radio", "nav.4k", "nav.cat.2", "nav.col", "nav", "home", null, 5]) assert.equal(navSection(n), null, String(n));
  assert.ok(["home", "kind.m", "kind.s", "cat.1", "seen", "menu"].every(isSection));
  assert.ok(!["explore", "col", "cat.2", "tv", ""].some(isSection));
});

test("names: genre names and language letters", () => {
  assert.equal(nameOf("Acción", true), "Acción");
  assert.equal(nameOf("Acción", false), "Action");
  assert.equal(nameOf("anime", true), "Anime");
  assert.equal(nameOf("Algo raro", false), "Algo raro");
  assert.equal(langsOf("SEOL"), "LESO");
  assert.equal(langsOf("xS"), "S");
  assert.equal(langsOf(undefined), "");
});

test("caps / snap / sp: Kino's scales", () => {
  assert.deepEqual(caps(null).insets, { top: 0, bottom: 0, left: 0, right: 0 });
  assert.equal(caps({ caps: ["immersive", "searchHere"] }).searchHere, true);
  assert.equal(snap(100), 120);
  assert.equal(sp(10), 12);
});

test("phone, immersive: the HDFull logo on a badge top-left, Reload and Search, no wordmark and no menu pill", () => {
  const tree = shell(PHONE(), { section: "home", body, inset: false });
  const all = nodes(tree);
  const logo = all.find((n) => n.key === "logo");
  assert.equal(logo.url, LOGO);
  assert.equal(logo.alt, "HDFull");
  assert.equal(logo.aspect, "1:1");
  assert.ok(all.some((n) => n.key === "headerLogo" && n.positioned.top === 45 && n.positioned.left === INSETS.left + 12));
  assert.ok(all.some((n) => n.key === "searchButton") && all.some((n) => n.key === "refreshButton"));
  assert.ok(!all.some((n) => n.key === "wordmark" || /MEGAVIDEO|FYLMOTV/.test(JSON.stringify(n))));
  assert.equal(tree.immersive, true);
  assert.deepEqual(check(tree).dropped, []);
  noBad(tree);
});

test("navChips: one chip per section, the current one in the primary color, each sending nav.<id>", () => {
  const chips = nodes(navChips("kind.s")).filter((n) => n.key && n.key.startsWith("chip."));
  assert.deepEqual(chips.map((n) => n.onTap), ["nav.home", "nav.kind.m", "nav.kind.s", "nav.cat.1", "nav.seen"]);
  assert.deepEqual(chips.map((n) => n.background), ["surface", "surface", "primary", "surface", "surface"]);
});

test("search: Kino's own, narrowed here when it can", () => {
  const find = (c) => nodes(shell({ device: "phone", caps: ["immersive", ...c], insets: INSETS }, { body })).find((n) => n.key === "searchButton").onPressed;
  assert.deepEqual(find([]), { go: { searchScreen: true } });
  assert.deepEqual(find(["searchHere"]), { go: { search: { q: "" } } });
});

test("phone, degraded: one merged bar with the logo, Reload, Search and Settings", () => {
  const tree = shell({ device: "phone" }, { section: "home", body });
  assert.equal(tree.appBar.mergeWithKinoBar, true);
  assert.equal(tree.appBar.title.alt, "HDFull");
  assert.deepEqual(tree.appBar.actions.map((a) => a.key), ["refreshButton", "searchButton", "settingsButton"]);
  assert.deepEqual(check(tree).dropped, []);
});

test("TV: tabs are Inicio, Películas, Series, Anime and Más; the logo leads; the section is selected", () => {
  for (const c of [["immersive"], []]) {
    const tree = shell(TV({}, c), { section: "kind.s", body, inset: false });
    const tabs = nodes(tree).find((n) => n.type === "tabs");
    assert.deepEqual(tabs.tabs.map((t) => t.value), ["home", "kind.m", "kind.s", "cat.1", "menu"]);
    assert.deepEqual(tabs.tabs.map((t) => t.label), ["Inicio", "Películas", "Series", "Anime", "Más"]);
    assert.equal(tabs.value, "kind.s");
    assert.equal(nodes(tree).find((n) => n.key === "tvBrand").alt, "HDFull");
    assert.deepEqual(check(tree).dropped, []);
    noBad(tree);
  }
  assert.ok(!("value" in nodes(shell(TV(), { section: "seen", body })).find((n) => n.type === "tabs")), "a section with no tab sends no value");
});

test("menuView: the phone lists every section and Ajustes; the TV's Más lists Seguir viendo and Ajustes", () => {
  const p = nodes(menuView(PHONE({ from: "kind.m" }))).filter((n) => n.type === "ListTile");
  assert.deepEqual(p.map((n) => n.onTap), ["nav.home", "nav.kind.m", "nav.kind.s", "nav.cat.1", "nav.seen", "openSettings"]);
  assert.ok(p.find((n) => n.key === "menu-kind.m").trailing, "the section it came from is marked");
  const t = menuView(TV({ from: "cat.1" }));
  assert.deepEqual(nodes(t).filter((n) => n.type === "ListTile").map((n) => n.onTap), ["nav.seen", "openSettings"]);
  assert.equal(t.onBack, "nav.cat.1");
  assert.deepEqual(check(t).dropped, []);
  noBad(t);
  assert.equal(fromOf({ from: "explore" }), "home");
  assert.equal(fromOf({ from: "seen" }), "seen");
});
