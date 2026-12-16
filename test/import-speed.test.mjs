// Task 6: import as many batches as fit in a tick's budget; convert the catalog once per version.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
const mk = (version, n) => ({ version, movies: Array.from({ length: n }, (_, i) => `${i + 1}:AAA${i + 1}`).join("\n"), series: "" });

let clock = 0, n = 0, plugin, upserts;
async function boot(perUpsert) {
  clock = 0; upserts = 0;
  const { kino } = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl: async () => new Response("nope", { status: 404 }), tmdbFixture: {} });
  const real = kino.catalog.upsert.bind(kino.catalog);
  const catalog = { ...kino.catalog, upsert: async (xs) => { upserts++; clock += perUpsert; return real(xs); } };
  globalThis.kino = { ...kino, catalog };
  plugin = await import("../src/plugin.js?speed" + ++n);
}
const now = () => clock;

test("one tick imports every batch that fits in its budget", async () => {
  await boot(100);
  const r = await plugin.importCatalog(mk("a", 2600), { budgetMs: 3000, now });
  assert.deepEqual([r.done, r.cursor, r.total, upserts], [true, 2600, 2600, 6]);
});

test("the budget stops it and the cursor resumes", async () => {
  await boot(2000);
  const c = mk("a", 2600);
  let r = await plugin.importCatalog(c, { budgetMs: 3000, now });
  assert.deepEqual([r.done, r.cursor], [false, 1000]);
  r = await plugin.importCatalog(c, { budgetMs: 3000, now });
  assert.deepEqual([r.done, r.cursor], [false, 2000]);
});

test("budgetMs 0 keeps one batch per call", async () => {
  await boot(1);
  const r = await plugin.importCatalog(mk("a", 2600), {});
  assert.deepEqual([r.done, r.cursor, upserts], [false, 500, 1]);
});

test("the catalog is converted once per version, not per tick, and released when done", async () => {
  await boot(0);
  const a = mk("a", 2600);
  for (let i = 0; i < 3; i++) await plugin.importCatalog(a, { budgetMs: 0 }); // 3 ticks, one batch each, import in flight
  assert.equal(plugin.__importStats().conversions, 1);
  assert.equal(plugin.__importStats().held, true);
  const b = mk("b", 2600); // a new version converts again
  let r = await plugin.importCatalog(b, { budgetMs: 0 });
  assert.equal(plugin.__importStats().conversions, 2);
  r = await plugin.importCatalog(b, { budgetMs: 1e9, now });
  assert.equal(r.done, true);
  assert.deepEqual(plugin.__importStats(), { conversions: 2, held: false });
});
