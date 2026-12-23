// Los pactos: qué abarca cada uno, qué ataques prohíben y qué camino le dejan a
// un misil.
import type { PlayerID } from "@boardgames/logic";
import { areNeighbors, CONTINENTS, continentOf, COUNTRIES, countriesOf, type ContinentId } from "./map.ts";
import { armiesAt, isAt, kindOf, MISSILE_RANGE, missilesAt, occupants, soleOwner, type Table } from "./state.ts";

/** `a` lo propuso y `b` lo aceptó. */
export type PactTerms =
  /** Un país de `a` y uno de `b`. */
  | { kind: "paises"; from: string; to: string }
  | { kind: "continente"; continent: ContinentId }
  | { kind: "fronteras"; continents: [ContinentId, ContinentId] }
  | { kind: "mundial" }
  /** Los dos se turnan para conquistar un país que queda con 1 ejército. */
  | { kind: "zona"; country: string }
  /** Atacar juntos a un tercero en el turno de `leader`. */
  | { kind: "agresion"; from: string; allyFrom: string; target: string; leader: PlayerID }
  /** La no agresión que trae un ataque de a dos: hasta que `b` vuelva a jugar en otra vuelta. */
  | { kind: "tregua"; lap: number };

export type Pact = PactTerms & {
  id: number;
  a: PlayerID;
  b: PlayerID;
  /** Quién anunció que lo rompe: vale hasta que termine el próximo turno del otro. */
  breakBy: PlayerID | null;
};
export type Offer = Exclude<PactTerms, { kind: "tregua" }>;
export type Proposal =
  | { id: number; kind: "pacto"; from: PlayerID; to: PlayerID; terms: Offer }
  /** `from` faltó a la zona internacional: `to` decide si sigue. */
  | { id: number; kind: "zona"; from: PlayerID; to: PlayerID; pact: number };

export const otherOf = (x: Pick<Pact, "a" | "b">, p: PlayerID): PlayerID => (x.a === p ? x.b : x.a);
export const isBetween = (x: Pick<Pact, "a" | "b">, p: PlayerID, q: PlayerID): boolean => (x.a === p && x.b === q) || (x.a === q && x.b === p);
const isPair = <T>(a: T, b: T, x: T, y: T) => (a === x && b === y) || (a === y && b === x);

/** ¿El pacto prohíbe atacar entre esos dos países? */
function covers(x: Pact, from: string, to: string): boolean {
  switch (x.kind) {
    case "paises": return isPair(from, to, x.from, x.to);
    case "continente": return continentOf(from) === x.continent && continentOf(to) === x.continent;
    case "fronteras": return isPair(continentOf(from), continentOf(to), x.continents[0], x.continents[1]);
    case "mundial":
    case "tregua": return true;
    default: return false;
  }
}

/** Por qué `p` no puede atacar a `q` de un país al otro (con dados o misil), o null. */
export function attackError(s: Table, p: PlayerID, from: string, to: string, q: PlayerID): string | null {
  const kind = kindOf(s);
  const same = continentOf(from) === continentOf(to);
  if (kind === "abiertas" && same) return "con fronteras abiertas solo se ataca a otro continente";
  if (kind === "cerradas" && !same) return "con fronteras cerradas solo se ataca dentro del continente";
  if (from === to && s.condo[to]!.peace) return "tienen un pacto en este condominio: primero hay que romperlo";
  const joint = s.pacts.some((x) => x.kind === "agresion" && (x.a === p || x.b === p) && x.target === to);
  if (joint) return "ese país se ataca con tu aliado, por el pacto de agresión";
  const allied = (id: string) => s.condo[id] !== undefined && s.condo[id]!.allied && isAt(s, id, p) && isAt(s, id, q);
  if (from !== to && allied(to)) return "a tu aliado del condominio solo se lo ataca desde adentro";
  if (from !== to && allied(from)) return "desde el condominio no se ataca a los países del aliado";
  const zone = s.pacts.some((x) => x.kind === "zona" && isBetween(x, p, q) && x.country === to);
  if (!zone && s.pacts.some((x) => isBetween(x, p, q) && covers(x, from, to))) return "hay un pacto de no agresión";
  return null;
}

/** ¿El misil de `p` cruzaría una frontera pactada al pasar de x a y? */
const crossesPact = (s: Table, p: PlayerID, x: string, y: string): boolean =>
  s.pacts.some((pact) => (pact.a === p || pact.b === p) && covers(pact, x, y) && ((isAt(s, x, p) && isAt(s, y, otherOf(pact, p))) || (isAt(s, y, p) && isAt(s, x, otherOf(pact, p)))));

/** Países al alcance de un misil de `p` y a cuántas fronteras, sin sobrevolar pactos. */
export function missileReach(s: Table, p: PlayerID, from: string): Record<string, number> {
  const dist: Record<string, number> = { [from]: 0 };
  let edge = [from];
  for (let d = 1; d <= MISSILE_RANGE; d++) {
    const next: string[] = [];
    for (const x of edge)
      for (const y of COUNTRIES[x]!.borders)
        if (dist[y] === undefined && !crossesPact(s, p, x, y)) {
          dist[y] = d;
          next.push(y);
        }
    edge = next;
  }
  delete dist[from];
  return dist;
}
/** Ejércitos que le destruye a `q`: 3, 2 o 1 según la distancia, pero siempre le deja 1. */
export const missileDamage = (s: Table, to: string, q: PlayerID, distance: number): number =>
  Math.min(MISSILE_RANGE + 1 - distance, armiesAt(s, to, q) - 1);

/** Por qué no se puede tirar ese misil, o null. */
export function missileError(s: Table, p: PlayerID, from: string, to: string, q: PlayerID): string | null {
  if (missilesAt(s, from, p) < 1) return "no tenés misiles en ese país";
  if (from === to) return "un misil no se tira dentro del mismo país";
  const err = attackError(s, p, from, to, q);
  if (err) return err;
  const distance = missileReach(s, p, from)[to];
  if (!distance) return "está fuera del alcance, o habría que sobrevolar un pacto";
  const shield = occupants(s, to).reduce((n, x) => n + missilesAt(s, to, x), 0);
  if (missilesAt(s, from, p) <= shield) return `hay ${shield} en ${COUNTRIES[to]!.name}: necesitás más misiles que esos`;
  if (missileDamage(s, to, q, distance) < 1) return "a ese país le queda 1 solo ejército: el misil no destruiría nada";
  return null;
}

/** Por qué `a` y `b` no pueden hacer ese pacto, o null. */
export function offerError(s: Table, a: PlayerID, b: PlayerID, t: Offer): string | null {
  const special = "los pactos especiales están desactivados en esta partida";
  switch (t.kind) {
    case "paises": {
      if (soleOwner(s, t.from) !== a || soleOwner(s, t.to) !== b) return "tiene que ser un país de cada uno";
      if (!distanceWithin(t.from, t.to)) return "están a más de 3 fronteras";
      break;
    }
    case "continente":
    case "mundial": break;
    case "fronteras":
      if (t.continents[0] === t.continents[1]) return "elegí dos continentes distintos";
      break;
    case "zona": {
      if (!s.rules.special) return special;
      if (s.trades[a]! < 3 || s.trades[b]! < 3) return "la zona internacional es para dos jugadores con 3 canjes o más";
      if (s.pacts.some((x) => x.kind === "zona" && (x.a === a || x.b === a || x.a === b || x.b === b))) return "cada jugador puede tener una sola zona internacional";
      const owner = soleOwner(s, t.country);
      if ((owner !== a && owner !== b) || s.armies[t.country] !== 1) return "tiene que ser un país de uno de los dos, con 1 solo ejército";
      if ([a, b].some((p) => !COUNTRIES[t.country]!.borders.some((x) => isAt(s, x, p)))) return "tiene que limitar con los dos";
      break;
    }
    case "agresion": {
      if (!s.rules.special) return special;
      if (!isAt(s, t.from, a) || !isAt(s, t.allyFrom, b)) return "cada uno ataca desde un país suyo";
      const owner = soleOwner(s, t.target);
      if (!owner || owner === a || owner === b) return "se ataca un país de un solo dueño, que no sea de ustedes";
      if (!areNeighbors(t.from, t.target) || !areNeighbors(t.allyFrom, t.target)) return "los dos países tienen que limitar con el que atacan";
      if (t.leader !== a && t.leader !== b) return "el ataque es en el turno de uno de los dos";
      if (s.pacts.some((x) => x.kind === "agresion" && (x.a === a || x.b === a || x.a === b || x.b === b))) return "ya hay un ataque pactado: primero hay que hacerlo";
      break;
    }
  }
  if (s.pacts.some((x) => isBetween(x, a, b) && sameTerms(x, t))) return "ese pacto ya existe";
  return null;
}

function sameTerms(x: PactTerms, t: Offer): boolean {
  if (x.kind === "paises" && t.kind === "paises") return isPair(x.from, x.to, t.from, t.to);
  if (x.kind === "continente" && t.kind === "continente") return x.continent === t.continent;
  if (x.kind === "fronteras" && t.kind === "fronteras") return isPair(x.continents[0], x.continents[1], t.continents[0], t.continents[1]);
  return x.kind === "mundial" && t.kind === "mundial";
}

function distanceWithin(from: string, to: string): boolean {
  let near = [from];
  for (let d = 0; d < MISSILE_RANGE; d++) {
    for (const x of near.slice()) for (const y of COUNTRIES[x]!.borders) if (near.indexOf(y) < 0) near = near.concat([y]);
  }
  return near.indexOf(to) >= 0;
}

/** ¿Sigue en pie después de cambiar el mapa? */
export function stillStands(s: Table, x: Pact): boolean {
  if (s.out.indexOf(x.a) >= 0 || s.out.indexOf(x.b) >= 0) return false;
  const inside = (p: PlayerID, k: ContinentId) => countriesOf(k).some((id) => isAt(s, id, p));
  switch (x.kind) {
    // Lo ocupó otro color: se rompe, aunque después lo recupere.
    case "paises": return soleOwner(s, x.from) === x.a && soleOwner(s, x.to) === x.b;
    case "continente": return inside(x.a, x.continent) && inside(x.b, x.continent);
    case "fronteras": return (inside(x.a, x.continents[0]) && inside(x.b, x.continents[1])) || (inside(x.a, x.continents[1]) && inside(x.b, x.continents[0]));
    case "zona": return soleOwner(s, x.country) === x.a || soleOwner(s, x.country) === x.b;
    case "agresion": {
      const owner = soleOwner(s, x.target);
      return isAt(s, x.from, x.a) && isAt(s, x.allyFrom, x.b) && owner !== null && owner !== x.a && owner !== x.b;
    }
    default: return true;
  }
}

const name = (id: string) => COUNTRIES[id]!.name;
/** `{p1}` lo reemplaza la UI por el nombre del jugador. */
export function pactText(t: PactTerms): string {
  switch (t.kind) {
    case "paises": return `No agresión entre ${name(t.from)} y ${name(t.to)}`;
    case "continente": return `No agresión en ${CONTINENTS[t.continent].name}`;
    case "fronteras": return `No agresión entre ${CONTINENTS[t.continents[0]].name} y ${CONTINENTS[t.continents[1]].name}`;
    case "mundial": return "No agresión en todo el mapa";
    case "zona": return `Zona internacional en ${name(t.country)}`;
    case "agresion": return `Ataque de a dos a ${name(t.target)}, desde ${name(t.from)} y ${name(t.allyFrom)}, en el turno de {${t.leader}}`;
    case "tregua": return "Tregua por el ataque de a dos";
  }
}
