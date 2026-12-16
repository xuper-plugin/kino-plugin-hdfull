// famili's generator: the published catalog imported as a new install does, then each tab's rows from the plugin's own screen.
import test from "node:test";
import assert from "node:assert/strict";
import { generate } from "../scripts/gen-home.mjs";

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
  get: (_, p) => (/^\/(movie|tv)\/\d+/.test(String(p)) ? item(Number(String(p).split("/")[2]), String(p).includes("/tv")) : list(String(p).includes("/tv"))),
});

test("generates both tabs from the published catalog, as a new install", async () => {
  const d = await generate({ fetchImpl, tmdbFixture });
  assert.equal(d.v, 1);
  assert.ok(d.at > 0);
  assert.ok(d.tabs.movies.rows.length > 0);
  assert.ok(d.tabs.series.rows.length > 0);
  assert.equal(d.tabs.movies.rows[0].id, "browse:recent");
});

test("no rows at all → throws 'the home has no rows'", async () => {
  await assert.rejects(generate({ fetchImpl, tmdbFixture: {} }), /the home has no rows/);
});

test("a real key under the 20-calls-per-10-s limit: repeated passes fill both tabs", async () => {
  const ids = Array.from({ length: 200 }, (_, i) => i + 1);
  const big = { version: "t1", movies: ids.map((n) => `${n}:LvAAAAA${n}`).join("\n"), series: ids.slice(0, 80).map((n) => `${n}:1.1=LvBBBBB${n}`).join("\n") };
  const genres = {}; for (let g = 0; g < 8; g++) genres["G" + g] = ids.slice(g * 20, g * 20 + 20).flatMap((n) => [`m:${n}`, `s:${(n % 80) + 1}`]).join(",");
  const net = async (url) => {
    const u = String(url);
    if (u === BASE + "catalog.json") return new Response(JSON.stringify(big));
    if (u === BASE + "genres.json") return new Response(JSON.stringify({ genres }));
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
