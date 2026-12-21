// El mapa: 72 países, 7 continentes y sus límites, tomados del tablero.
//
// El dibujo está en src/client/grid.ts. Las reglas no nombran ningún país, así
// que para corregir un límite alcanza con estos dos archivos.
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
  bolivia: c("ams", "Bolivia", "argentina brasil chile paraguay"),
  brasil: c("ams", "Brasil", "argentina bolivia chile colombia paraguay uruguay venezuela sahara"),
  chile: c("ams", "Chile", "argentina bolivia brasil colombia australia"),
  colombia: c("ams", "Colombia", "brasil chile venezuela nicaragua"),
  paraguay: c("ams", "Paraguay", "argentina bolivia brasil"),
  uruguay: c("ams", "Uruguay", "argentina brasil nigeria"),
  venezuela: c("ams", "Venezuela", "brasil colombia"),

  cuba: c("amc", "Cuba", "honduras jamaica mexico florida"),
  elsalvador: c("amc", "El Salvador", "honduras nicaragua"),
  honduras: c("amc", "Honduras", "cuba elsalvador mexico"),
  jamaica: c("amc", "Jamaica", "cuba nicaragua"),
  mexico: c("amc", "México", "cuba honduras california"),
  nicaragua: c("amc", "Nicaragua", "elsalvador jamaica colombia"),

  alaska: c("amn", "Alaska", "canada chukchi kamchatka"),
  california: c("amn", "California", "florida lasvegas mexico tonga"),
  canada: c("amn", "Canadá", "alaska islavictoria oregon terranova"),
  chicago: c("amn", "Chicago", "florida lasvegas nuevayork oregon terranova"),
  florida: c("amn", "Florida", "california chicago lasvegas cuba"),
  groenlandia: c("amn", "Groenlandia", "islavictoria labrador nuevayork islandia"),
  islavictoria: c("amn", "Isla Victoria", "canada groenlandia"),
  labrador: c("amn", "Labrador", "groenlandia terranova"),
  lasvegas: c("amn", "Las Vegas", "california chicago florida oregon"),
  nuevayork: c("amn", "Nueva York", "chicago groenlandia"),
  oregon: c("amn", "Oregón", "canada chicago lasvegas terranova"),
  terranova: c("amn", "Terranova", "canada chicago labrador oregon"),

  albania: c("eur", "Albania", "polonia ucrania irak iran"),
  alemania: c("eur", "Alemania", "croacia francia granbretana italia polonia serbia"),
  bielorrusia: c("eur", "Bielorrusia", "finlandia polonia ucrania"),
  croacia: c("eur", "Croacia", "alemania italia polonia serbia"),
  espana: c("eur", "España", "francia portugal sahara"),
  finlandia: c("eur", "Finlandia", "bielorrusia noruega"),
  francia: c("eur", "Francia", "alemania espana italia"),
  granbretana: c("eur", "Gran Bretaña", "alemania irlanda portugal"),
  irlanda: c("eur", "Irlanda", "granbretana islandia"),
  islandia: c("eur", "Islandia", "irlanda noruega groenlandia"),
  italia: c("eur", "Italia", "alemania croacia francia"),
  noruega: c("eur", "Noruega", "finlandia islandia"),
  polonia: c("eur", "Polonia", "albania alemania bielorrusia croacia serbia ucrania egipto"),
  portugal: c("eur", "Portugal", "espana granbretana"),
  serbia: c("eur", "Serbia", "alemania croacia polonia"),
  ucrania: c("eur", "Ucrania", "albania bielorrusia polonia iran rusia"),

  arabia: c("asi", "Arabia", "israel"),
  chechenia: c("asi", "Chechenia", "china rusia siberia"),
  china: c("asi", "China", "chechenia chukchi corea india kamchatka malasia rusia siberia turquia"),
  chukchi: c("asi", "Chukchi", "china kamchatka alaska"),
  corea: c("asi", "Corea", "china japon kamchatka malasia vietnam"),
  india: c("asi", "India", "china malasia turquia vietnam sumatra"),
  irak: c("asi", "Irak", "iran israel turquia albania egipto"),
  iran: c("asi", "Irán", "irak rusia turquia albania ucrania"),
  israel: c("asi", "Israel", "arabia irak turquia egipto"),
  japon: c("asi", "Japón", "corea kamchatka"),
  kamchatka: c("asi", "Kamchatka", "china chukchi corea japon alaska"),
  malasia: c("asi", "Malasia", "china corea india vietnam"),
  rusia: c("asi", "Rusia", "chechenia china iran siberia turquia ucrania"),
  siberia: c("asi", "Siberia", "chechenia china rusia"),
  turquia: c("asi", "Turquía", "china india irak iran israel rusia"),
  vietnam: c("asi", "Vietnam", "corea india malasia filipinas"),

  angola: c("afr", "Angola", "etiopia mauritania nigeria"),
  egipto: c("afr", "Egipto", "etiopia madagascar sahara irak israel polonia"),
  etiopia: c("afr", "Etiopía", "angola egipto nigeria sahara"),
  madagascar: c("afr", "Madagascar", "egipto mauritania sudafrica"),
  mauritania: c("afr", "Mauritania", "angola madagascar nigeria sudafrica"),
  nigeria: c("afr", "Nigeria", "angola etiopia mauritania sahara sudafrica uruguay"),
  sahara: c("afr", "Sahara", "egipto etiopia nigeria brasil espana"),
  sudafrica: c("afr", "Sudáfrica", "madagascar mauritania nigeria"),

  australia: c("oce", "Australia", "filipinas sumatra tasmania tonga chile"),
  filipinas: c("oce", "Filipinas", "australia tonga vietnam"),
  nuevazelanda: c("oce", "Nueva Zelanda", "tasmania"),
  sumatra: c("oce", "Sumatra", "australia india"),
  tasmania: c("oce", "Tasmania", "australia nuevazelanda"),
  tonga: c("oce", "Tonga", "australia filipinas california"),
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
