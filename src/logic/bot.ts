// Jugador automático simple para los tests y las pruebas de la UI: elige
// mirando solo su vista, como un jugador de verdad.
import type { Random } from "@boardgames/logic";
import { continentCard, findSet } from "./cards.ts";
import { cardError, dueAssault, placedSoFar, toPlace, type Move } from "./game.ts";
import { CONTINENT_IDS, continentOf, COUNTRIES } from "./map.ts";
import { attackError, missileError, missileReach, offerError, type Offer } from "./pacts.ts";
import { armiesAt, enemiesAt, isAlive, isAt, MISSILE_COST, missilesAt, movable, openCountries, presentIn, soleOwner, type View } from "./state.ts";

export function botMove(v: View, me: string, rng: Pick<Random, "int">): Move {
  const mine = presentIn(v, me);
  const around = (id: string) => COUNTRIES[id]!.borders;
  const enemies = (id: string) => around(id).filter((b) => !isAt(v, b, me));
  const pick = <T>(xs: readonly T[]): T => xs[rng.int(xs.length)]!;

  const asked = v.proposals.find((x) => x.to === me);
  if (asked) return { type: "responder", id: asked.id, accept: rng.int(3) > 0 };
  if (v.turn === me && ["atacar", "reagrupar"].includes(v.phase) && rng.int(8) === 0) {
    const deal = randomDeal(v, me, rng);
    if (deal) return deal;
  }

  switch (v.phase) {
    case "inicio":
    case "refuerzos":
    case "incorporar": {
      const open = openCountries(v, me);
      const set = v.phase === "incorporar" && !v.traded && open.length ? findSet(v.me!.hand.map((c) => c.id).concat(v.continents[me]!.map(continentCard))) : null;
      if (set) return { type: "canjear", cards: set };
      const put = (ids: string[], n: number): Move => {
        const border = ids.filter((id) => enemies(id).length > 0);
        return { type: "colocar", country: pick(border.length ? border : ids), n };
      };
      for (const k of CONTINENT_IDS) {
        const here = open.filter((id) => continentOf(id) === k);
        const owed = (v.bonus[k] ?? 0) - here.reduce((a, id) => a + (v.placed[id] ?? 0), 0);
        if (owed > 0) return put(here, owed);
      }
      const left = toPlace(v) - placedSoFar(v);
      if (left) return put(open, left);
      const rich = mine.filter((id) => armiesAt(v, id, me) > MISSILE_COST + 3);
      if (rich.length && !Object.keys(v.built).length && rng.int(4) === 0) return { type: "armar", country: pick(rich), n: 1 };
      return { type: "listo" };
    }
    case "atacar": {
      const due = dueAssault(v, me);
      if (due) return { type: "asaltar", pact: due.id };
      for (const from of mine) {
        if (!missilesAt(v, from, me)) continue;
        for (const to of Object.keys(missileReach(v, me, from))) for (const target of enemiesAt(v, to, me)) if (!missileError(v, me, from, to, target)) return { type: "misil", from, to, target };
      }
      const options = mine.flatMap((from) => {
        const n = armiesAt(v, from, me);
        const near = around(from).concat(v.condo[from] ? [from] : []);
        return near.flatMap((to) => enemiesAt(v, to, me).map((target) => ({ from, to, target })))
          .filter(({ to, target }) => soleOwner(v, to) !== me && n >= 3 && n > armiesAt(v, to, target) && !attackError(v, me, from, to, target));
      });
      if (options.length) return { type: "atacar", ...pick(options) };
      return { type: "finAtaque" };
    }
    case "ocupar":
      return { type: "ocupar", n: v.pending[0]!.max };
    case "situacion":
      return { type: "darVuelta" };
    case "dados":
      return v.roll!.waiting.includes(me) ? { type: "tirar" } : { type: "tirar", player: v.roll!.waiting[0]! };
    case "aliado":
    case "reagrupar": {
      const zone = (id: string) => v.pacts.some((x) => x.kind === "zona" && x.country === id);
      for (const from of mine) {
        if (!movable(v, from, me) || enemies(from).length) continue;
        const to = around(from).find((b) => isAt(v, b, me) && enemies(b).length > 0 && !zone(b) && (v.phase !== "aliado" || b === v.allies[0]!.country));
        if (to) return { type: "reagrupar", from, to, n: movable(v, from, me) };
      }
      return { type: "terminar" };
    }
    default: {
      const card = v.me!.hand.find((c) => !cardError(v, me, c));
      return card ? { type: "usar", card: card.id } : { type: "terminar" };
    }
  }
}

/** Un pacto cualquiera que se pueda proponer, o romper uno que ya tiene. */
function randomDeal(v: View, me: string, rng: Pick<Random, "int">): Move | null {
  const pick = <T>(xs: readonly T[]): T | undefined => xs[rng.int(xs.length || 1)];
  const to = pick(v.order.filter((p) => p !== me && isAlive(v, p)));
  if (!to || v.proposals.some((x) => x.from === me)) return null;
  if (rng.int(3) === 0) {
    const own = v.pacts.find((x) => (x.a === me || x.b === me) && !x.breakBy && x.kind !== "tregua" && x.kind !== "agresion");
    if (own) return { type: "romper", pact: own.id };
    const shared = Object.keys(v.condo).find((id) => isAt(v, id, me) && v.condo[id]!.peace && !v.condo[id]!.breakBy);
    if (shared) return { type: "romper", pact: shared };
  }
  const offers: Offer[] = [];
  for (const from of presentIn(v, me))
    for (const x of COUNTRIES[from]!.borders) {
      if (soleOwner(v, x) === to) offers.push({ kind: "paises", from, to: x });
      offers.push({ kind: "zona", country: from }, { kind: "zona", country: x });
      for (const allyFrom of COUNTRIES[x]!.borders) if (isAt(v, allyFrom, to)) for (const leader of [me, to]) offers.push({ kind: "agresion", from, allyFrom, target: x, leader });
    }
  const good = offers.filter((t) => !offerError(v, me, to, t));
  const special = good.filter((t) => t.kind !== "paises");
  const terms = pick(special.length && rng.int(4) ? special : good);
  return terms ? { type: "proponer", to, terms } : null;
}

