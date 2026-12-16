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
