// El mapa: 72 países, 7 continentes y sus límites.
//
// PROVISORIO: el manual no trae la lista ni los límites (están en el tablero).
// Esta versión respeta todos los ejemplos del manual y el resto sigue la
// geografía. Para corregirla alcanza con este archivo y src/client/grid.ts: las
// reglas no nombran ningún país.
export type ContinentId = "ams" | "amc" | "amn" | "eur" | "asi" | "afr" | "oce";

export const CONTINENTS: Readonly<Record<ContinentId, { name: string; bonus: number }>> = {
  ams: { name: "América del Sur", bonus: 4 },
  amc: { name: "América Central", bonus: 3 },
  amn: { name: "América del Norte", bonus: 6 },
  eur: { name: "Europa", bonus: 8 },
  asi: { name: "Asia", bonus: 8 },
  afr: { name: "África", bonus: 4 },
  oce: { name: "Oceanía", bonus: 3 },
};
export const CONTINENT_IDS = Object.keys(CONTINENTS) as ContinentId[];

export interface Country {
  name: string;
  continent: ContinentId;
  borders: string[];
}

const c = (continent: ContinentId, name: string, borders: string): Country => ({ name, continent, borders: borders.split(" ") });

export const COUNTRIES: Readonly<Record<string, Country>> = {
  argentina: c("ams", "Argentina", "bolivia brasil chile paraguay uruguay"),
  bolivia: c("ams", "Bolivia", "argentina brasil chile colombia paraguay"),
  brasil: c("ams", "Brasil", "argentina bolivia colombia paraguay uruguay venezuela sahara"),
  chile: c("ams", "Chile", "argentina bolivia colombia australia"),
  colombia: c("ams", "Colombia", "bolivia brasil chile venezuela nicaragua"),
  paraguay: c("ams", "Paraguay", "argentina bolivia brasil"),
  uruguay: c("ams", "Uruguay", "argentina brasil mauritania"),
  venezuela: c("ams", "Venezuela", "brasil colombia jamaica"),

  cuba: c("amc", "Cuba", "jamaica mexico florida"),
  elsalvador: c("amc", "El Salvador", "honduras mexico nicaragua"),
  honduras: c("amc", "Honduras", "elsalvador jamaica mexico nicaragua"),
  jamaica: c("amc", "Jamaica", "cuba honduras venezuela"),
  mexico: c("amc", "México", "cuba elsalvador honduras california lasvegas"),
  nicaragua: c("amc", "Nicaragua", "elsalvador honduras colombia"),

  alaska: c("amn", "Alaska", "canada islavictoria oregon chukchi"),
  california: c("amn", "California", "lasvegas oregon mexico"),
  canada: c("amn", "Canadá", "alaska chicago islavictoria labrador nuevayork oregon"),
  chicago: c("amn", "Chicago", "canada florida lasvegas nuevayork oregon"),
  florida: c("amn", "Florida", "chicago lasvegas nuevayork cuba"),
  groenlandia: c("amn", "Groenlandia", "labrador islandia"),
  islavictoria: c("amn", "Isla Victoria", "alaska canada labrador"),
  labrador: c("amn", "Labrador", "canada groenlandia islavictoria nuevayork terranova"),
  lasvegas: c("amn", "Las Vegas", "california chicago florida oregon mexico"),
  nuevayork: c("amn", "Nueva York", "canada chicago florida labrador terranova"),
  oregon: c("amn", "Oregón", "alaska california canada chicago lasvegas"),
  terranova: c("amn", "Terranova", "labrador nuevayork"),

  albania: c("eur", "Albania", "croacia italia serbia turquia"),
  alemania: c("eur", "Alemania", "croacia francia italia polonia"),
  bielorrusia: c("eur", "Bielorrusia", "finlandia polonia ucrania rusia"),
  croacia: c("eur", "Croacia", "albania alemania italia polonia serbia"),
  espana: c("eur", "España", "francia portugal sahara"),
  finlandia: c("eur", "Finlandia", "bielorrusia noruega rusia"),
  francia: c("eur", "Francia", "alemania espana granbretana italia"),
  granbretana: c("eur", "Gran Bretaña", "francia irlanda noruega"),
  irlanda: c("eur", "Irlanda", "granbretana islandia"),
  islandia: c("eur", "Islandia", "irlanda noruega groenlandia"),
  italia: c("eur", "Italia", "albania alemania croacia francia"),
  noruega: c("eur", "Noruega", "finlandia granbretana islandia"),
  polonia: c("eur", "Polonia", "alemania bielorrusia croacia serbia ucrania"),
  portugal: c("eur", "Portugal", "espana sahara"),
  serbia: c("eur", "Serbia", "albania croacia polonia ucrania"),
  ucrania: c("eur", "Ucrania", "bielorrusia polonia serbia chechenia iran rusia"),

  arabia: c("asi", "Arabia", "irak israel"),
  chechenia: c("asi", "Chechenia", "iran rusia ucrania"),
  china: c("asi", "China", "corea india iran kamchatka rusia siberia vietnam"),
  chukchi: c("asi", "Chukchi", "kamchatka siberia alaska"),
  corea: c("asi", "Corea", "china japon"),
  india: c("asi", "India", "china iran vietnam"),
  irak: c("asi", "Irak", "arabia iran israel turquia"),
  iran: c("asi", "Irán", "chechenia china india irak rusia turquia ucrania"),
  israel: c("asi", "Israel", "arabia irak turquia egipto"),
  japon: c("asi", "Japón", "corea kamchatka"),
  kamchatka: c("asi", "Kamchatka", "china chukchi japon siberia"),
  malasia: c("asi", "Malasia", "vietnam filipinas sumatra"),
  rusia: c("asi", "Rusia", "chechenia china iran siberia bielorrusia finlandia ucrania"),
  siberia: c("asi", "Siberia", "china chukchi kamchatka rusia"),
  turquia: c("asi", "Turquía", "irak iran israel albania egipto"),
  vietnam: c("asi", "Vietnam", "china india malasia"),

  angola: c("afr", "Angola", "etiopia nigeria sudafrica"),
  egipto: c("afr", "Egipto", "etiopia nigeria sahara israel turquia"),
  etiopia: c("afr", "Etiopía", "angola egipto madagascar nigeria"),
  madagascar: c("afr", "Madagascar", "etiopia sudafrica"),
  mauritania: c("afr", "Mauritania", "nigeria sahara uruguay"),
  nigeria: c("afr", "Nigeria", "angola egipto etiopia mauritania sahara"),
  sahara: c("afr", "Sahara", "egipto mauritania nigeria brasil espana portugal"),
  sudafrica: c("afr", "Sudáfrica", "angola madagascar"),

  australia: c("oce", "Australia", "filipinas sumatra tasmania tonga chile"),
  filipinas: c("oce", "Filipinas", "australia malasia"),
  nuevazelanda: c("oce", "Nueva Zelanda", "tasmania"),
  sumatra: c("oce", "Sumatra", "australia malasia"),
  tasmania: c("oce", "Tasmania", "australia nuevazelanda"),
  tonga: c("oce", "Tonga", "australia"),
};
export const COUNTRY_IDS = Object.keys(COUNTRIES);

/** Países que cuentan como islas para el objetivo de las 6 islas. */
export const ISLANDS = [
  "islavictoria", "groenlandia", "cuba", "jamaica", "islandia", "irlanda", "granbretana", "japon",
  "madagascar", "sumatra", "filipinas", "tasmania", "nuevazelanda", "tonga",
];

export const isCountry = (id: unknown): id is string => typeof id === "string" && Object.prototype.hasOwnProperty.call(COUNTRIES, id);
export const areNeighbors = (a: string, b: string): boolean => COUNTRIES[a]!.borders.indexOf(b) >= 0;
export const continentOf = (id: string): ContinentId => COUNTRIES[id]!.continent;
export const countriesOf = (k: ContinentId): string[] => COUNTRY_IDS.filter((id) => COUNTRIES[id]!.continent === k);
