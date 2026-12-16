// famili: the Home a phone with no catalog yet paints at once. It imports the published catalog through the kit's kino exactly
// as a new install would, then asks the plugin's own loadHome for the Home (and the Películas/Series section rows) and writes them gzipped;
// the publish script uploads the file to the `catalog` release as home-screen.json.gz.
//   node scripts/gen-home.mjs <out.json.gz> [--catalog <local catalog.json>]      (TMDB key: KINO_TMDB_KEY)
// --catalog: the catalog just built (served instead of the published one, which GitHub may still serve stale).
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createKino } from "../sdk/kino-shim.mjs";

const ROOT = new URL("../", import.meta.url);

/** { v:2, at, tabs:{ movies:{rows}, series:{rows}, home:HomeData } }: what loadHome returns, read as a new install would. */
const PASS_GAP_MS = 10500; // the shim's real-key limit is 20 TMDB calls per 10 s; a tab needs ~69
const MAX_PASSES = 12;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms)); // Node script, not the plugin sandbox
const countCards = (rows) => rows.reduce((n, r) => n + r.items.length, 0);

export async function generate({ fetchImpl = globalThis.fetch, tmdbFixture = undefined, maxSteps = 100000, catalogPath = undefined,
  tmdbKey = undefined, now = Date.now, wait = tmdbFixture ? async () => {} : sleep } = {}) {
  const manifest = JSON.parse(readFileSync(new URL("kino-plugin.json", ROOT), "utf8"));
  if (catalogPath) {
    const local = readFileSync(catalogPath, "utf8");
    const version = JSON.parse(local).version;
    const net = fetchImpl;
    fetchImpl = async (url, ...rest) => {
      const u = String(url);
      if (u.endsWith("/catalog.json")) return new Response(local, { status: 200 });
      if (u.endsWith("/catalog.version.json")) return new Response(JSON.stringify({ version }), { status: 200 });
      return net(url, ...rest);
    };
  }
  const { kino } = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl, tmdbFixture, tmdbKey, now });
  globalThis.kino = kino;
  kino.storage.set("supporter", "{}"); // past the welcome: the generator builds the Home
  const plugin = await import(new URL("src/plugin.js", ROOT).href);
  let r = { done: false };
  for (let n = 0; n < maxSteps && !r.done; n++) r = await plugin.setupRun();
  if (!r.done) throw new Error("the catalog did not finish importing");
  const { loadHome, resetHome } = await import(new URL("src/data/home.js", ROOT).href);
  resetHome(); // the module may have served a previous generate() in this process
  const { sectionData } = await import(new URL("src/ui/section.js", ROOT).href);
  // famili's rule: a card with no TMDB or IMDb id stays out of every row and of `fresh`; rows left empty go
  const known = (c) => c && c.ids && (c.ids.tmdb || c.ids.imdb);
  const clean = (rows) => rows.map((r) => ({ ...r, items: r.items.filter(known) })).filter((r) => r.items.length);
  const read = (d) => ({ ...d, rows: clean(d.rows), fresh: d.fresh.filter(known) });
  const size = (d) => countCards(d.rows) + d.fresh.length;
  // Each pass adds what the TMDB window allows (loadHome keeps every answer): repeat until it stops growing.
  let home = read(await loadHome());
  for (let pass = 1; pass < MAX_PASSES; pass++) {
    await wait(PASS_GAP_MS);
    const again = read(await loadHome());
    const grew = size(again) > size(home);
    if (size(again) >= size(home)) home = again;
    if (!grew) break;
  }
  const tabs = { movies: { rows: sectionData(home, "kind.m").rows }, series: { rows: sectionData(home, "kind.s").rows }, home };
  if (!tabs.movies.rows.length && !tabs.series.rows.length) throw new Error("the home has no rows");
  return { v: 2, at: Date.now(), tabs };
}

if (process.argv[1] && process.argv[1].endsWith("gen-home.mjs")) {
  const args = process.argv.slice(2);
  const ci = args.indexOf("--catalog");
  const catalogPath = ci >= 0 ? args.splice(ci, 2)[1] : undefined;
  const out = args[0];
  if (!out || (ci >= 0 && !catalogPath)) { console.error("usage: node scripts/gen-home.mjs <out.json.gz> [--catalog <catalog.json>]"); process.exit(2); }
  try {
    if (catalogPath) console.log(`catalog version: ${JSON.parse(readFileSync(catalogPath, "utf8")).version} (${catalogPath})`);
    const d = await generate({ catalogPath });
    const buf = gzipSync(JSON.stringify(d));
    writeFileSync(out, buf);
    console.log(`home: movies ${d.tabs.movies.rows.length} rows, series ${d.tabs.series.rows.length} rows, ${buf.length} bytes gz`);
  } catch (e) { console.error(String((e && e.message) || e)); process.exit(1); }
}
