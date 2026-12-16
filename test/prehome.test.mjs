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

const find = (t, type) => (function walk(x, o = []) { if (Array.isArray(x)) x.forEach((y) => walk(y, o)); else if (x && typeof x === "object") { if (x.type === type) o.push(x); Object.values(x).forEach((y) => walk(y, o)); } return o; })(t);

test("the importing card: texts, bar value and count", () => {
  const c = pre.importingCard({ phase: "importing", done: 1230, total: 2900 });
  assert.equal(c.length, 1);
  assert.equal(c[0].type, "Card"); assert.equal(c[0].key, "importing");
  const t = find(c, "Text");
  const head = t.find((n) => n.key === "importingText");
  assert.equal(head.text, "Descargando catálogo… 42 %"); assert.equal(head.textEn, "Downloading catalog… 42 %");
  assert.equal(find(c, "LinearProgressIndicator")[0].value, 0.42);
  const cnt = t.find((n) => n.key === "importingCount");
  assert.equal(cnt.text, "1.230 de 2.900 títulos"); assert.equal(cnt.textEn, "1,230 of 2,900 titles");
  const hint = t.find((n) => n.key === "importingHint");
  assert.equal(hint.text, "Puedes ir viendo el contenido mientras termina de descargarse.");
  assert.equal(hint.textEn, "You can start watching while it finishes downloading.");
  assert.equal(find(pre.importingCard({ phase: "importing", done: 5, total: 5 }), "Text")[0].text, "Descargando catálogo… 99 %");
});

test("downloading: moving bar, no percent, no count", () => {
  const c = pre.importingCard({ phase: "downloading", done: 0, total: 0 });
  const head = find(c, "Text").find((n) => n.key === "importingText");
  assert.equal(head.text, "Descargando catálogo…"); assert.equal(head.textEn, "Downloading catalog…");
  assert.ok(!("value" in find(c, "LinearProgressIndicator")[0]));
  assert.ok(!find(c, "Text").some((n) => n.key === "importingCount"));
});

test("failed: an error banner with Reintentar", () => {
  const c = pre.importingCard({ phase: "failed", done: 0, total: 0 });
  assert.equal(c.length, 1);
  assert.equal(c[0].type, "MaterialBanner"); assert.equal(c[0].role, "error");
  assert.equal(c[0].text, "No se pudo descargar el catálogo."); assert.equal(c[0].textEn, "We could not download the catalog.");
  assert.equal(c[0].action.label, "Reintentar"); assert.equal(c[0].action.labelEn, "Retry"); assert.equal(c[0].action.onTap, "download");
});
