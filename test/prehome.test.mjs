// famili's Home kept while the catalog imports, and the progress card (src/prehome.js).
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
manifest.hosts = [...new Set([...(manifest.hosts || []), "github.com", "release-assets.githubusercontent.com"])];

let calls = 0;
const serve = (body, { status = 200, raw = null } = {}) => {
  calls = 0;
  const buf = raw ?? gzipSync(typeof body === "string" ? body : JSON.stringify(body));
  globalThis.kino = createKino(manifest, { fetchImpl: async () => { calls++; return new Response(status === 200 ? buf : "nope", { status }); } }).kino;
};
const pre = await import("../src/prehome.js");
const R1 = { id: "a", title: "A", items: [1] }, R2 = { id: "b", title: "B", items: [2] };
const HOME = { at: 1, rows: [R1], fresh: [], genre: {} };
const good = { v: 2, at: 1, tabs: { movies: { rows: [R1] }, series: { rows: [R2] }, home: HOME } };

test("a valid file is kept and its tabs' rows read back", async () => {
  serve(good);
  assert.equal(await pre.fetchPreHome(), true);
  assert.deepEqual(pre.preRows("movies"), [R1]);
  assert.deepEqual(pre.preRows("series"), [R2]);
  assert.equal(pre.hasPreHome(), true);
});

test("v2 accepted, v1 refused, tabs.home kept as pre HomeData", async () => {
  pre.dropPreHome(); serve(good);
  assert.equal(await pre.fetchPreHome(), true);
  assert.deepEqual(pre.preHome(), { ...HOME, pre: true });
  pre.dropPreHome(); serve({ ...good, v: 1 });
  assert.equal(await pre.fetchPreHome(), false);
  assert.equal(pre.preHome(), null);
});

test("a second call does not fetch again", async () => {
  pre.dropPreHome(); serve(good);
  await pre.fetchPreHome(); await pre.fetchPreHome();
  assert.equal(calls, 1);
});

test("404, bad gzip, bad JSON, v≠2, no rows in tabs.home → false and nothing kept", async () => {
  const cases = [
    () => serve(good, { status: 404 }),
    () => serve(null, { raw: Buffer.from("not gzip") }),
    () => serve("{nope"),
    () => serve({ ...good, v: 1 }),
    () => serve({ ...good, tabs: { ...good.tabs, home: { ...HOME, rows: [] } } }),
    () => serve({ ...good, tabs: { movies: good.tabs.movies } }),
  ];
  for (const c of cases) { pre.dropPreHome(); c(); assert.equal(await pre.fetchPreHome(), false); assert.equal(pre.hasPreHome(), false); }
});

test("over 900000 chars → false, nothing kept", async () => {
  pre.dropPreHome();
  serve({ ...good, tabs: { ...good.tabs, movies: { rows: [{ id: "x".repeat(900001) }] } } });
  assert.equal(await pre.fetchPreHome(), false);
  assert.equal(pre.hasPreHome(), false);
});

test("dropPreHome removes it", async () => {
  serve(good);
  await pre.fetchPreHome();
  pre.dropPreHome();
  assert.equal(pre.hasPreHome(), false);
  assert.equal(pre.preRows("movies"), null);
});

test("dropInvalidPreHome removes a v1 copy and keeps a v2 one", async () => {
  kino.storage.set("preHome", JSON.stringify({ v: 1, at: 1, tabs: { movies: { rows: [{ id: "x", items: [] }] } } }));
  pre.dropPreHome(); kino.storage.set("preHome", JSON.stringify({ v: 1, at: 1, tabs: { movies: { rows: [{ id: "x", items: [] }] } } }));
  pre.dropInvalidPreHome();
  assert.equal(kino.storage.get("preHome"), null);
  serve(good);
  await pre.fetchPreHome();
  pre.dropInvalidPreHome();
  assert.equal(pre.hasPreHome(), true);
});

test("the UI's import banner: failed is an error banner with Reintentar -> download", async () => {
  const { importingRows } = await import("../src/ui/home.js");
  const c = importingRows({ importFailed: true });
  assert.equal(c.length, 1);
  assert.equal(c[0].type, "MaterialBanner"); assert.equal(c[0].role, "error");
  assert.equal(c[0].action.label, "Reintentar"); assert.equal(c[0].action.onTap, "download");
  assert.deepEqual(importingRows({}), []);
});
