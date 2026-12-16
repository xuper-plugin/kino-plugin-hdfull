// The sections: Películas / Series / Anime over the data, Seguir viendo, the tree cache.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
import { sectionData, sectionView, seenView, sectionTree, dataVersion, clearTreeCache, MIN_ROW } from "../src/ui/section.js";

const seen = { id: "seen", title: "Seguir viendo", titleEn: "Continue watching", items: [
  { id: "s100", ref: "s:100", title: "Serie 100", kind: "series", year: 2021, poster: "https://img.test/p/x.jpg", backdrop: "https://img.test/b/x.jpg", ids: { tmdb: 1100 }, badges: ["T1 · E2"] },
  { id: "m1", ref: "m:1", title: "Pelicula 1", kind: "movie", year: 2021, poster: "https://img.test/p/x.jpg", backdrop: "https://img.test/b/x.jpg", ids: { tmdb: 1001 } }] };
const withSeen = () => { const d = fixture(); d.rows.unshift(seen); return d; };
const ids = (d) => d.rows.map((r) => r.id);

test("sectionData: home is the data itself; a key that is no section is null; no data is null", () => {
  const d = fixture();
  assert.equal(sectionData(d, "home"), d);
  for (const k of ["cat.2", "cat.5", "explore", "tv", "x"]) assert.equal(sectionData(d, k), null, k);
  assert.equal(sectionData(null, "kind.m"), null);
});

test("sectionData kind.m / kind.s: the titles of that kind, its own genre rows, the history kept", () => {
  const m = sectionData(withSeen(), "kind.m");
  assert.ok(m.rows.every((r) => r.items.every((c) => c.kind === "movie")));
  assert.ok(ids(m).includes("genre.Acción") && !ids(m).includes("genre.Drama") && !ids(m).some((i) => i.startsWith("sec.")));
  assert.deepEqual(m.rows.find((r) => r.id === "seen").items.map((c) => c.ref), ["m:1"]);
  assert.ok(m.fresh.every((c) => c.kind === "movie"));
  const s = sectionData(withSeen(), "kind.s");
  assert.ok(ids(s).includes("genre.Drama") && !ids(s).includes("genre.Acción"));
  assert.ok(s.rows.every((r) => r.items.every((c) => c.kind === "series")));
  const small = fixture();
  const recent = small.rows.find((r) => r.id === "recent");
  recent.items = [...recent.items.filter((c) => c.kind === "movie").slice(0, MIN_ROW - 1), ...recent.items.filter((c) => c.kind === "series")];
  assert.ok(!ids(sectionData(small, "kind.m")).includes("recent"), "a filtered row with fewer than MIN_ROW titles goes");
  assert.ok(ids(sectionData(small, "kind.s")).includes("recent"));
});

test("sectionData cat.1: only the titles marked anime, in rows, with the anime hero and no home.* / sec.* rows", () => {
  const d = withSeen();
  const a = sectionData(d, "cat.1");
  assert.deepEqual(ids(a), ["seen", "animeAiring", "anime", "animeMovies"].filter((i) => ids(a).includes(i)));
  assert.ok(ids(a).includes("animeAiring") && ids(a).includes("anime") && ids(a).includes("animeMovies"));
  assert.ok(a.rows.every((r) => r.items.every((c) => d.genre[c.id] === "anime")));
  assert.ok(!ids(a).some((i) => /^(home|sec)\./.test(i)) && !ids(a).includes("recent"), "plain rows without anime titles are gone");
  assert.ok(a.fresh.length > 0 && a.fresh.every((c) => d.genre[c.id] === "anime" && c.backdrop));
  assert.equal(a.noMoods, true);
  assert.deepEqual(a.rows.find((r) => r.id === "seen").items.map((c) => c.id), ["s100"], "the history keeps its anime");
});

test("sectionTree cat.1: every title drawn is anime-marked; Películas and Series draw theirs", () => {
  const d = withSeen();
  clearTreeCache();
  for (const dev of [PHONE(), TV()]) {
    const tree = sectionTree(dev, d, "cat.1");
    const refs = nodes(tree).filter((n) => n.type === "titleCard" || n.type === "titleRail").flatMap((n) => (n.item ? [n.item] : n.items || []));
    assert.ok(refs.length > 0);
    assert.ok(refs.every((c) => d.genre[c.id] === "anime"), "only anime: " + refs.filter((c) => d.genre[c.id] !== "anime").map((c) => c.id));
    assert.ok(nodes(tree).some((n) => n.key && n.key.startsWith("rail-anime")));
    assert.ok(!nodes(tree).some((n) => n.key === "rail-recent" || n.key === "top10"));
    assert.deepEqual(check(tree).dropped, []);
    noBad(tree);
  }
});

test("sectionView: an empty section says so; Películas on the TV is the TV home", () => {
  const empty = sectionView(PHONE(), { ...fixture(), rows: [], fresh: [] }, "cat.1");
  assert.ok(nodes(empty).some((n) => n.key === "sectionEmpty"));
  assert.deepEqual(check(empty).dropped, []);
  assert.ok(!nodes(empty).some((n) => n.key === "sectionEmptyHint"), "nothing importing: no come-back-later hint");
  for (const flag of ["importing", "downloading"]) {
    const imp = sectionView(PHONE({ [flag]: true }), { ...fixture(), rows: [], fresh: [] }, "cat.1");
    assert.ok(nodes(imp).some((n) => n.key === "sectionEmptyHint"), flag);
  }
  const tv = sectionView(TV(), fixture(), "kind.m");
  assert.ok(nodes(tv).some((n) => n.key === "tvNav") && nodes(tv).some((n) => n.type === "tabs" && n.value === "kind.m"));
});

test("seenView: the history as a grid (3 columns, 6 on the TV), an empty note, a skeleton while loading", () => {
  const grid = nodes(seenView(PHONE(), withSeen())).find((n) => n.key === "seenGrid");
  assert.equal(grid.columns, 3);
  assert.equal(grid.items.length, 2);
  assert.equal(nodes(seenView(TV(), withSeen())).find((n) => n.key === "seenGrid").columns, 6);
  assert.ok(nodes(seenView(PHONE(), fixture())).some((n) => n.key === "seenEmpty"));
  assert.ok(nodes(seenView(PHONE(), null)).some((n) => n.key === "seenSkeleton"));
  const tree = seenView(PHONE(), withSeen());
  assert.deepEqual(check(tree).dropped, []);
  assert.equal(tree.onBack, "nav.home");
});

test("sectionTree: kept per section, device, caps and data version; state-dependent trees are rebuilt; an unknown section is home", () => {
  clearTreeCache();
  const d = withSeen();
  const a = sectionTree(PHONE(), d, "kind.m");
  assert.equal(sectionTree(PHONE(), d, "kind.m"), a);
  assert.notEqual(sectionTree(PHONE(), d, "kind.s"), a);
  assert.notEqual(sectionTree(TV(), d, "kind.m"), a);
  assert.notEqual(sectionTree(PHONE(), { ...d, at: d.at + 1 }, "kind.m"), a);
  assert.notEqual(sectionTree(PHONE({ importing: true }), d, "kind.m"), a);
  assert.notEqual(sectionTree(PHONE({ importing: true }), d, "kind.m"), sectionTree(PHONE({ importing: true }), d, "kind.m"));
  assert.deepEqual(sectionTree(PHONE(), d, "explore"), sectionTree(PHONE(), d, "home"));
  assert.equal(dataVersion(null), "none");
});

test("every section on every device: valid tree, no live/radio/4K/Colecciones/pin/mood anywhere", () => {
  clearTreeCache();
  for (const sec of ["home", "kind.m", "kind.s", "cat.1", "seen"]) {
    for (const dev of [PHONE(), TV(), TV({}, []), { device: "phone", state: {} }]) {
      for (const d of [withSeen(), null]) {
        const tree = sectionTree(dev, d, sec);
        assert.deepEqual(check(tree).dropped, [], `${sec} ${dev.device} ${d ? "data" : "none"}`);
        noBad(tree);
      }
    }
  }
});

test("no setTimeout / setInterval / clearTimeout in src/ui (Kino's sandbox has none)", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "ui");
  for (const f of readdirSync(dir)) assert.ok(!/setTimeout|setInterval|clearTimeout/.test(readFileSync(join(dir, f), "utf8")), f);
});
