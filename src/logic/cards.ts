// Tarjetas de país y de continente, canjes y tarjetas de situación.
import { CONTINENT_IDS, COUNTRY_IDS, type ContinentId } from "./map.ts";

export type Symbol = "soldado" | "avion" | "tanque" | "granada" | "barco" | "super";

/**
 * El manual no dice qué figura lleva cada país. Van repartidas parejo: 14 de
 * avión, tanque, granada y barco, 10 soldados (comodines) y 6 supertarjetas.
 */
const PATTERN: Symbol[] = ["avion", "tanque", "granada", "barco", "soldado", "avion", "tanque", "granada", "barco", "super", "avion", "tanque"];
const EXTRA: Symbol[] = ["granada", "barco", "granada", "barco", "soldado", "soldado", "soldado", "soldado"];
const SYMBOLS: Record<string, Symbol> = {};
{
  const all: Symbol[] = [];
  let extra = 0;
  for (let i = 0; i < COUNTRY_IDS.length; i++) {
    let s = PATTERN[i % PATTERN.length]!;
    // Los dos últimos lugares del patrón se turnan para que las cuatro armas queden iguales.
    if (i % PATTERN.length >= 10 && i >= 2 * PATTERN.length) s = EXTRA[extra++]!;
    all.push(s);
  }
  COUNTRY_IDS.forEach((id, i) => (SYMBOLS[id] = all[i]!));
}
export const symbolOf = (country: string): Symbol => SYMBOLS[country]!;

/** Lo que vale cada tarjeta de continente en un canje; null = un canje entero. */
export const CONTINENT_SYMBOLS: Readonly<Record<ContinentId, Symbol[] | null>> = {
  amn: null, eur: null, asi: null,
  ams: ["avion", "tanque"], afr: ["avion", "barco"], amc: ["tanque"], oce: ["barco"],
};
/** Id de una tarjeta de continente dentro de un canje: "cont:ams". */
export const continentCard = (k: ContinentId): string => "cont:" + k;
export const cardContinent = (card: string): ContinentId | null => CONTINENT_IDS.filter((k) => continentCard(k) === card)[0] ?? null;

/** Figuras que aporta una tarjeta; null si sola ya es un canje entero. */
export function symbolsOf(card: string): Symbol[] | null {
  const k = cardContinent(card);
  if (k) return CONTINENT_SYMBOLS[k];
  const s = symbolOf(card);
  return s === "super" ? null : [s];
}

/** Una que valga por sí sola, o figuras que sumen tres iguales o tres distintas. */
export function isSet(cards: readonly string[]): boolean {
  if (cards.length === 1 && symbolsOf(cards[0]!) === null) return true;
  const all: Symbol[] = [];
  for (const c of cards) {
    const s = symbolsOf(c);
    if (!s) return false;
    all.push(...s);
  }
  if (all.length !== 3) return false;
  const arms = all.filter((s) => s !== "soldado");
  const kinds = arms.filter((s, i) => arms.indexOf(s) === i).length;
  return kinds <= 1 || kinds === arms.length;
}

/** Un canje posible con esas tarjetas (prefiere no gastar las que valen solas), o null. */
export function findSet(cards: readonly string[]): string[] | null {
  const n = cards.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (isSet([cards[i]!, cards[j]!])) return [cards[i]!, cards[j]!];
      for (let k = j + 1; k < n; k++) if (isSet([cards[i]!, cards[j]!, cards[k]!])) return [cards[i]!, cards[j]!, cards[k]!];
    }
  const single = cards.filter((c) => isSet([c]))[0];
  return single ? [single] : null;
}

/** Ejércitos que da el canje número n (desde 1): 6, 10, 15, 20, 25… */
export const tradeValue = (n: number): number => (n === 1 ? 6 : 5 * n);

export type SituationKind = "clasico" | "nieve" | "viento" | "crisis" | "refuerzos" | "abiertas" | "cerradas" | "descanso";
/** Una tarjeta es su clase, o "descanso-rojo", etc. */
export const situationKind = (card: string): SituationKind => card.split("-")[0] as SituationKind;
export const restColor = (card: string): string | null => card.split("-")[1] ?? null;

export const SITUATIONS: Readonly<Record<SituationKind, { name: string; text: string }>> = {
  clasico: { name: "Combate clásico", text: "Se juega con las reglas de siempre." },
  nieve: { name: "Nieve", text: "El que defiende tira un dado más." },
  viento: { name: "Viento a favor", text: "El que ataca tira un dado más." },
  crisis: { name: "Crisis", text: "El que saca el dado más bajo no levanta tarjeta en esta vuelta." },
  refuerzos: { name: "Refuerzos extras", text: "Antes de atacar, todos suman la mitad de sus países." },
  abiertas: { name: "Fronteras abiertas", text: "Solo se puede atacar a otro continente." },
  cerradas: { name: "Fronteras cerradas", text: "Solo se puede atacar dentro del mismo continente." },
  descanso: { name: "Descanso", text: "Ese color solo incorpora: no ataca ni reagrupa." },
};

/** El mazo de 50: 20 de combate clásico, 4 de cada una de las otras y un descanso por color. */
export function situationDeck(colors: readonly string[]): string[] {
  const out: string[] = [];
  const add = (card: string, n: number) => {
    for (let i = 0; i < n; i++) out.push(card);
  };
  add("clasico", 20);
  for (const k of ["nieve", "viento", "crisis", "refuerzos", "abiertas", "cerradas"]) add(k, 4);
  for (const color of colors) add("descanso-" + color, 1);
  return out;
}
