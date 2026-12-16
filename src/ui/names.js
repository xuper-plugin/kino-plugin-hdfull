// Names the screens show: HDFull's genre codes are its genre names (genres.json), plus "anime" for the Anime section's marker.
const EN = { "Acción": "Action", Aventura: "Adventure", "Animación": "Animation", Comedia: "Comedy", Crimen: "Crime", Documental: "Documentary",
  Familia: "Family", "Fantasía": "Fantasy", Historia: "History", Terror: "Horror", "Música": "Music", Misterio: "Mystery",
  "Ciencia ficción": "Science fiction", Suspenso: "Thriller", "Bélica": "War", Infantil: "Kids", Anime: "Anime" };

/** The name of a genre code (the HDFull genre name; "anime" is "Anime"), in Spanish or English. */
export function nameOf(code, es = true) {
  const name = String(code) === "anime" ? "Anime" : String(code);
  return es ? name : EN[name] || name;
}

const LANGS = "LESO"; // Latino, Castellano, Subtitulado, Original: the fixed order of a title's language letters
/** The valid language letters of [letters], in the fixed order, without repeats; "" when there are none. */
export const langsOf = (letters) => (typeof letters === "string" ? [...LANGS].filter((c) => letters.includes(c)).join("") : "");
