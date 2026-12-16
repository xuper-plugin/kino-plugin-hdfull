// The rows under the Cine hero: Seguir viendo, Top 10 (giant numbers) and the rest of the data's rows. Cards are Kino's own titleRail items (a tap opens the title page).
import { trendingOf, historySlides } from "./hero.js";
import { numberArt } from "./brand.js";
import { snap } from "./shell.js";

export const TOP_N = 10;

const twin = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
const slug = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, "_");
const heading = (key, es, en) => ({ type: "Text", key, style: "h5", bold: true, ...twin(es, en) });

/** The first TOP_N titles of the curated Tendencias row, or `[]` when it has fewer (a half Top 10 is not a Top 10). */
export function top10(data, kind) {
  const items = trendingOf(data, kind);
  return items.length >= TOP_N ? items.slice(0, TOP_N) : [];
}

/**
 * A row's cards for Kino's rail, each with its backdrop: the person picks the shape in Ajustes › Inicio (cards: landscape, the
 * backdrop; posters: portrait, the poster), so a card without a backdrop would crop its poster into a landscape frame.
 */
// eslint-disable-next-line no-unused-vars
export const railItems = (items, wide = false) => items;

/**
 * A row from a data row (`{ id, title, titleEn, ref, items }`); the history row is wide cards. A titleRail's items are not nodes:
 * Kino ignores a `focusData` on them. So with `focus(card)` (the TV with focusDetails, where the cards drive the backdrop and the
 * play button) the row is a heading, a sideways scroll of `titleCard` nodes each carrying its `focusData`,; without it, Kino's own titleRail.
 */
export function railNode(row, { wide = false, focus } = {}) {
  const items = railItems(row.items, wide);
  const key = "rail-" + slug(row.id);
  const titleEn = row.titleEn || row.title;
  if (!focus) return { type: "titleRail", key, title: row.title, titleEn, ...(row.ref ? { ref: row.ref } : {}), items };
  // «Ver todo» is the row's last card (one press less with a remote than a button in the heading): a plain titleCard, no art of its own
  const more = row.ref ? [{ type: "titleCard", key: key + "-more", size: wide ? "large" : "medium", onTap: { go: { browse: { ref: row.ref, title: row.title, titleEn } } },
    item: { id: key + "-more", ref: key + "-more", title: "Ver todo", kind: "movie" } }] : [];
  return { type: "Column", key, gap: 8, children: [
    { type: "Text", key: key + "-title", style: "h5", bold: true, ...twin(row.title, titleEn) },
    { type: "SingleChildScrollView", key: key + "-row", direction: "horizontal", gap: 12, children: [
      ...items.map((it, i) => ({ type: "titleCard", key: `${key}-${it.id}`, item: it, size: wide ? "large" : "medium", focusData: focus(row.items[i]) })),
      ...more,
    ] },
  ] };
}

const titleGo = (c) => ({ ref: c.ref, kind: c.kind, id: c.id, title: c.title });

/**
 * The Top 10 row: a giant outlined number (a picture: src/ui/art.js) over the left edge of the poster of each title, in a sideways
 * scroll. `h` is the poster's height (the number is three quarters of it); `focus(card)` gives each cell its `focusData` (the TV).
 * Each cell is a Stack (the poster, then the digit over it): the digit's transparent pixels let the poster and the page show.
 */
export function top10Node(items, { h = 160, focus } = {}) {
  const numH = snap(h * 0.75);
  const posterW = Math.round((h * 2) / 3);
  const cell = (c, i) => {
    const art = numberArt(i + 1);
    const numW = art ? Math.round((numH * art.aspect.split(":")[0]) / art.aspect.split(":")[1]) : numH;
    const lap = Math.round(numW * 0.45); // how far the digit reaches over the poster
    const num = art ? { type: "Image", key: "topN-" + c.id, url: art.url, aspect: art.aspect, fit: "contain", h: numH, w: snap(numW), alt: String(i + 1), altEn: String(i + 1), positioned: { left: 0, bottom: 0 } }
      : { type: "Text", key: "topN-" + c.id, style: "hero", bold: true, color: "muted", text: String(i + 1), textEn: String(i + 1), positioned: { left: 0, bottom: 0 } };
    const poster = c.poster || c.backdrop
      ? [{ type: "Image", key: "topPoster-" + c.id, url: c.poster || c.backdrop, aspect: "2:3", fit: "cover", h, w: snap(posterW), radius: "medium", alt: c.title, altEn: c.title, positioned: { left: numW - lap, top: 0 } }] : [];
    return { type: "Stack", key: "top-" + c.id, w: snap(numW - lap + posterW), h, onTap: { go: { title: titleGo(c) } }, ...(focus ? { focusData: focus(c) } : {}), children: [...poster, num] };
  };
  // one level less than a Row inside the scroll: a sideways scroll lays its children out in a row by itself (Kino's depth limit is 10)
  return { type: "Column", key: "top10", gap: 8, children: [
    heading("top10Title", "Top 10 de la semana", "This week's Top 10"),
    { type: "SingleChildScrollView", key: "top10Row", direction: "horizontal", gap: 16, children: items.map(cell) },
  ] };
}

/**
 * The rows of the home, in order: Seguir viendo (if any) · Top 10 · the rest of the data's rows (recent, popular, genres...).
 * Rows named `home.*` (the curated ones the hero and the Top 10 read) and `sec.*` (the sections' own) are not drawn here.
 */
export function homeRows(data, kind, { focus, topH, keepSeen = false } = {}) {
  const rows = data && Array.isArray(data.rows) ? data.rows : [];
  const out = [];
  const seen = rows.find((r) => r.id === "seen");
  // the hero already shows the history: its row would repeat it
  if (seen && seen.items.length && (keepSeen || !historySlides(data, kind).length)) out.push(railNode(seen, { wide: true, focus }));
  const top = top10(data, kind);
  if (top.length) out.push(top10Node(top, { ...(topH ? { h: topH } : {}), focus }));
  for (const r of rows) if (r.id !== "seen" && !/^(home|sec)\./.test(r.id) && r.items.length) out.push(railNode(r, { focus }));
  return out;
}
