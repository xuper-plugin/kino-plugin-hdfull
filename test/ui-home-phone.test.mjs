// The phone's home: hero carousel, Top 10, the rows' order, the load timer and the import / failure / loading states.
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
import { heroSlides, heroView } from "../src/ui/hero.js";
import { top10, homeRows, railNode } from "../src/ui/rows.js";
import { homeView, isHomeTick, homeTickEvent, nextHomeGen, importingRows, sectionRoot } from "../src/ui/home.js";

const seenRow = { id: "seen", title: "Seguir viendo", titleEn: "Continue watching", items: [
  { id: "s100", ref: "s:100", title: "Serie 100", kind: "series", year: 2021, poster: "https://img.test/p/x.jpg", backdrop: "https://img.test/b/x.jpg", ids: { tmdb: 1100 }, badges: ["T1 · E2"] }] };
const withSeen = () => { const d = fixture(); d.rows.unshift(seenRow); return d; };

test("heroSlides: at most 5, only titles with a backdrop, from the curated row, with the line about each", () => {
  const s = heroSlides(noSeen(withSeen()));
  assert.equal(s.length, 5);
  assert.ok(s.every((x) => x.backdrop));
  assert.deepEqual(s.map((x) => x.ref), ["m:1", "m:3", "m:4", "m:5", "m:6"], "m:2 has no backdrop");
  assert.equal(s[0].tag, "TENDENCIA #1");
  assert.equal(s[0].sub, "Película · 2021 · Acción");
  assert.equal(s[0].subEn, "Movie · 2021 · Action");
  assert.equal(s[0].langs, "Latino · Castellano");
  assert.equal(s[0].logo, "https://img.test/logo/m1.png");
});

test("heroSlides: with history it is the history; a kind keeps its titles; no curated row falls back to fresh", () => {
  const h = heroSlides(withSeen());
  assert.deepEqual(h.map((x) => [x.ref, x.tag]), [["s:100", "SIGUE VIENDO"]]);
  assert.ok(!h[0].sub.includes("E2"), "no badge suffix: HDFull's badges are languages");
  const lc = withSeen(); lc.rows[0] = { ...seenRow, items: [{ ...seenRow.items[0], badges: ["Latino"] }] };
  const [slide] = heroSlides(lc);
  assert.ok(!/Latino/.test(slide.sub + slide.subEn), "a language badge is not repeated in the hero line");
  assert.deepEqual(heroSlides(noSeen(fixture()), "s").map((x) => x.ref), ["s:7", "s:8", "s:9", "s:10", "s:11"]);
  const f = heroSlides({ ...fixture(), rows: [] });
  assert.equal(f[0].tag, "NUEVO");
  assert.deepEqual(f.map((x) => x.ref), ["m:30", "m:31", "m:32", "m:33", "m:34"]);
  assert.deepEqual(heroSlides(null), []);
});

test("top10: the first 10 of the curated row, nothing when there are fewer", () => {
  assert.deepEqual(top10(fixture()).map((c) => c.ref).slice(0, 3), ["m:1", "m:2", "m:3"]);
  assert.equal(top10(fixture()).length, 10);
  const d = fixture();
  d.rows[0].items = d.rows[0].items.slice(0, 9);
  assert.deepEqual(top10(d), []);
});

test("homeRows: Seguir viendo (wide) when the hero does not show it, Top 10, then the plain rows; curated and sec.* rows are not rows", () => {
  const d = withSeen();
  assert.deepEqual(homeRows(d).map((n) => n.key), ["top10", "rail-recent", "rail-recentTv", "rail-animeAiring", "rail-anime", "rail-animeMovies"]);
  const d2 = { ...withSeen(), rows: withSeen().rows.map((r) => (r.id === "seen" ? { ...r, items: [{ ...r.items[0], backdrop: undefined }] } : r)) };
  const first = homeRows(d2)[0];
  assert.equal(first.key, "rail-seen", "no backdrop to show in the hero: the row stays");
  assert.deepEqual(homeRows(null), []);
  assert.ok(railNode(d.rows.find((r) => r.id === "recent")).ref === "browse:recent");
});

test("homeView: nav chips first, the hero, the rows, the end gap; the tree is valid and has no live/radio/4K/Colecciones/pin/mood", () => {
  const tree = homeView(PHONE(), fixture());
  const scroll = tree.body.children.find((n) => n.key === "home-scroll");
  assert.equal(scroll.children[0].key, "hero5");
  const col = scroll.children[1];
  assert.deepEqual(col.children.map((n) => n.key), ["navChips", "top10", "rail-recent", "rail-recentTv", "rail-animeAiring", "rail-anime", "rail-animeMovies"]);
  assert.equal(scroll.children[2].key, "homeEnd");
  assert.deepEqual(check(tree).dropped, []);
  const norm = check(tree).tree;
  assert.ok(countNodes(norm) > 50 && countNodes(norm) <= 600, "node count: " + countNodes(norm));
  const depth = (n, d = 1) => Math.max(d, ...Object.values(n).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v) => v && typeof v === "object").map((v) => (typeof v.type === "string" ? depth(v, d + 1) : depth(v, d))));
  assert.ok(depth(tree) <= 8, "depth " + depth(tree));
  assert.ok(nodes(tree).filter((n) => n.animate).length <= 24);
  noBad(tree);
  const nums = nodes(col.children[1]).filter((n) => n.key && n.key.startsWith("topN-"));
  assert.equal(nums.length, 10);
  assert.ok(nums.every((n) => n.type === "Image" && n.url.startsWith("data:image/png")));
});

test("homeView: a tap on a card opens its title; the hero buttons play / open it", () => {
  const all = nodes(homeView(PHONE(), fixture()));
  assert.deepEqual(all.find((n) => n.key === "watch-m1").onPressed, { go: { play: { ref: "m:1", kind: "movie", id: "m1", title: "Pelicula 1" } } });
  assert.deepEqual(all.find((n) => n.key === "top-m1").onTap, { go: { title: { ref: "m:1", kind: "movie", id: "m1", title: "Pelicula 1" } } });
});

test("homeView on a degraded phone: the same rows under a merged bar", () => {
  const tree = homeView({ device: "phone", state: {} }, fixture());
  assert.ok(tree.appBar && !tree.immersive);
  assert.deepEqual(check(tree).dropped, []);
});

test("the load timer: the events of a generation, and Retry moves to the next", () => {
  assert.equal(homeTickEvent({}), "homeTick");
  assert.equal(homeTickEvent({ homeGen: 2 }), "homeTick.2");
  assert.equal(nextHomeGen({ homeGen: 2 }), 3);
  assert.ok(isHomeTick("homeTick") && isHomeTick("homeTick.7") && !isHomeTick("homeTickX") && !isHomeTick("nav.home"));
  assert.deepEqual(sectionRoot({ homeLoad: true, homeGen: 1 }, "home"), { every: { ms: 1000, event: "homeTick.1" } });
  assert.deepEqual(sectionRoot({}, "kind.m"), { onBack: "nav.home" });
  assert.deepEqual(sectionRoot({}, "kind.m", true), { every: { ms: 1000, event: "homeTick" }, onBack: "nav.home" });
});

test("no data: skeletons and the timer; failed: a retry banner; never a blank screen", () => {
  const wait = homeView(PHONE(), null);
  assert.equal(wait.every.event, "homeTick");
  const all = nodes(wait);
  assert.ok(all.some((n) => n.key === "heroSkeleton") && all.some((n) => n.key === "skel1") && all.some((n) => n.key === "navChips"));
  assert.deepEqual(check(wait).dropped, []);
  const failed = homeView(PHONE({ homeFailed: true }), null);
  assert.ok(!failed.every);
  assert.equal(nodes(failed).find((n) => n.key === "loadFailed").action.onTap, "homeRetry");
  assert.deepEqual(check(failed).dropped, []);
});

test("importingRows: the banner while the catalog downloads (state flags), the moving bar while it updates, nothing otherwise", () => {
  assert.deepEqual(importingRows({}), []);
  assert.deepEqual(importingRows(null), []);
  const imp = nodes(importingRows({ importing: true, importPct: 42, importTitles: 2397, importTotal: 10000 }));
  assert.equal(imp.find((n) => n.key === "importingText").text, "Descargando catálogo… 42 %");
  assert.equal(imp.find((n) => n.key === "importingBar").value, 0.42);
  assert.equal(imp.find((n) => n.key === "importingCount").text, "2.397 de 10.000 títulos");
  const upd = nodes(importingRows({ updating: true }));
  assert.ok(!("value" in upd.find((n) => n.key === "importingBar")));
  const tree = homeView(PHONE({ importing: true, importPct: 5, importTitles: 1, importTotal: 20 }), fixture());
  assert.ok(nodes(tree).some((n) => n.key === "importing"));
  assert.deepEqual(check(tree).dropped, []);
});

test("heroView: one slide alone, else a pager keyed by its count", () => {
  const s = heroSlides(noSeen(fixture()));
  assert.equal(heroView(PHONE(), s).key, "hero5");
  assert.equal(heroView(PHONE(), [s[0]]).key, "slide-m1");
});

test("a hero logo that does not load falls back to the title text (never an empty grey box)", async () => {
  const { homeView } = await import("../src/ui/home.js");
  const tree = homeView(PHONE(), fixture(), { section: "home" });
  const logos = nodes(tree).filter((n) => typeof n.key === "string" && n.key.startsWith("slideLogo-"));
  assert.ok(logos.length > 0, "the fixture has hero logos");
  for (const l of logos) {
    assert.equal(l.fallback && l.fallback.type, "Text", l.key);
    assert.ok(l.fallback.text && l.fallback.text === l.alt, l.key);
  }
  assert.deepEqual(check(tree).dropped || [], []);
});
