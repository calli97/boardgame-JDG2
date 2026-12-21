// Objetivos secretos y cuánto falta para cumplirlos.
import { CONTINENTS, CONTINENT_IDS, COUNTRY_IDS, continentOf, countriesOf, ISLANDS, type ContinentId } from "./map.ts";

export const COLORS = ["blanco", "negro", "rojo", "azul", "amarillo", "verde"];
/** Países del objetivo común. */
export const COMMON_GOAL = 45;
/** De a 3, países de más que hacen falta además del objetivo. */
export const EXTRA_OF_THREE = 10;

/** "todo" = el continente entero. */
type Needs = Partial<Record<ContinentId, number | "todo">>;

export const OCCUPY: Readonly<Record<string, { needs: Needs; islands?: { n: number; continents: number }; total?: number }>> = {
  o1: { needs: { amn: 4, eur: 4, asi: 4, ams: 3, amc: 3, afr: 3, oce: 3 } },
  o2: { needs: { eur: "todo", ams: "todo" } },
  o3: { needs: { amn: "todo", oce: "todo", afr: 5 } },
  o4: { needs: { asi: "todo", amc: "todo" } },
  o5: { needs: { amn: "todo", asi: 8, eur: 4 } },
  o6: { needs: { oce: "todo", asi: 6, afr: 6, amn: 6 } },
  o7: { needs: { amc: "todo", ams: 6, eur: 6, asi: 6 } },
  o8: { needs: { ams: "todo", afr: "todo", asi: 8 } },
  o9: { needs: { oce: "todo", afr: "todo", amc: 4, asi: 4 } },
  o10: { needs: { eur: "todo", asi: 4, ams: 4 } },
  o11: { needs: { afr: "todo", eur: 4, asi: 4 }, islands: { n: 6, continents: 3 } },
  o12: { needs: {}, total: 35 },
};
/**
 * El manual habla de 20 tarjetas pero lista 19: van esas 19. De a 2 o 3 se
 * sacan las de destruir y la de 35 países.
 */
export function objectiveCards(players: number): string[] {
  const occupy = Object.keys(OCCUPY);
  if (players <= 3) return occupy.filter((id) => !OCCUPY[id]!.total);
  return occupy.concat(COLORS.map((c) => "destruir-" + c), ["izquierda"]);
}

/** Lo que vale la tarjeta para ese jugador. `comun`: perdió su objetivo y va por los 45. */
export type Goal = { kind: "ocupar"; id: string } | { kind: "destruir"; player: string } | { kind: "comun" };

export interface GoalPart {
  text: string;
  have: number;
  need: number;
}

const needOf = (k: ContinentId, n: number | "todo"): number => (n === "todo" ? countriesOf(k).length : n);

export function goalParts(goal: Goal, mine: (id: string) => boolean, destroyed: boolean, extra = 0): GoalPart[] {
  if (goal.kind === "destruir") return [{ text: "Eliminarlo del mapa", have: destroyed ? 1 : 0, need: 1 }];
  const owned = COUNTRY_IDS.filter(mine);
  const total = (need: number, text = "Países") => ({ text, have: Math.min(need, owned.length), need });
  if (goal.kind === "comun") return [total(COMMON_GOAL)];
  const o = OCCUPY[goal.id]!;
  const parts: GoalPart[] = [];
  let sum = 0;
  for (const k of CONTINENT_IDS) {
    if (!o.needs[k]) continue;
    const need = needOf(k, o.needs[k]!);
    sum += need;
    parts.push({ text: CONTINENTS[k].name, have: Math.min(need, owned.filter((id) => continentOf(id) === k).length), need });
  }
  if (o.islands) {
    const isles = owned.filter((id) => ISLANDS.indexOf(id) >= 0);
    const continents = CONTINENT_IDS.filter((k) => isles.some((id) => continentOf(id) === k)).length;
    parts.push({ text: "Islas", have: Math.min(o.islands.n, isles.length), need: o.islands.n });
    parts.push({ text: "Continentes con islas", have: Math.min(o.islands.continents, continents), need: o.islands.continents });
  }
  if (o.total) parts.push(total(o.total));
  if (extra) parts.push(total(sum + extra, `En total (${extra} de más)`));
  return parts;
}

export const isDone = (parts: readonly GoalPart[]): boolean => parts.every((p) => p.have >= p.need);

/** Texto de un objetivo de ocupación, como en la tarjeta. */
export function occupyText(id: string): string {
  const o = OCCUPY[id]!;
  if (o.total) return `Ocupar ${o.total} países en cualquier parte del mapa.`;
  const whole: string[] = [];
  const some: string[] = [];
  for (const k of CONTINENT_IDS) {
    if (o.needs[k] === "todo") whole.push(CONTINENTS[k].name);
    else if (o.needs[k]) some.push(`${o.needs[k]} países de ${CONTINENTS[k].name}`);
  }
  const parts = whole.concat(some);
  if (o.islands) parts.push(`${o.islands.n} islas repartidas en al menos ${o.islands.continents} continentes`);
  return "Ocupar " + parts.slice(0, -1).join(", ") + " y " + parts[parts.length - 1]! + ".";
}
