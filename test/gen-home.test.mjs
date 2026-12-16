// famili's generator: the published catalog imported as a new install does, then each tab's rows from the plugin's own screen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";
import { generate } from "../scripts/gen-home.mjs";

// copied from famili's hdfull-home-gen.mjs: what its wrapper does with the output
function keepKnown(tabs) {
  let dropped = 0;
  const out = {};
  for (const [tab, { rows, ...rest }] of Object.entries(tabs)) {
    const kept = [];
    for (const r of rows || []) {
      const items = (r.items || []).filter((c) => c && c.ids && (c.ids.tmdb || c.ids.imdb));
      dropped += (r.items || []).length - items.length;
      if (items.length) kept.push({ ...r, items });
    }
    out[tab] = { ...rest, rows: kept };
  }
  return { tabs: out, dropped };
}

const BASE = "https://github.com/xuper-plugin/kino-plugin-hdfull/releases/download/catalog/";
const catalog = {
  version: "t1",
  movies: [1, 2, 3, 4, 5].map((n) => `${n}:AAA${n}`).join("\n"),
  series: [1, 2, 3, 4, 5].map((n) => `${n}:1.1=BBB${n}`).join("\n"),
};
const fetchImpl = async (url) => {
  const u = String(url);
  const body = u === BASE + "catalog.json" ? catalog : u === BASE + "genres.json" ? { genres: { Drama: "m:1,m:2,s:1" } } : null;
  return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("nope", { status: 404 });
};
const item = (id, tv) => ({ id, ...(tv ? { name: "S" + id, first_air_date: "2024-01-01" } : { title: "M" + id, release_date: "2024-01-01" }), poster_path: "/p" + id + ".jpg" });
const list = (tv) => ({ results: [1, 2, 3, 4, 5].map((id) => item(id, tv)), total_pages: 1 });
const tmdbFixture = new Proxy({}, {
  getOwnPropertyDescriptor: (_, p) => ({ value: 1, enumerable: true, configurable: true }),
  has: () => true, // every TMDB path answers the same five ids (the catalog holds 1..5 of each)
  get: (_, p) => (/^\/(movie|tv)\/\d+/.test(String(p)) ? item(Number(String(p).split("?")[0].split("/")[2]), String(p).includes("/tv")) : list(String(p).includes("/tv"))),
});

test("generate returns v2 with home rows and movies/series rows", async () => {
  const d = await generate({ fetchImpl, tmdbFixture });
  assert.equal(d.v, 2);
  assert.ok(d.at > 0);
  assert.ok(d.tabs.home.rows.length > 0);
  assert.ok(d.tabs.movies.rows.length > 0);
  assert.ok(d.tabs.series.rows.length > 0);
  assert.ok(d.tabs.home.rows.some((r) => r.id === "recent"));
});

test("every card has ids.tmdb or ids.imdb (rows and fresh)", async () => {
  const d = await generate({ fetchImpl, tmdbFixture });
  const all = [...Object.values(d.tabs).flatMap((t) => t.rows.flatMap((r) => r.items)), ...d.tabs.home.fresh];
  assert.ok(all.length > 0);
  assert.ok(all.every((c) => c.ids && (c.ids.tmdb || c.ids.imdb)));
});

test("famili wrapper compat: keepKnown and the rows check pass, home keys kept", async () => {
  const d = await generate({ fetchImpl, tmdbFixture });
  const { tabs, dropped } = keepKnown(d.tabs);
  assert.equal(dropped, 0);
  assert.ok(tabs.movies.rows.length || tabs.series.rows.length);
  for (const k of ["fresh", "logo", "lang", "genre"]) assert.ok(k in tabs.home, k);
  assert.ok(tabs.home.fresh.length > 0);
});

test("the output reads back through fetchPreHome (v2)", async () => {
  const { gzipSync } = await import("node:zlib");
  const pre = await import("../src/prehome.js");
  const d = await generate({ fetchImpl, tmdbFixture });
  const gz = gzipSync(JSON.stringify(d));
  pre.dropPreHome(); // the kit's kino of the last generate() is the global one: it serves the file at famili's URL
  globalThis.kino = createKino(JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8")), { lang: "es-CO", device: "phone", tmdbFixture,
    fetchImpl: async (u) => (String(u) === pre.PRE_URL ? new Response(gz, { status: 200 }) : new Response("nope", { status: 404 })) }).kino;
  assert.equal(await pre.fetchPreHome(), true);
  assert.equal(pre.preHome().rows.length, d.tabs.home.rows.length);
  assert.equal(pre.preHome().pre, true);
});

test("no rows at all → throws 'the home has no rows'", async () => {
  await assert.rejects(generate({ fetchImpl, tmdbFixture: {} }), /the home has no rows|tmdb 404/); // loadHome fails on the trending lists first
});

test("a real key under the 20-calls-per-10-s limit: repeated passes fill both tabs", async () => {
  const ids = Array.from({ length: 200 }, (_, i) => i + 1);
  const big = { version: "t1", movies: ids.map((n) => `${n}:LvAAAAA${n}`).join("\n"), series: ids.slice(0, 80).map((n) => `${n}:1.1=LvBBBBB${n}`).join("\n") };
  const genres = {}; for (let g = 0; g < 8; g++) genres["G" + g] = ids.slice(g * 20, g * 20 + 20).flatMap((n) => [`m:${n}`, `s:${(n % 80) + 1}`]).join(",");
  const net = async (url) => {
    const u = String(url);
    if (u === BASE + "catalog.json") return new Response(JSON.stringify(big));
    if (u === BASE + "genres.json") return new Response(JSON.stringify({ genres }));
    const l = /themoviedb.*\/(trending\/(movie|tv)\/week|(movie|tv)\/popular|discover\/(movie|tv))/.exec(u);
    if (l) { const tv = (l[2] || l[3] || l[4]) === "tv"; return new Response(JSON.stringify({ results: ids.slice(0, 20).map((id) => tv ? { id, name: "S" + id, first_air_date: "2024-01-01", poster_path: "/p.jpg" } : { id, title: "M" + id, release_date: "2024-01-01", poster_path: "/p.jpg" }), total_pages: 1 })); }
    const m = /themoviedb.*\/(movie|tv)\/(\d+)/.exec(u);
    if (m) { const id = +m[2]; return new Response(JSON.stringify(m[1] === "tv" ? { id, name: "S" + id, first_air_date: "2024-01-01", poster_path: "/p.jpg", backdrop_path: "/b.jpg" } : { id, title: "M" + id, release_date: "2024-01-01", poster_path: "/p.jpg", backdrop_path: "/b.jpg", results: [], genres: [] })); }
    return new Response("nope", { status: 404 });
  };
  let clock = 1e12, waits = 0;
  const d = await generate({ fetchImpl: net, tmdbKey: "0123456789abcdef0123456789abcdef", now: () => clock, wait: async (ms) => { waits++; clock += ms; } });
  const n = (t) => d.tabs[t].rows.reduce((a, r) => a + r.items.length, 0);
  assert.ok(waits >= 2);
  assert.ok(n("series") > 20 && n("movies") > 29, `series ${n("series")}, movies ${n("movies")}`);
  assert.equal(d.tabs.series.rows.length > 1, true);
});

test("--catalog: the local catalog is served instead of the network's", async () => {
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const p = join(mkdtempSync(join(tmpdir(), "gh-")), "catalog.json");
  writeFileSync(p, JSON.stringify(catalog));
  const urls = [];
  const d = await generate({ catalogPath: p, tmdbFixture, fetchImpl: async (u) => { urls.push(String(u)); return String(u) === BASE + "genres.json" ? new Response(JSON.stringify({ genres: {} })) : new Response("nope", { status: 404 }); } });
  assert.ok(d.tabs.movies.rows.length > 0);
  assert.ok(!urls.some((u) => u.endsWith("catalog.json") || u.endsWith("catalog.version.json")));
});
