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
import { sectionView } from "../src/ui/section.js";

const depth = (n, d = 1) => Math.max(d, ...Object.values(n).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v) => v && typeof v === "object").map((v) => (typeof v.type === "string" ? depth(v, d + 1) : depth(v, d))));
const SLOTS = ["backdrop", "title", "subtitle"];
const ZERO = { top: 0, bottom: 0, left: 0, right: 0 };
const ON = ["immersive", "focusDetails"];

/** Every row of HDFull's data: home.1..3, recent, recentTv, pop.m, pop.s, the three anime lists, 12 genre rows per kind and the history. */
function fullSet() {
  const d = fixture();
  const mk = (kind, n) => ({ id: (kind === "series" ? "s" : "m") + n, ref: (kind === "series" ? "s:" : "m:") + n, title: `T${n}`, kind, year: 2022,
    poster: `https://img.test/p/${n}.jpg`, backdrop: `https://img.test/b/${n}.jpg`, ids: { tmdb: n } });
  const items = (kind, a) => Array.from({ length: 12 }, (_, i) => mk(kind, a + i));
  const row = (id, title, list, ref) => ({ id, title, titleEn: title, ...(ref ? { ref } : {}), items: list });
  const GEN = ["Acción", "Aventura", "Animación", "Comedia", "Crimen", "Drama", "Familia", "Fantasía", "Historia", "Terror", "Misterio", "Romance"];
  d.rows = [
    row("seen", "Seguir viendo", items("series", 300)),
    ...d.rows.filter((r) => /^home\./.test(r.id)),
    row("recent", "Recién agregadas a HDFull", items("movie", 400), "browse:recent"),
    row("recentTv", "Series recién agregadas", items("series", 420), "browse:recentTv"),
    row("pop.m", "Películas populares", items("movie", 440), "browse:popular"),
    row("pop.s", "Series populares", items("series", 460), "browse:popularTv"),
    row("cat.1.airing", "Anime en emisión", items("series", 480), "browse:animeAiring"),
    row("cat.1.top", "Anime mejor valorado", items("series", 500), "browse:anime"),
    row("cat.1.movies", "Películas de anime", items("movie", 520), "browse:animeMovies"),
    ...GEN.map((g, i) => row("sec.m.genre." + g, g, items("movie", 600 + i * 20), "browse:genre:" + g)),
    ...GEN.map((g, i) => row("sec.s.genre." + g, g, items("series", 900 + i * 20), "browse:genre:" + g)),
  ];
  for (const r of d.rows.filter((x) => x.id.startsWith("cat.1."))) for (const c of r.items) d.genre[c.id] = "anime";
  return d;
}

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
  const cards = all.filter((n) => n.type === "titleCard" && !/-more$/.test(n.key));
  assert.ok(cards.length > 10 && cards.every((n) => n.focusData && n.focusData.ref));
  const more = all.filter((n) => /-more$/.test(n.key || ""));
  assert.equal(more.length, 2, "Ver todo on the rows that have a ref (recent, recentTv; the anime rows of the fixture have none)");
  assert.ok(more.every((n) => n.type === "titleCard" && n.item.title === "Ver todo" && !n.item.poster && !n.focusData));
  assert.deepEqual(more.map((n) => n.onTap.go.browse.ref).slice(0, 2), ["browse:recent", "browse:recentTv"]);
  const scrolls = all.filter((n) => n.type === "SingleChildScrollView" && /^rail-.*-row$/.test(n.key || ""));
  assert.ok(scrolls.filter((r) => r.children[r.children.length - 1].key.endsWith("-more")).length === 2, "it is the LAST card of its row");
  assert.ok(all.some((n) => n.key === "top10") && all.some((n) => n.key === "tvNav"));
  assert.equal(all.find((n) => n.type === "tabs").tabs.length, 5);
  const r1 = check(tree);
  assert.deepEqual(r1.dropped, []);
  assert.ok(countNodes(r1.tree) <= 600, "node count: " + countNodes(r1.tree));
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

test("a full set of rows on the TV stays within Kino's limits (600 nodes on the normalized tree, depth, 24 animated), home and sections", () => {
  const d = fullSet();
  for (const [label, tree] of [["home", tvHomeView(TV(), d)], ["kind.m", sectionView(TV(), d, "kind.m")], ["kind.s", sectionView(TV(), d, "kind.s")], ["cat.1", sectionView(TV(), d, "cat.1")]]) {
    const r = check(tree);
    assert.deepEqual(r.dropped, [], label);
    const n = countNodes(r.tree);
    assert.ok(n > 50 && n <= 600, `${label}: nodes ${n}`);
    assert.ok(nodes(tree).filter((x) => x.animate).length <= 24);
    assert.ok(depth(tree) <= 8, `${label}: depth ${depth(tree)}`);
  }
  assert.ok(countNodes(check(tvHomeView(TV(), fixture())).tree) > 50, "countNodes walks the normalized tree");
});

test("focusDetails on: exactly one node per focus slot, each row card is a focusable titleCard (no titleRail), keys unique", () => {
  const all = nodes(tvHomeView(TV(), fullSet()));
  for (const slot of SLOTS) assert.equal(all.filter((n) => n.focusSlot === slot).length, 1, slot);
  assert.equal(all.find((n) => n.focusSlot === "backdrop").type, "Image");
  assert.equal(all.find((n) => n.focusSlot === "title").type, "Text");
  assert.ok(!all.some((n) => n.type === "titleRail" || n.type === "titleGrid"));
  const keys = all.map((n) => n.key).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length, "unique keys");
  const cs = all.filter((n) => n.type === "titleCard" && !/-more$/.test(n.key));
  assert.ok(cs.length >= 30);
  for (const c of cs) assert.ok(c.focusData.ref === c.item.ref && c.focusData.kind && c.focusData.id && c.focusData.title && c.size, c.key);
  const off = nodes(tvHomeView(TV({}, []), fullSet()));
  assert.ok(off.filter((n) => n.type === "titleRail").length >= 5 && !off.some((n) => n.type === "titleCard" || n.focusSlot));
});

test("the TV's Top 10: ten numbered pictures beside the posters, each cell focusable; none with fewer than ten", () => {
  const all = nodes(tvHomeView(TV(), fixture()));
  const top = all.find((n) => n.key === "top10");
  assert.equal(nodes(top).find((n) => n.type === "Text").text, "Top 10 de la semana");
  const numbers = nodes(top).filter((n) => n.key && n.key.startsWith("topN-"));
  assert.deepEqual(numbers.map((n) => n.alt), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  assert.ok(numbers.every((n) => n.type === "Image" && /^data:image\/png;base64,/.test(n.url) && n.h === 120));
  assert.equal(nodes(top).filter((n) => n.key && n.key.startsWith("topPoster-")).length, 10);
  const tops = all.filter((n) => n.key && n.key.startsWith("top-"));
  assert.equal(tops.length, 10);
  assert.ok(tops.every((n) => n.focusData && n.focusData.title && n.focusData.ref));
  assert.ok(!tops.find((n) => n.key === "top-m2").focusData.backdrop, "a title with no backdrop sends none: the slot keeps the last one");
  const d = fixture();
  d.rows[0].items = d.rows[0].items.slice(0, 9);
  assert.ok(!nodes(tvHomeView(TV(), d)).some((n) => n.key === "top10"));
});

test("every part is reachable by the D-pad: the nav tabs, Search, Reload, each row, and Kino's own Close (we draw none)", () => {
  for (const caps of [ON, ["immersive"], []]) {
    const all = nodes(tvHomeView(TV({}, caps), fullSet()));
    const nav = all.filter((n) => n.type === "IconButton" && n.key && n.key.startsWith("nav-"));
    assert.ok(nav.length === 2 && nav.every((n) => n.onPressed));
    assert.equal(all.find((n) => n.type === "tabs").tabs.length, 5);
    assert.ok(all.filter((n) => n.type === "titleRail" || (n.type === "SingleChildScrollView" && /^rail-/.test(n.key || ""))).length >= 5);
    assert.ok(all.some((n) => n.key === "top10"));
    assert.ok(!all.some((n) => n.onPressed === "close_screen" || (n.onPressed && n.onPressed.go && n.onPressed.go.close)));
    const list = all.find((n) => n.key === "tvRows");
    assert.equal(list.type, "SingleChildScrollView");
    assert.equal(list.positioned.top, 240);
    assert.equal(all.find((n) => n.key === "tvHead").positioned.height, 240);
  }
});

test("focusLogo: a logo slot in the head and focusData.logo on the cards that have one; the title slot stays; without the cap nothing changes", () => {
  const L = (i) => `https://image.tmdb.org/t/p/w500/l${i}.png`;
  const d = { ...fixture(), logo: { m1: L(1), s7: L(7), m3: L(3) } };
  const FL = [...ON, "focusLogo"];
  const tree = tvHomeView(TV({}, FL), d);
  const all = nodes(tree);
  const slot = all.filter((n) => n.focusSlot === "logo");
  assert.equal(slot.length, 1);
  assert.ok(slot[0].type === "Image" && slot[0].h === 120 && slot[0].fit === "contain");
  assert.equal(slot[0].url, L(1), "the first card's logo");
  assert.equal(all.filter((n) => n.focusSlot === "title").length, 1);
  const logos = all.filter((n) => n.focusData && n.focusData.logo);
  assert.ok(logos.length >= 3 && logos.every((n) => d.logo[n.focusData.id] === n.focusData.logo));
  assert.ok(!all.filter((n) => n.focusData && !d.logo[n.focusData.id]).some((n) => n.focusData.logo));
  assert.deepEqual(check(tree).dropped, []);
  const plain = nodes(tvHomeView(TV({}, ON), d));
  assert.ok(!plain.some((n) => n.focusSlot === "logo" || (n.focusData && n.focusData.logo)));
  assert.ok(!nodes(tvHomeView(TV({}, FL), { ...fixture(), logo: {} })).some((n) => n.focusSlot === "logo"));
});
