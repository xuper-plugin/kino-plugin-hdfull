// famili: the Home a phone with no catalog yet paints at once. It imports the published catalog through the kit's kino exactly
// as a new install would, then asks the plugin's own standard screen for each tab's rows and writes them gzipped;
// the publish script uploads the file to the `catalog` release as home-screen.json.gz.
//   node scripts/gen-home.mjs <out.json.gz> [--catalog <local catalog.json>]      (TMDB key: KINO_TMDB_KEY)
// --catalog: the catalog just built (served instead of the published one, which GitHub may still serve stale).
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createKino } from "../sdk/kino-shim.mjs";

const ROOT = new URL("../", import.meta.url);

/** { v:1, at, tabs:{ movies:{rows}, series:{rows} } }: what HDFull's loadTab returns, read as a new install would. */
const PASS_GAP_MS = 10500; // the shim's real-key limit is 20 TMDB calls per 10 s; a tab needs ~69
const MAX_PASSES = 12;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms)); // Node script, not the plugin sandbox
const cards = (page) => (page && page.rows ? page.rows : []).filter((x) => x && Array.isArray(x.items) && x.items.length);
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
  kino.storage.set("supporter", "{}"); // past the welcome: the generator builds the std screen
  const plugin = await import(new URL("src/plugin.js", ROOT).href);
  const std = await import(new URL("src/std/index.js", ROOT).href);
  let r = { done: false };
  for (let n = 0; n < maxSteps && !r.done; n++) r = await plugin.setupRun();
  if (!r.done) throw new Error("the catalog did not finish importing");
  // The standard screen is made on the first screen() call; its gate (resolver missing) does not matter here.
  try { await plugin.screen({ state: {}, device: "phone", installed: {} }); } catch (_) { /* the source is set before any await */ }
  const source = std.snapshotSource();
  if (!source) throw new Error("no standard screen in this plugin");
  const tabs = {};
  for (const tab of ["movies", "series"]) {
    // Each pass adds what the TMDB window allows (movieFor/showFor keep every answer): repeat until it stops growing.
    let rows = cards(await source.loadTab(tab));
    for (let pass = 1; pass < MAX_PASSES; pass++) {
      await wait(PASS_GAP_MS);
      const again = cards(await source.loadTab(tab));
      const grew = countCards(again) > countCards(rows);
      if (countCards(again) >= countCards(rows)) rows = again;
      if (!grew) break;
    }
    tabs[tab] = { rows };
  }
  if (!tabs.movies.rows.length && !tabs.series.rows.length) throw new Error("the home has no rows");
  return { v: 1, at: Date.now(), tabs };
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
