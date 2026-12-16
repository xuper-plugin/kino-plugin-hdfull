// "Seguir viendo" history (src/data/seen.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createKino } from "../sdk/kino-shim.mjs";

const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
globalThis.kino = createKino(manifest, { lang: "es-CO" }).kino;
const { noteSeen, seenRefs } = await import("../src/data/seen.js");

test("noteSeen of an episode notes its series, newest first, capped 40", () => {
  noteSeen("m:1");
  noteSeen("e:7:2:5");
  assert.deepEqual(seenRefs(), ["s:7", "m:1"]);
  noteSeen("s:7"); noteSeen("m:1");
  assert.deepEqual(seenRefs(), ["m:1", "s:7"]);
  noteSeen("junk"); noteSeen("");
  assert.deepEqual(seenRefs(), ["m:1", "s:7"]);
  for (let i = 100; i < 160; i++) noteSeen("m:" + i);
  assert.equal(seenRefs().length, 40);
  assert.equal(seenRefs()[0], "m:159");
});
