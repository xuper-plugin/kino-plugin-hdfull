// famili: the Home a phone with no catalog yet paints at once. It imports the published catalog through the kit's kino exactly
// as a new install would, then asks the plugin's own standard screen for each tab's rows and writes them gzipped;
// the publish script uploads the file to the `catalog` release as home-screen.json.gz.
//   node scripts/gen-home.mjs <out.json.gz>      (TMDB key: KINO_TMDB_KEY)
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createKino } from "../sdk/kino-shim.mjs";

const ROOT = new URL("../", import.meta.url);

/** { v:1, at, tabs:{ movies:{rows}, series:{rows} } }: what HDFull's loadTab returns, read as a new install would. */
export async function generate({ fetchImpl = globalThis.fetch, tmdbFixture = undefined, maxSteps = 100000 } = {}) {
  const manifest = JSON.parse(readFileSync(new URL("kino-plugin.json", ROOT), "utf8"));
  const { kino } = createKino(manifest, { lang: "es-CO", device: "phone", fetchImpl, tmdbFixture });
  globalThis.kino = kino;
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
    const page = await source.loadTab(tab);
    tabs[tab] = { rows: (page && page.rows ? page.rows : []).filter((x) => x && Array.isArray(x.items) && x.items.length) };
  }
  if (!tabs.movies.rows.length && !tabs.series.rows.length) throw new Error("the home has no rows");
  return { v: 1, at: Date.now(), tabs };
}

if (process.argv[1] && process.argv[1].endsWith("gen-home.mjs")) {
  const out = process.argv[2];
  if (!out) { console.error("usage: node scripts/gen-home.mjs <out.json.gz>"); process.exit(2); }
  try {
    const d = await generate();
    const buf = gzipSync(JSON.stringify(d));
    writeFileSync(out, buf);
    console.log(`home: movies ${d.tabs.movies.rows.length} rows, series ${d.tabs.series.rows.length} rows, ${buf.length} bytes gz`);
  } catch (e) { console.error(String((e && e.message) || e)); process.exit(1); }
}
