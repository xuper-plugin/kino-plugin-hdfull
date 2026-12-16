import test from "node:test";
import assert from "node:assert/strict";

let answer;
globalThis.kino = {
  lang: "es", language: "es",
  storage: { get: (k) => (k === "supporter" ? "{}" : null), set() {}, remove() {}, keys: () => [] },
  log() {},
  error: (code, message, opts = {}) => Object.assign(new Error(message), { code, ...opts }),
  plugins: { call: async () => answer },
};
const { resolve } = await import("../src/plugin.js");
const streams = [{ url: "https://h/v.m3u8", kind: "hls" }];

test("the hoster's subtitles reach the stream, keeping only entries with lang and url", async () => {
  answer = { streams, subtitles: [{ lang: "es", url: "https://h/es.vtt" }, { lang: "en" }, { url: "https://h/x.vtt" }] };
  const out = await resolve("c:Evabcdef");
  assert.deepEqual(out.subtitles, [{ lang: "es", url: "https://h/es.vtt" }]);
});

test("without tracks the stream has no subtitles field", async () => {
  answer = { streams };
  const out = await resolve("c:Evabcdef");
  assert.equal("subtitles" in out, false);
});
