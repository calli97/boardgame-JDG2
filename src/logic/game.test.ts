import { test } from "node:test";
import assert from "node:assert/strict";
import { createRandom, makePlayers, playRandom, TestMatch } from "@boardgames/testing";
import { botMove } from "./bot.ts";
import { continentCard, isSet, situationDeck, symbolOf, tradeValue, type Symbol } from "./cards.ts";
import game, { compareDice, initialArmies, type Move } from "./game.ts";
import type { Logic } from "./host.ts";
import { COUNTRIES, COUNTRY_IDS, CONTINENTS, CONTINENT_IDS, countriesOf, ISLANDS, type ContinentId } from "./map.ts";
import { COLORS, goalParts, isDone, objectiveCards, occupyText, type Goal } from "./objectives.ts";
import type { Offer } from "./pacts.ts";
import { attackDice, defenseDice, income, isBlocked, ownedBy, type State, type View } from "./state.ts";

type M = TestMatch<State, Move, View>;

const match = (players = 3, options = {}, seed = "s"): M => new TestMatch(game, { players: makePlayers(players, COLORS), seed, options });
function patch(m: M, f: (s: State) => void) {
  const s = m.state;
  f(s);
  m.setState(s);
}
type Army = Record<string, number>;
/** Tira los dados que falten, cada uno los suyos. */
function roll(m: M) {
  while (m.state.phase === "dados") m.play(m.state.roll!.waiting[0]!, { type: "tirar" });
}
/** Coloca todo en un turno, arma los misiles y avisa que terminó. */
function put(m: M, p: string, puts: Army, missiles: Army = {}) {
  for (const id of Object.keys(puts)) m.play(p, { type: "colocar", country: id, n: puts[id]! });
  for (const id of Object.keys(missiles)) for (let i = 0; i < missiles[id]!; i++) m.play(p, { type: "armar", country: id, n: 1 });
  m.play(p, { type: "listo" });
}
/** El admin (que juega de `player`, o mira con null) hace algo, como lo pasa el host 0.4.3. */
function admin(m: M, fn: "move" | "remove", player: string | null, move?: Move) {
  const ctx = { players: m.players, options: m.options, admin: true, random: createRandom(`${m.seq}-${JSON.stringify(m.state.log)}`) };
  const rules = game as Logic<State, Move, View>;
  const r = fn === "remove" ? rules.remove(m.state, player!, ctx) : rules.move(m.state, player as string, move!, ctx);
  if (r.ok) {
    // Como el host: el estado viaja en JSON, y nadie que salió puede tener que jugar.
    m.setState(JSON.parse(JSON.stringify(r.state)));
    assert.ok(m.active().every((p) => !m.state.out.includes(p)), `le toca a uno que salió: ${m.active()} (${m.state.phase})`);
    assert.ok(m.isOver() || m.active().length > 0);
  }
  return r;
}
const remove = (m: M, p: string) => assert.ok(admin(m, "remove", p).ok);

/**
 * Partida de 4 en la vuelta 2, con p1 atacando. Cada uno tiene los países
 * indicados y p4 el resto, con 1 ejército. Nadie cumple su objetivo solo.
 */
function battle(p1: Army, p2: Army = { angola: 1 }, p3: Army = { corea: 1 }): M {
  const m = match(4);
  patch(m, (s) => {
    for (const id of COUNTRY_IDS) {
      s.owner[id] = "p4";
      s.armies[id] = 1;
    }
    [p1, p2, p3].forEach((army, i) => {
      for (const id of Object.keys(army)) {
        s.owner[id] = "p" + (i + 1);
        s.armies[id] = army[id]!;
      }
    });
    // p4 pasaría de 45: que no gane solo por estar de relleno.
    Object.assign(s, { phase: "atacar", roll: null, lap: 2, incomeLap: 2, turn: "p1", starter: "p1", free: 0, situation: "clasico" });
    for (const p of s.order) s.goals[p] = [{ kind: "ocupar", id: "o4" }];
  });
  return m;
}
/** Como battle, pero el relleno se reparte para que nadie llegue a 45. */
function world(p1: Army, p2: Army, p3: Army = { corea: 1 }): M {
  const m = battle(p1, p2, p3);
  const used = [p1, p2, p3].flatMap(Object.keys);
  patch(m, (s) => {
    const free = COUNTRY_IDS.filter((id) => !used.includes(id));
    free.filter((id) => !["ams", "oce"].includes(COUNTRIES[id]!.continent)).forEach((id, i) => { if (i % 2) s.owner[id] = "p3"; });
  });
  return m;
}
/** Repite el ataque, reponiendo los ejércitos, hasta que el defensor se queda sin nadie. */
function conquer(m: M, player: string, from: string, to: string, left = 10, target?: string) {
  for (let i = 0; i < 300; i++) {
    patch(m, (s) => {
      if (s.owner[from] === player) s.armies[from] = left;
      else s.condo[from]!.armies = left;
      if (!target || s.owner[to] === target) s.armies[to] = 1;
      else s.condo[to]!.armies = 1;
    });
    m.play(player, target ? { type: "atacar", from, to, target } : { type: "atacar", from, to });
    roll(m);
    const e = m.state.events.find((x) => x.type === "ataque")!;
    if (e.type === "ataque" && e.conquered) return;
  }
  throw new Error("no conquistó");
}
/** p1 propone y el otro acepta. */
function agree(m: M, to: string, terms: Offer) {
  m.play("p1", { type: "proponer", to, terms });
  m.play(to, { type: "responder", id: m.state.proposals.at(-1)!.id, accept: true });
}
const pass = (m: M, p: string) => {
  if (m.state.phase === "incorporar") {
    const s = m.state;
    const puts: Army = { [ownedBy(s, p)[0]!]: s.free };
    for (const k of CONTINENT_IDS) if (s.bonus[k]) puts[countriesOf(k)[0]!] = (puts[countriesOf(k)[0]!] ?? 0) + s.bonus[k]!;
    put(m, p, puts);
  }
  while (m.state.turn === p && m.state.phase !== "incorporar" && m.state.phase !== "situacion") m.play(p, { type: "terminar" });
};

test("el mapa: 72 países, 7 continentes, límites simétricos y los del tablero", () => {
  assert.equal(COUNTRY_IDS.length, 72);
  const sizes: Record<ContinentId, number> = { ams: 8, amc: 6, amn: 12, eur: 16, asi: 16, afr: 8, oce: 6 };
  for (const k of CONTINENT_IDS) assert.equal(countriesOf(k).length, sizes[k]);
  for (const a of COUNTRY_IDS)
    for (const b of COUNTRIES[a]!.borders) {
      assert.ok(COUNTRIES[b], `${a} limita con ${b}, que no existe`);
      assert.ok(COUNTRIES[b]!.borders.includes(a), `${a} limita con ${b} pero no al revés`);
    }
  for (const pair of ["nigeria uruguay", "alaska chukchi", "chile australia", "nuevazelanda tasmania", "tasmania australia", "australia sumatra", "australia filipinas", "australia tonga",
    "argentina brasil", "argentina uruguay", "brasil sahara", "espana portugal", "colombia nicaragua", "nicaragua elsalvador", "colombia chile", "iran ucrania", "rusia ucrania", "ucrania bielorrusia", "irak egipto", "israel egipto", "polonia egipto", "egipto madagascar", "alaska kamchatka", "california tonga", "bielorrusia polonia"]) {
    const [a, b] = pair.split(" ") as [string, string];
    assert.ok(COUNTRIES[a]!.borders.includes(b), pair);
  }
  assert.ok(!COUNTRIES.nuevazelanda!.borders.includes("australia") && !COUNTRIES.colombia!.borders.includes("elsalvador"));
  assert.ok(!COUNTRIES.finlandia!.borders.includes("polonia") && !COUNTRIES.mauritania!.borders.includes("uruguay"));
  for (const id of ISLANDS) assert.ok(COUNTRIES[id], id);
});

test("mazos: 72 tarjetas con sus figuras y 50 de situación", () => {
  const n = (s: Symbol) => COUNTRY_IDS.filter((id) => symbolOf(id) === s).length;
  assert.deepEqual((["avion", "tanque", "granada", "barco", "soldado", "super"] as const).map(n), [14, 14, 14, 14, 10, 6]);
  const deck = situationDeck(COLORS);
  assert.equal(deck.length, 50);
  assert.equal(deck.filter((c) => c === "clasico").length, 20);
  assert.equal(deck.filter((c) => c.startsWith("descanso-")).length, 6);
});

test("canjes: valores y combinaciones con comodines, supertarjetas y continentes", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(tradeValue), [6, 10, 15, 20, 25]);
  const of = (s: Symbol, i = 0) => COUNTRY_IDS.filter((id) => symbolOf(id) === s)[i]!;
  const c = continentCard;
  assert.ok(isSet([of("avion"), of("avion", 1), of("avion", 2)]));
  assert.ok(isSet([of("avion"), of("granada"), of("barco")]));
  assert.ok(isSet([of("avion"), of("soldado"), of("barco")]));
  assert.ok(isSet([of("avion"), of("avion", 1), of("soldado")]));
  assert.ok(!isSet([of("avion"), of("avion", 1), of("barco")]));
  assert.ok(!isSet([of("avion"), of("barco")]));
  assert.ok(isSet([of("super")]) && isSet([c("asi")]) && isSet([c("eur")]) && isSet([c("amn")]));
  assert.ok(!isSet([of("super"), of("avion"), of("barco")]));
  assert.ok(isSet([c("ams"), of("barco")]) && isSet([c("afr"), of("granada")]) && isSet([c("ams"), c("oce")]));
  assert.ok(!isSet([c("ams"), of("avion")]) && !isSet([c("ams"), c("afr")]) && !isSet([c("ams"), of("barco"), of("granada")]));
  assert.ok(isSet([c("amc"), c("oce"), of("avion")]));
});

test("dados: ejemplos del manual, superioridad, viento y nieve", () => {
  assert.deepEqual(compareDice([6, 5, 1], [6, 4, 2]), { attackLoss: 2, defenseLoss: 1 });
  assert.deepEqual(compareDice([5, 5, 4, 2], [4, 5, 2].sort((a, b) => b - a)), { attackLoss: 1, defenseLoss: 2 });
  // Con dados de más, nadie pierde más ejércitos de los que tiene en juego.
  assert.deepEqual(compareDice([1, 1], [6, 6], 1, 2), { attackLoss: 1, defenseLoss: 0 });
  assert.deepEqual([1, 2, 3, 4, 9].map((n) => attackDice(n, 1)), [0, 1, 2, 3, 3]);
  assert.deepEqual([attackDice(6, 3), attackDice(5, 3), attackDice(20, 2)], [4, 3, 3]);
  assert.deepEqual([1, 2, 3, 4, 20].map((n) => attackDice(n, 1, "viento")), [0, 2, 3, 4, 4]);
  assert.equal(attackDice(20, 5, "viento"), 4);
  assert.deepEqual([1, 2, 3, 8].map((n) => defenseDice(n)), [1, 2, 3, 3]);
  assert.deepEqual([1, 2, 3, 8].map((n) => defenseDice(n, "nieve")), [2, 3, 4, 4]);
});

test("preparación: 8 y 4 por turnos (18 de a 2), y recién ahí la primera tarjeta de situación", () => {
  assert.deepEqual([initialArmies(2), initialArmies(3), initialArmies(6)], [[18], [8, 4], [8, 4]]);
  const m = match(5);
  assert.deepEqual(m.active(), m.state.order);
  roll(m);
  assert.deepEqual(m.state.order.map((p) => ownedBy(m.state, p).length).sort(), [14, 14, 14, 15, 15]);
  const first = Number(m.state.turn[1]) - 1;
  for (const n of [8, 4])
    for (let i = 0; i < 5; i++) {
      const p = "p" + (((first + i) % 5) + 1);
      const mine = ownedBy(m.state, p)[0]!;
      const other = COUNTRY_IDS.find((id) => m.state.owner[id] !== p)!;
      m.reject(p, { type: "colocar", country: mine, n: n + 1 }, "colocar");
      m.reject(p, { type: "colocar", country: other, n: 1 }, "colocar");
      m.play(p, { type: "colocar", country: mine, n: n - 1 });
      m.reject(p, { type: "listo" }, "colocar");
      put(m, p, { [mine]: 1 });
    }
  assert.deepEqual([m.state.phase, m.state.situation], ["situacion", null]);
  m.play(m.state.starter, { type: "darVuelta" });
  const s = m.state;
  assert.equal(s.lap, 1);
  assert.ok(s.situation && s.events.some((e) => e.type === "situacion"));
  assert.equal(COUNTRY_IDS.reduce((a, id) => a + s.armies[id]!, 0), 72 + 5 * 12);
});

test("en la primera vuelta se ataca sin incorporar y el que abre rota", () => {
  const m = match(4);
  roll(m);
  const rng = { int: () => 1 };
  const openers: string[] = [];
  let lap = 0;
  for (let i = 0; i < 400 && lap < 5; i++) {
    const s = m.state;
    if (s.phase === "situacion") {
      m.play(s.turn, { type: "darVuelta" });
      lap = s.lap;
      openers.push(s.starter);
      patch(m, (x) => { x.situation = "clasico"; if (x.phase === "refuerzos" || x.phase === "dados") { x.phase = "incorporar"; x.free = 0; x.roll = null; } });
      if (lap === 1) patch(m, (x) => { x.phase = "atacar"; x.turn = x.starter; x.free = 0; });
      if (lap === 1) assert.equal(m.state.phase, "atacar");
    }
    const p = m.state.turn;
    m.play(p, ["inicio", "incorporar", "refuerzos"].includes(m.state.phase) ? botMove(m.view(p), p, rng) : { type: "terminar" });
  }
  const first = Number(openers[0]![1]) - 1;
  assert.deepEqual(openers, [0, 1, 2, 3, 4].map((i) => "p" + (((first + i) % 4) + 1)));
});

/** Quién hizo qué en una vuelta entera, desde que se da vuelta la tarjeta. */
function lapOrder(m: M): string[] {
  const seen: string[] = [];
  m.play(m.state.turn, { type: "darVuelta" });
  while (m.state.situation) {
    const { turn, phase } = m.state;
    seen.push(`${turn} ${phase}`);
    if (phase === "incorporar") pass(m, turn);
    else while (m.state.situation && m.state.turn === turn) m.play(turn, { type: "terminar" });
  }
  return seen;
}

test("desde la segunda vuelta incorporan todos antes del primer ataque", () => {
  const m = world({ chile: 1 }, { angola: 1 });
  patch(m, (s) => { s.situations = ["clasico", "clasico"]; });
  for (const p of ["p1", "p2", "p3", "p4"]) pass(m, p);
  const round = (order: string[]) => ["incorporar", "atacar"].flatMap((x) => order.map((p) => `${p} ${x}`));
  assert.deepEqual(lapOrder(m), round(["p2", "p3", "p4", "p1"]));
  assert.deepEqual(lapOrder(m), round(["p3", "p4", "p1", "p2"]));
});

test("una vuelta guardada con la 0.3 termina como empezó, sin repetir turnos", () => {
  const m = world({ chile: 1 }, { angola: 1 });
  patch(m, (s) => {
    delete s.incomeLap;
    s.situations = ["clasico"];
    Object.assign(s, { turn: "p3", phase: "incorporar", ...income(s, "p3") });
  });
  pass(m, "p3");
  assert.deepEqual([m.state.phase, m.state.turn], ["incorporar", "p4"]);
  pass(m, "p4");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.lap], ["situacion", "p2", 3]);
  assert.deepEqual(lapOrder(m).slice(0, 5), ["p2 incorporar", "p3 incorporar", "p4 incorporar", "p1 incorporar", "p2 atacar"]);
});

test("incorporar: mínimo 4, mitad hacia abajo y bonus dentro del continente", () => {
  const oce = Object.fromEntries(countriesOf("oce").map((id) => [id, 1]));
  const m = world({ ...oce, chile: 1 }, { angola: 1 });
  assert.deepEqual(income(m.state, "p1"), { free: 4, bonus: { oce: CONTINENTS.oce.bonus } });
  patch(m, (s) => { for (const id of countriesOf("eur").slice(0, 12)) s.owner[id] = "p1"; });
  assert.equal(income(m.state, "p1").free, 9); // 19 países
  patch(m, (s) => { Object.assign(s, { phase: "incorporar", ...income(s, "p1") }); });
  m.reject("p1", { type: "colocar", country: "chile", n: 10 }, "colocar");
  m.play("p1", { type: "colocar", country: "chile", n: 9 });
  m.reject("p1", { type: "colocar", country: "chile", n: 1 }, "colocar");
  put(m, "p1", { tonga: 3 });
  assert.deepEqual([m.state.phase, m.state.turn], ["incorporar", "p2"]);
});

test("misiles: se ponen de a 6 ejércitos y siempre queda 1", () => {
  const m = world({ argentina: 6, chile: 1 }, { angola: 1 });
  patch(m, (s) => { Object.assign(s, { phase: "incorporar", free: 10, bonus: {} }); });
  m.reject("p1", { type: "armar", country: "argentina", n: 1 }, "colocar");
  put(m, "p1", { argentina: 1, chile: 9 }, { argentina: 1, chile: 1 });
  const s = m.state;
  assert.deepEqual([s.armies.argentina, s.missiles.argentina, s.armies.chile, s.missiles.chile], [1, 1, 4, 1]);
});

test("misiles: 3, 2 o 1 según la distancia, con los ejemplos del manual", () => {
  const m = world({ nuevazelanda: 1, argentina: 1 }, { tasmania: 4, australia: 9, sumatra: 9, filipinas: 9, tonga: 9, malasia: 9 });
  patch(m, (s) => { s.missiles.nuevazelanda = 9; s.missiles.argentina = 1; });
  const fire = (to: string, from = "nuevazelanda") => m.play("p1", { type: "misil", from, to });
  fire("tasmania");
  assert.equal(m.state.armies.tasmania, 1);
  fire("australia");
  for (const to of ["sumatra", "filipinas", "tonga"]) fire(to);
  assert.deepEqual(["australia", "sumatra", "filipinas", "tonga"].map((id) => m.state.armies[id]), [7, 8, 8, 8]);
  assert.equal(m.state.missiles.nuevazelanda, 4);
  m.reject("p1", { type: "misil", from: "nuevazelanda", to: "malasia" }, "misil");
  // Escudo: hacen falta más misiles que los del atacado.
  patch(m, (s) => { s.missiles.australia = 1; });
  m.reject("p1", { type: "misil", from: "argentina", to: "australia" }, "misil");
  patch(m, (s) => { s.missiles.argentina = 2; });
  fire("australia", "argentina");
  assert.equal(m.state.armies.australia, 5);
});

test("misiles: al atacado siempre le queda 1, y se cuenta el daño real", () => {
  const m = world({ nuevazelanda: 1 }, { tasmania: 3, australia: 2, tonga: 1 });
  patch(m, (s) => { s.missiles.nuevazelanda = 5; });
  const fire = (to: string) => {
    m.play("p1", { type: "misil", from: "nuevazelanda", to });
    const hit = m.state.events.filter((e) => e.type === "misil").at(-1);
    return [m.state.armies[to], hit?.type === "misil" && hit.damage];
  };
  assert.deepEqual(fire("tasmania"), [1, 2]); // a 1 frontera destruiría 3
  assert.deepEqual(fire("australia"), [1, 1]); // a 2 fronteras destruiría 2
  patch(m, (s) => { s.armies.tasmania = 2; });
  assert.deepEqual(fire("tasmania"), [1, 1]);
  // Con 1 solo no destruiría nada: no se puede, y el misil no se gasta.
  for (const to of ["tasmania", "tonga"]) m.reject("p1", { type: "misil", from: "nuevazelanda", to }, "misil");
  assert.equal(m.state.missiles.nuevazelanda, 2);
  // En un condominio cuenta solo lo del atacado.
  patch(m, (s) => {
    s.armies.tasmania = 5;
    s.condo.tasmania = { player: "p3", armies: 2, missiles: 0, allied: true, peace: true, breakBy: null };
  });
  m.play("p1", { type: "misil", from: "nuevazelanda", to: "tasmania", target: "p3" });
  assert.deepEqual([m.state.armies.tasmania, m.state.condo.tasmania?.armies], [5, 1]);
});

test("conquistar: pasan de 1 a 3, y el misil capturado sirve en el mismo turno", () => {
  const m = world({ nuevazelanda: 10 }, { tasmania: 1, australia: 9 });
  patch(m, (s) => { s.missiles.nuevazelanda = 1; s.missiles.tasmania = 1; });
  conquer(m, "p1", "nuevazelanda", "tasmania");
  assert.equal(m.state.phase, "ocupar");
  m.reject("p1", { type: "terminar" }, "fase");
  m.reject("p1", { type: "ocupar", n: 4 }, "cantidad");
  m.reject("p1", { type: "ocupar", n: 0 }, "cantidad");
  const before = m.state.armies.nuevazelanda!;
  m.play("p1", { type: "ocupar", n: 3 });
  assert.deepEqual([m.state.armies.tasmania, m.state.armies.nuevazelanda, m.state.missiles.tasmania, m.state.missiles.nuevazelanda], [3, before - 2, 1, 1]);
  m.play("p1", { type: "misil", from: "tasmania", to: "australia" });
  assert.equal(m.state.armies.australia, 6);
  // El misil se mueve recién al reagrupar.
  m.play("p1", { type: "reagrupar", from: "nuevazelanda", to: "tasmania", n: 0, missiles: 1 });
  assert.equal(m.state.missiles.tasmania, 1);
  m.reject("p1", { type: "misil", from: "tasmania", to: "australia" }, "fase");
});

test("situación: fronteras abiertas y cerradas, también para los misiles", () => {
  const m = world({ chile: 9 }, { australia: 9, argentina: 9 });
  patch(m, (s) => { s.missiles.chile = 1; s.situation = "abiertas"; });
  const again = () => { roll(m); patch(m, (s) => { Object.assign(s, { phase: "atacar", pending: [] }); s.armies.chile = 9; }); };
  m.reject("p1", { type: "atacar", from: "chile", to: "argentina" }, "ataque");
  m.reject("p1", { type: "misil", from: "chile", to: "argentina" }, "misil");
  m.play("p1", { type: "atacar", from: "chile", to: "australia" });
  again();
  patch(m, (s) => { s.situation = "cerradas"; });
  m.reject("p1", { type: "atacar", from: "chile", to: "australia" }, "ataque");
  m.play("p1", { type: "atacar", from: "chile", to: "argentina" });
});

test("situación: descanso, crisis y refuerzos", () => {
  /** Termina la vuelta 2 con esa tarjeta arriba del mazo; abre p2. */
  const next = (...cards: string[]) => {
    const m = world({ chile: 1 }, { angola: 1, nigeria: 1 });
    patch(m, (s) => { s.starter = "p2"; s.turn = "p1"; s.starter = "p1"; s.situations = cards; });
    for (const p of ["p1", "p2", "p3", "p4"]) pass(m, p);
    m.reject("p1", { type: "darVuelta" }, "turno");
    m.play("p2", { type: "darVuelta" });
    return m;
  };
  // makePlayers da los colores en orden: p1 blanco, p2 negro, p3 rojo, p4 azul.
  const rest = next("descanso-verde", "descanso-negro");
  assert.equal(rest.state.situation, "descanso-negro"); // verde no juega: se cambió
  assert.equal(rest.state.turn, "p2");
  // p2 incorpora con los demás, pero los ataques los abre p3.
  for (const p of ["p2", "p3", "p4", "p1"]) {
    assert.deepEqual([rest.state.phase, rest.state.turn], ["incorporar", p]);
    pass(rest, p);
  }
  assert.deepEqual([rest.state.phase, rest.state.turn], ["atacar", "p3"]);

  const crisis = next("crisis");
  assert.deepEqual(crisis.active(), ["p1", "p2", "p3", "p4"]);
  for (const p of ["p3", "p1", "p4", "p2"]) crisis.play(p, { type: "tirar" });
  const dice = crisis.state.events.find((x) => x.type === "tirada")!.roll.dice;
  const min = Math.min(...Object.values(dice).map((d) => d[0]!));
  assert.deepEqual(crisis.state.crisis, crisis.state.order.filter((p) => dice[p]![0] === min));
  assert.deepEqual([crisis.state.phase, crisis.state.turn], ["incorporar", "p2"]);

  const extra = next("refuerzos");
  assert.deepEqual([extra.state.phase, extra.state.turn, extra.state.free], ["refuerzos", "p2", 1]);
  put(extra, "p2", { angola: 1 });
  assert.equal(extra.state.turn, "p3");
  for (const p of ["p3", "p4"]) put(extra, p, { [ownedBy(extra.state, p)[0]!]: extra.state.free });
  // p1 tiene 1 país: la mitad es 0 y se saltea.
  assert.deepEqual([extra.state.phase, extra.state.turn], ["incorporar", "p2"]);
});

test("crisis: quien sacó el más bajo conquista pero no levanta tarjeta", () => {
  const m = world({ chile: 9 }, { argentina: 1, angola: 1 });
  patch(m, (s) => { s.situation = "crisis"; s.crisis = ["p1"]; });
  conquer(m, "p1", "chile", "argentina");
  m.play("p1", { type: "ocupar", n: 1 }).play("p1", { type: "terminar" });
  assert.deepEqual([m.state.turn, m.state.hands.p1!.length], ["p2", 0]);
});

test("bloqueo: no recibe ejércitos hasta que se abre, y nunca si es el único país", () => {
  const ring = Object.fromEntries(COUNTRIES.uruguay!.borders.map((id) => [id, 2]));
  const m = world({ uruguay: 1, tonga: 1 }, { ...ring, angola: 1 });
  assert.ok(isBlocked(m.state, "uruguay", "p1"));
  assert.ok(!isBlocked(m.state, "tonga", "p1")); // tiene un solo limítrofe
  patch(m, (s) => { Object.assign(s, { phase: "incorporar", free: 4 }); });
  m.reject("p1", { type: "colocar", country: "uruguay", n: 4 }, "colocar");
  patch(m, (s) => { s.armies.brasil = 1; });
  assert.ok(!isBlocked(m.state, "uruguay", "p1"));
  patch(m, (s) => { s.armies.brasil = 2; s.owner.argentina = "p4"; });
  assert.ok(!isBlocked(m.state, "uruguay", "p1")); // dos colores
  patch(m, (s) => { s.owner.argentina = "p2"; s.owner.tonga = "p2"; });
  assert.ok(!isBlocked(m.state, "uruguay", "p1")); // es el único
  put(m, "p1", { uruguay: 4 });
});

test("ataque: cada uno tira sus dados, en cualquier orden, y nadie tira por otro", () => {
  const m = world({ argentina: 9 }, { brasil: 9 });
  m.play("p1", { type: "atacar", from: "argentina", to: "brasil" });
  assert.deepEqual(m.active(), ["p1", "p2"]);
  assert.deepEqual(m.state.roll!.count, { p1: 3, p2: 3 });
  m.reject("p1", { type: "atacar", from: "argentina", to: "brasil" }, "fase");
  m.reject("p1", { type: "terminar" }, "fase");
  m.reject("p3", { type: "tirar" }, "dados");
  m.play("p2", { type: "tirar" });
  m.reject("p2", { type: "tirar" }, "dados");
  assert.equal(m.state.armies.argentina! + m.state.armies.brasil!, 18);
  const mine = m.state.roll!.dice.p2;
  // El que ya tiró y el que no juega el ataque no pueden tirar por el que falta.
  for (const p of ["p2", "p3"]) m.reject(p, { type: "tirar", player: "p1" }, "admin");
  assert.deepEqual(m.active(), ["p1"]);
  m.play("p1", { type: "tirar" });
  const s = m.state;
  assert.deepEqual([s.phase, s.roll, s.armies.argentina! + s.armies.brasil!], ["atacar", null, 15]);
  const [thrown, e] = s.events;
  assert.ok(thrown!.type === "tirada" && thrown!.player === "p1");
  assert.ok(e!.type === "ataque" && e!.defense.join() === mine!.join());
});

test("quién empieza: tiran todos y los empatados vuelven a tirar", () => {
  let ties = 0;
  for (let i = 0; i < 20; i++) {
    const m = match(4, {}, "d" + i);
    while (m.state.phase === "dados") {
      const waiting = m.state.roll!.waiting;
      for (const p of waiting) m.play(p, { type: "tirar" });
      const e = m.state.events;
      const dice = e.find((x) => x.type === "tirada")!.roll.dice;
      const max = Math.max(...waiting.map((p) => dice[p]![0]!));
      const best = waiting.filter((p) => dice[p]![0] === max);
      if (best.length > 1) {
        ties++;
        assert.deepEqual(m.state.roll!.waiting, best);
      } else assert.deepEqual([m.state.phase, m.state.turn, m.state.starter], ["inicio", best[0], best[0]]);
    }
  }
  assert.ok(ties > 0);
});

test("colocar de a uno: se ve al momento, se puede sacar y desarmar hasta decir listo", () => {
  const m = world({ argentina: 1, chile: 1 }, { angola: 1 });
  patch(m, (s) => { Object.assign(s, { phase: "incorporar", free: 8, bonus: {} }); });
  m.play("p1", { type: "colocar", country: "argentina", n: 1 });
  assert.deepEqual([m.view("p3").armies.argentina, m.view("p3").placed], [2, { argentina: 1 }]);
  m.reject("p1", { type: "colocar", country: "argentina", n: -2 }, "colocar");
  m.reject("p1", { type: "colocar", country: "chile", n: -1 }, "colocar");
  m.reject("p1", { type: "colocar", country: "argentina", n: 0 }, "colocar");
  m.play("p1", { type: "colocar", country: "argentina", n: 6 }).play("p1", { type: "armar", country: "argentina", n: 1 });
  assert.deepEqual([m.state.armies.argentina, m.state.missiles.argentina], [2, 1]);
  m.reject("p1", { type: "colocar", country: "argentina", n: -3 }, "colocar"); // están en el misil
  m.play("p1", { type: "armar", country: "argentina", n: -1 }).play("p1", { type: "colocar", country: "argentina", n: -3 });
  m.reject("p1", { type: "armar", country: "argentina", n: -1 }, "colocar");
  put(m, "p1", { chile: 4 });
  assert.deepEqual([m.state.phase, m.state.armies.argentina, m.state.armies.chile, m.state.placed], ["incorporar", 5, 5, {}]);
});

test("reagrupar: a un limítrofe propio, sin cadenas, y no se ataca más", () => {
  const m = world({ argentina: 5, brasil: 2, sahara: 1 }, { angola: 1 });
  m.play("p1", { type: "reagrupar", from: "argentina", to: "brasil", n: 4 });
  m.reject("p1", { type: "atacar", from: "brasil", to: "colombia" }, "fase");
  // Brasil tenía 2: sale 1, aunque ahora tenga 6.
  m.reject("p1", { type: "reagrupar", from: "brasil", to: "sahara", n: 2 }, "cantidad");
  m.play("p1", { type: "reagrupar", from: "brasil", to: "sahara", n: 1 });
  m.reject("p1", { type: "reagrupar", from: "brasil", to: "argentina", n: 1 }, "cantidad");
  // Sahara tenía 1: lo que recibe no lo habilita a mover.
  m.reject("p1", { type: "reagrupar", from: "sahara", to: "brasil", n: 1 }, "cantidad");
  m.reject("p1", { type: "reagrupar", from: "argentina", to: "sahara", n: 1 }, "limite");
  m.play("p1", { type: "terminar" });
  assert.equal(m.state.turn, "p2");
});

test("tarjetas: +3 si el país es propio, 2 conquistas desde el tercer canje y tope de 5", () => {
  const start = (f: (s: State) => void) => {
    const m = world({ chile: 9 }, { argentina: 1, bolivia: 1, angola: 1 });
    patch(m, (s) => { s.deck = ["chile", ...s.deck.filter((c) => c !== "chile")]; f(s); });
    conquer(m, "p1", "chile", "argentina");
    m.play("p1", { type: "ocupar", n: 1 });
    return m;
  };
  const m = start(() => {});
  m.play("p1", { type: "terminar" });
  assert.equal(m.state.phase, "tarjeta");
  assert.deepEqual(m.view("p2").events, [{ type: "robar", player: "p1", card: null }]);
  const before = m.state.armies.chile!;
  m.play("p1", { type: "usar", card: "chile" });
  assert.equal(m.state.armies.chile, before + 3);
  assert.deepEqual([m.state.turn, m.state.hands.p1], ["p2", [{ id: "chile", used: true }]]);

  const three = start((s) => { s.trades.p1 = 3; });
  three.play("p1", { type: "terminar" });
  assert.equal(three.state.hands.p1!.length, 0);
  const two = start((s) => { s.trades.p1 = 3; });
  conquer(two, "p1", "chile", "bolivia");
  two.play("p1", { type: "ocupar", n: 1 }).play("p1", { type: "terminar" });
  assert.equal(two.state.hands.p1!.length, 1);

  const five = COUNTRY_IDS.slice(10, 15).map((id) => ({ id, used: true }));
  const full = start((s) => { s.hands.p1 = five; });
  full.play("p1", { type: "terminar" });
  assert.equal(full.state.hands.p1!.length, 5);
});

test("canje: uno por vuelta, y la tarjeta de continente se usa una sola vez", () => {
  const ams = Object.fromEntries(countriesOf("ams").map((id) => [id, 1]));
  const m = world({ ...ams, chile: 9 }, { argentina: 1, angola: 1 });
  conquer(m, "p1", "chile", "argentina");
  m.play("p1", { type: "ocupar", n: 1 }).play("p1", { type: "terminar" });
  assert.deepEqual(m.state.continents.p1, ["ams"]);
  const ship = COUNTRY_IDS.find((id) => symbolOf(id) === "barco")!;
  const supers = COUNTRY_IDS.find((id) => symbolOf(id) === "super")!;
  patch(m, (s) => {
    Object.assign(s, { phase: "incorporar", turn: "p1", free: 4, bonus: { ams: 4 } });
    s.hands.p1 = [ship, supers].map((id) => ({ id, used: true }));
    s.deck = s.deck.filter((c) => c !== ship && c !== supers);
  });
  m.reject("p1", { type: "canjear", cards: ["cont:asi"] }, "canje");
  m.play("p1", { type: "canjear", cards: ["cont:ams", ship] });
  assert.deepEqual([m.state.free, m.state.continents.p1, m.state.usedContinents.p1, m.state.discard], [10, [], ["ams"], [ship]]);
  m.reject("p1", { type: "canjear", cards: [supers] }, "canje");
});

test("si se pierde el continente, vuelve la tarjeta que no se usó", () => {
  const oce = Object.fromEntries(countriesOf("oce").map((id) => [id, 1]));
  const m = world({ chile: 9 }, { ...oce, angola: 1 });
  patch(m, (s) => { s.continents.p2 = ["oce"]; });
  conquer(m, "p1", "chile", "australia");
  assert.deepEqual(m.state.continents.p2, []);
});

test("pactos: lo que abarcan, y se rompen con aviso o cuando otro ocupa el país", () => {
  const m = world({ argentina: 9, chile: 9, israel: 9 }, { brasil: 1, bolivia: 1, egipto: 1 });
  m.reject("p2", { type: "proponer", to: "p1", terms: { kind: "mundial" } }, "turno");
  m.reject("p1", { type: "proponer", to: "p2", terms: { kind: "paises", from: "brasil", to: "argentina" } }, "pacto");
  agree(m, "p2", { kind: "paises", from: "argentina", to: "brasil" });
  m.reject("p1", { type: "atacar", from: "argentina", to: "brasil" }, "ataque");
  m.play("p1", { type: "atacar", from: "argentina", to: "bolivia" });
  roll(m);
  if (m.state.phase === "ocupar") m.play("p1", { type: "ocupar", n: 1 });
  agree(m, "p2", { kind: "fronteras", continents: ["asi", "afr"] });
  m.reject("p1", { type: "atacar", from: "israel", to: "egipto" }, "ataque");

  // Romper: sigue valiendo hasta que termine el próximo turno del otro.
  m.play("p1", { type: "romper", pact: m.state.pacts[0]!.id });
  m.reject("p1", { type: "atacar", from: "argentina", to: "brasil" }, "ataque");
  pass(m, "p1");
  assert.equal(m.state.pacts.length, 2);
  pass(m, "p2");
  assert.deepEqual(m.state.pacts.map((x) => x.kind), ["fronteras"]);

  // Un tercero ocupa uno de los países.
  const other = world({ argentina: 9 }, { brasil: 9 }, { uruguay: 9 });
  agree(other, "p2", { kind: "paises", from: "argentina", to: "brasil" });
  patch(other, (s) => { s.turn = "p3"; });
  conquer(other, "p3", "uruguay", "brasil");
  assert.equal(other.state.pacts.length, 0);
});

test("pacto en un continente: el país que se conquista ahí también entra", () => {
  const m = world({ argentina: 9 }, { brasil: 1, angola: 1 });
  agree(m, "p2", { kind: "continente", continent: "ams" });
  conquer(m, "p1", "argentina", "uruguay");
  m.play("p1", { type: "ocupar", n: 3 });
  m.reject("p1", { type: "atacar", from: "uruguay", to: "brasil" }, "ataque");
});

test("un misil no sobrevuela un pacto: el ejemplo de Colombia y Nicaragua", () => {
  const m = world({ colombia: 1, chile: 1, mexico: 1 }, { nicaragua: 9, elsalvador: 9 });
  patch(m, (s) => { s.missiles.colombia = s.missiles.chile = s.missiles.mexico = 1; });
  agree(m, "p2", { kind: "paises", from: "colombia", to: "nicaragua" });
  for (const from of ["colombia", "chile"]) for (const to of ["elsalvador", "nicaragua"]) m.reject("p1", { type: "misil", from, to }, "misil");
  m.play("p1", { type: "misil", from: "mexico", to: "elsalvador" });
  assert.equal(m.state.armies.elsalvador, 7); // a dos fronteras
});

test("zona internacional: desde el tercer canje, queda con 1 y hay multa si no se toma", () => {
  const make = () => {
    const m = world({ nuevazelanda: 9 }, { australia: 9, tasmania: 1, angola: 1 });
    m.reject("p1", { type: "proponer", to: "p2", terms: { kind: "zona", country: "tasmania" } }, "pacto");
    patch(m, (s) => { s.trades.p1 = s.trades.p2 = 3; s.hands.p1 = [{ id: "cuba", used: true }]; s.deck = s.deck.filter((c) => c !== "cuba"); });
    agree(m, "p2", { kind: "zona", country: "tasmania" });
    return m;
  };
  const lazy = make();
  lazy.play("p1", { type: "terminar" });
  assert.equal(lazy.state.hands.p1!.length, 0);
  assert.deepEqual(lazy.status().phase === "playing" && lazy.active(), ["p2"]);
  lazy.play("p2", { type: "responder", id: lazy.state.proposals[0]!.id, accept: false });
  assert.equal(lazy.state.pacts.length, 0);

  const ok = make();
  conquer(ok, "p1", "nuevazelanda", "tasmania");
  assert.equal(ok.state.phase, "atacar"); // pasa 1 solo, sin preguntar
  ok.reject("p1", { type: "reagrupar", from: "nuevazelanda", to: "tasmania", n: 1 }, "zona");
  ok.play("p1", { type: "terminar" });
  assert.deepEqual([ok.state.hands.p1!.length, ok.state.armies.tasmania], [1, 1]);
});

/** Irán (p1) y Rusia (p2) contra Ucrania (p3), como en el manual. */
function alliance(iran = 9, rusia = 9, ucrania = 1): M {
  const m = world({ iran, argentina: 1 }, { rusia, angola: 1 }, { ucrania, bielorrusia: 1, corea: 1 });
  agree(m, "p2", { kind: "agresion", from: "iran", allyFrom: "rusia", target: "ucrania", leader: "p1" });
  return m;
}
function assault(m: M) {
  m.play("p1", { type: "asaltar", pact: m.state.pacts.find((x) => x.kind === "agresion")!.id });
  for (let i = 0; i < 100 && m.state.assault; i++) roll(m);
}

test("pacto de agresión: es obligatorio, se turnan y queda en condominio", () => {
  const m = alliance(9, 9, 6);
  m.reject("p1", { type: "terminar" }, "pacto");
  m.reject("p1", { type: "atacar", from: "iran", to: "ucrania" }, "ataque");
  m.play("p1", { type: "asaltar", pact: m.state.pacts[0]!.id });
  assert.deepEqual(m.active(), ["p1", "p3"]);
  m.reject("p2", { type: "retirarse" }, "turno");
  m.reject("p1", { type: "retirarse" }, "pacto");
  m.play("p1", { type: "tirar" }).play("p3", { type: "tirar" });
  assert.equal(m.state.assault!.next, "p2");
  assert.deepEqual(m.active(), ["p2", "p3"]);
  assert.deepEqual(m.state.events.map((e) => e.type), ["tirada", "ataque", "anuncio"]);
});

test("condominio: un aliado con dos en el mismo turno no mueve dos veces lo mismo", () => {
  const m = world({ argentina: 1, iran: 1, turquia: 1 }, { rusia: 5, angola: 1 });
  patch(m, (s) => {
    for (const country of ["iran", "turquia"]) {
      s.condo[country] = { player: "p2", armies: country === "iran" ? 2 : 1, missiles: 0, allied: true, peace: true, breakBy: null };
      s.allies.push({ player: "p2", country });
    }
    s.missiles.rusia = 1;
  });
  m.play("p1", { type: "terminar" });
  m.play("p2", { type: "reagrupar", from: "rusia", to: "iran", n: 4, missiles: 1 }).play("p2", { type: "terminar" });
  // En Irán tenía 2: hacia Turquía sale 1, y el misil que llegó tampoco sigue.
  assert.deepEqual([m.state.phase, m.state.allies], ["aliado", [{ player: "p2", country: "turquia" }]]);
  m.reject("p2", { type: "reagrupar", from: "iran", to: "turquia", n: 2 }, "cantidad");
  m.reject("p2", { type: "reagrupar", from: "iran", to: "turquia", n: 0, missiles: 1 }, "cantidad");
  m.play("p2", { type: "reagrupar", from: "iran", to: "turquia", n: 1 }).play("p2", { type: "terminar" });
  assert.deepEqual([m.state.phase, m.state.turn], ["atacar", "p2"]);
});

test("condominio: entran los dos, no da tarjeta, el aliado reagrupa y la tregua dura una vuelta", () => {
  const m = alliance();
  assault(m);
  while (m.state.phase === "ocupar") m.play(m.state.pending[0]!.player, { type: "ocupar", n: 2 });
  let s = m.state;
  assert.ok(s.condo.ucrania && s.condo.ucrania.allied && s.condo.ucrania.peace);
  assert.deepEqual([s.owner.ucrania, s.condo.ucrania.player].sort(), ["p1", "p2"]);
  assert.deepEqual([s.armies.ucrania, s.condo.ucrania.armies], [2, 2]);
  assert.ok(!ownedBy(s, "p1").includes("ucrania"));
  m.reject("p1", { type: "atacar", from: "ucrania", to: "ucrania" }, "ataque");
  m.reject("p1", { type: "atacar", from: "iran", to: "rusia" }, "ataque");
  m.play("p1", { type: "reagrupar", from: "iran", to: "ucrania", n: 1 }).play("p1", { type: "terminar" });
  s = m.state;
  assert.deepEqual([s.phase, s.turn, s.hands.p1!.length], ["aliado", "p1", 0]);
  m.reject("p1", { type: "terminar" }, "turno");
  m.play("p2", { type: "reagrupar", from: "rusia", to: "ucrania", n: 1 }).play("p2", { type: "terminar" });
  assert.equal(m.state.turn, "p2");
  assert.ok(m.state.pacts.some((x) => x.kind === "tregua"));
  patch(m, (x) => { x.situations = ["clasico"]; });
  for (const p of ["p2", "p3"]) pass(m, p);
  assert.ok(m.state.pacts.some((x) => x.kind === "tregua"));
  pass(m, "p4");
  m.play("p2", { type: "darVuelta" });
  // La tregua sigue mientras incorporan todos. La vuelta 3 la abre p2, el que acompañó: ya puede atacar.
  for (const p of ["p2", "p3", "p4", "p1"]) {
    assert.ok(m.state.pacts.some((x) => x.kind === "tregua"));
    pass(m, p);
  }
  assert.deepEqual([m.state.lap, m.state.turn, m.state.pacts], [3, "p2", []]);
});

test("condominio: se pelea solo adentro y después de romper el pacto; ganarlo da tarjeta", () => {
  const m = alliance();
  assault(m);
  while (m.state.phase === "ocupar") m.play(m.state.pending[0]!.player, { type: "ocupar", n: 2 });
  m.play("p1", { type: "romper", pact: "ucrania" });
  m.reject("p1", { type: "atacar", from: "ucrania", to: "ucrania" }, "ataque");
  patch(m, (s) => { s.condo.ucrania!.peace = false; s.condo.ucrania!.breakBy = null; s.pacts = []; });
  m.reject("p1", { type: "atacar", from: "iran", to: "ucrania" }, "ataque"); // solo desde adentro
  m.reject("p1", { type: "atacar", from: "ucrania", to: "rusia" }, "ataque"); // país del aliado
  conquer(m, "p1", "ucrania", "ucrania", 10, "p2");
  assert.equal(m.state.condo.ucrania, undefined);
  assert.deepEqual([m.state.owner.ucrania, m.state.won], ["p1", ["ucrania"]]);
});

test("un tercero ataca un condominio: elige a quién, y puede entrar a compartirlo", () => {
  const make = () => {
    const m = world({ iran: 9, argentina: 1 }, { rusia: 9, angola: 1 }, { polonia: 9, corea: 1 });
    patch(m, (s) => {
      s.owner.ucrania = "p1";
      s.armies.ucrania = 3;
      s.condo.ucrania = { player: "p2", armies: 3, missiles: 1, allied: true, peace: true, breakBy: null };
      s.turn = "p3";
    });
    m.reject("p3", { type: "atacar", from: "polonia", to: "ucrania" }, "rival");
    conquer(m, "p3", "polonia", "ucrania", 10, "p1");
    assert.equal(m.state.owner.ucrania, "p2");
    return m;
  };
  const inside = make();
  inside.play("p3", { type: "ocupar", n: 2 });
  assert.deepEqual(inside.state.condo.ucrania, { player: "p3", armies: 2, missiles: 0, allied: false, peace: false, breakBy: null });
  assert.deepEqual(inside.state.won, []);
  // Este condominio no trae pacto: se sigue atacando, y al echar al otro es todo suyo.
  conquer(inside, "p3", "polonia", "ucrania", 10, "p2");
  assert.deepEqual([inside.state.owner.ucrania, inside.state.missiles.ucrania, inside.state.won], ["p3", 1, ["ucrania"]]);

  const outside = make();
  outside.play("p3", { type: "ocupar", n: 0 });
  assert.deepEqual([outside.state.owner.ucrania, outside.state.condo.ucrania], ["p2", undefined]);
});

test("sin pactos especiales no hay zonas ni ataques de a dos", () => {
  const m = world({ iran: 9 }, { rusia: 9 }, { ucrania: 1, corea: 1 });
  patch(m, (s) => { s.rules.special = false; });
  m.reject("p1", { type: "proponer", to: "p2", terms: { kind: "agresion", from: "iran", allyFrom: "rusia", target: "ucrania", leader: "p1" } }, "pacto");
});

test("eliminar: hereda las tarjetas, gana si era su objetivo, y a otro le pasa a 45 países", () => {
  const setup = (goal: string) => {
    const m = world({ sumatra: 10 }, { india: 1 });
    patch(m, (s) => {
      s.hands.p2 = [{ id: "chile", used: true }];
      s.goals[goal] = [{ kind: "destruir", player: "p2" }];
    });
    conquer(m, "p1", "sumatra", "india");
    return m;
  };
  const won = setup("p1");
  assert.deepEqual([won.state.winner, won.state.winBy], ["p1", "objetivo"]);
  const st = won.status();
  assert.ok(st.phase === "over");
  assert.deepEqual([st.ranking[0], st.ranking.at(-1)], [["p1"], ["p2"]]);
  assert.equal(Object.keys(won.view("p3").reveal!).length, 4);

  const other = setup("p3");
  assert.equal(other.state.winner, null);
  assert.deepEqual([other.state.goals.p3, other.state.out], [[{ kind: "comun" }], ["p2"]]);
  assert.deepEqual(other.state.hands.p1, [{ id: "chile", used: true }]);
  // Al que cambió de objetivo se le avisa solo a él.
  assert.match(other.view("p3").me!.objectives[0]!.note!, /45/);
});

test("45 países ganan en medio del turno; un condominio no cuenta", () => {
  const ids = COUNTRY_IDS.filter((id) => !["sumatra", "india", "angola", "corea"].includes(id)).slice(0, 43);
  const m = battle({ ...Object.fromEntries(ids.map((id) => [id, 1])), sumatra: 10 }, { india: 1, angola: 1 });
  conquer(m, "p1", "sumatra", "india");
  assert.equal(m.state.winBy, "comun");
  m.reject("p1", { type: "terminar" }, "terminado");
});

test("objetivos de ocupación", () => {
  const done = (id: string, own: string[], extra = 0) => isDone(goalParts({ kind: "ocupar", id }, (c) => own.includes(c), false, extra));
  const c = countriesOf;
  assert.ok(done("o2", [...c("eur"), ...c("ams")]) && !done("o2", [...c("eur"), ...c("ams").slice(1)]));
  assert.ok(!done("o2", [...c("eur"), ...c("ams")], 10) && done("o2", [...c("eur"), ...c("ams"), ...c("asi").slice(0, 10)], 10));
  const o11 = [...c("afr"), ...c("eur").slice(0, 4), ...c("asi").slice(0, 4)];
  assert.ok(!done("o11", o11));
  assert.ok(done("o11", [...o11, "cuba", "jamaica", "tonga", "sumatra", "filipinas"])); // Madagascar ya estaba
  assert.equal(occupyText("o3"), "Ocupar América del Norte, Oceanía y 5 países de África.");
  assert.deepEqual([objectiveCards(2).length, objectiveCards(3).length, objectiveCards(4).length], [11, 11, 19]);
});

test("reparto de objetivos: 2 si juegan 2, y destruir un color que no juega", () => {
  const two = match(2);
  for (const p of ["p1", "p2"]) assert.equal(two.view(p).me!.objectives.length, 2);
  const right: Record<string, string> = { p1: "p4", p2: "p1", p3: "p2", p4: "p3" };
  let gone = 0;
  for (let i = 0; i < 60; i++) {
    const s = match(4, {}, "o" + i).state;
    for (const p of s.order) {
      const card = s.objectives[p]![0]!;
      const goal = s.goals[p]![0]! as Goal;
      const left = s.order[(s.order.indexOf(p) + 1) % 4];
      if (card === "izquierda") assert.deepEqual(goal, { kind: "destruir", player: left });
      if (!card.startsWith("destruir-")) continue;
      const target = s.order.find((x) => s.color[x] === card.slice(9));
      if (target && target !== p) assert.deepEqual(goal, { kind: "destruir", player: target });
      else gone += Number(goal.kind === "destruir" && goal.player === right[p]);
    }
  }
  assert.ok(gone > 5);
});

for (const n of [2, 3, 4, 5, 6])
  test(`partidas al azar de ${n}: terminan, no filtran y son repetibles`, () => {
    for (let i = 0; i < 2; i++) {
      const m = playRandom<State, Move, View>(game, {
        players: makePlayers(n, COLORS), seed: `${n}-${i}`, maxMoves: 20000, options: { pactosEspeciales: i === 0 },
        choose: (v, p, _s, rng) => botMove(v, p, rng),
        after: (x) => {
          const s = x.state;
          const cards = s.deck.concat(s.discard, ...s.order.map((p) => s.hands[p]!.map((c) => c.id)));
          assert.equal(new Set(cards).size, 72);
          assert.equal(cards.length, 72);
          assert.equal(s.situations.length + s.usedSituations.length, 50);
          for (const id of COUNTRY_IDS) {
            assert.ok(s.armies[id]! >= 1 && s.missiles[id]! >= 0 && !s.out.includes(s.owner[id]!), id);
            const c = s.condo[id];
            if (c) assert.ok(c.armies >= 1 && c.missiles >= 0 && c.player !== s.owner[id] && !s.out.includes(c.player), id);
          }
          if (x.seq % 25 === 0 && s.phase !== "fin")
            for (const viewer of [...s.order, null]) {
              const v = x.view(viewer);
              assert.deepEqual(v.me?.hand, viewer ? s.hands[viewer] : undefined);
              for (const secret of ["deck", "discard", "situations", "hands", "goals", "objectives", "killer", "drawn"]) assert.ok(!(secret in v), secret);
              assert.equal(v.reveal, null);
            }
        },
      });
      if (i === 0) m.checkDeterministic(game);
    }
  });

test("el admin tira por otro, y nadie más", () => {
  const m = world({ argentina: 9 }, { angola: 1 });
  patch(m, (s) => { s.owner.brasil = "p2"; s.armies.brasil = 9; });
  assert.ok(!(m.status() as { adminMoves?: boolean }).adminMoves);
  m.play("p1", { type: "atacar", from: "argentina", to: "brasil" });
  assert.ok((m.status() as { adminMoves?: boolean }).adminMoves);
  const code = (r: ReturnType<typeof admin>) => (r.ok ? "ok" : r.error.code);
  // Si es parte del ataque, primero los suyos; y no puede tirar por quien no tira.
  assert.equal(code(admin(m, "move", "p1", { type: "tirar", player: "p2" })), "dados");
  assert.equal(code(admin(m, "move", "p3", { type: "tirar", player: "p4" })), "dados");
  assert.equal(code(admin(m, "move", null, { type: "tirar" })), "turno");
  assert.equal(code(admin(m, "move", null, { type: "terminar" })), "turno");
  // El admin puede no jugar.
  assert.equal(code(admin(m, "move", null, { type: "tirar", player: "p1" })), "ok");
  assert.ok(m.state.log.includes("El admin tiró los dados de {p1}"));
  assert.deepEqual(m.active(), ["p2"]);
  assert.equal(code(admin(m, "move", "p1", { type: "tirar", player: "p2" })), "ok");
  assert.equal(m.state.phase, "atacar");
  assert.equal(m.view("p1").admin, false);
});

test("sacar a un jugador: sus países quedan, sus pactos se caen y se defiende solo", () => {
  const m = world({ argentina: 9 }, { brasil: 9, angola: 1 });
  patch(m, (s) => {
    s.hands.p2 = [{ id: s.deck.shift()!, used: false }];
    s.goals.p3 = [{ kind: "destruir", player: "p2" }];
    s.pacts = [{ id: 1, a: "p2", b: "p3", kind: "mundial", breakBy: null }, { id: 2, a: "p1", b: "p3", kind: "continente", continent: "asi", breakBy: null }];
    s.proposals = [{ id: 3, kind: "pacto", from: "p1", to: "p2", terms: { kind: "mundial" } }];
    s.condo.corea = { player: "p2", armies: 2, missiles: 1, allied: true, peace: true, breakBy: "p3" };
    s.owner.japon = s.owner.china = "p1";
    delete s.gone; // guardada con una versión anterior
  });
  const [owner, cards] = [m.state.owner, m.state.deck.length];
  remove(m, "p2");
  const s = m.state;
  assert.deepEqual([s.owner, s.hands.p2, s.deck.length, s.goals.p3, s.pacts.map((x) => x.id).filter((id) => id === 1), s.proposals], [owner, [], cards + 1, [{ kind: "comun" }], [], []]);
  assert.deepEqual(s.condo.corea, { player: "p2", armies: 2, missiles: 1, allied: false, peace: false, breakBy: null });
  assert.deepEqual([s.phase, s.turn, s.gone], ["atacar", "p1", ["p2"]]);
  m.reject("p1", { type: "proponer", to: "p2", terms: { kind: "mundial" } }, "rival");
  // Sus dados salen junto con los del atacante.
  m.play("p1", { type: "atacar", from: "argentina", to: "brasil" });
  assert.deepEqual(m.active(), ["p1"]);
  assert.ok(!admin(m, "move", null, { type: "tirar", player: "p2" }).ok);
  m.play("p1", { type: "tirar" });
  assert.deepEqual(m.state.events.map((e) => e.type), ["tirada", "tirada", "ataque"]);
  // Perder el último país no lo elimina otra vez.
  patch(m, (s) => { s.owner.angola = "p3"; delete s.condo.corea; });
  conquer(m, "p1", "argentina", "brasil");
  assert.deepEqual([m.state.out, m.state.killer.p2], [["p2"], undefined]);
});

test("sacar a uno en medio de un ataque", () => {
  const start = () => world({ argentina: 9 }, { brasil: 9 }).play("p1", { type: "atacar", from: "argentina", to: "brasil" });
  // El que ataca: se cancela y pasa el turno.
  let m = start();
  m.play("p2", { type: "tirar" });
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.roll, m.state.armies.argentina, m.state.armies.brasil], ["atacar", "p2", null, 9, 9]);
  // El que defiende: tira solo cuando ya tiró el otro.
  m = start();
  remove(m, "p2");
  assert.deepEqual([m.state.phase, m.active()], ["dados", ["p1"]]);
  m = start().play("p1", { type: "tirar" });
  remove(m, "p2");
  assert.equal(m.state.phase, "atacar");
  assert.equal(m.state.events.at(-1)!.type, "ataque");
  // Uno que no tiene nada que ver.
  m = start();
  remove(m, "p3");
  assert.deepEqual(m.active(), ["p1", "p2"]);
});

test("sacar a uno en un ataque de a dos", () => {
  const start = () => {
    const m = world({ argentina: 5 }, { bolivia: 5 }, { corea: 1 });
    patch(m, (s) => {
      s.armies.brasil = 9;
      s.pacts = [{ id: 1, a: "p1", b: "p2", kind: "agresion", from: "argentina", allyFrom: "bolivia", target: "brasil", leader: "p1", breakBy: null }];
    });
    return m.play("p1", { type: "asaltar", pact: 1 });
  };
  // El aliado: el que lidera sigue con su turno.
  let m = start();
  remove(m, "p2");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.assault, m.state.roll, m.state.pacts], ["atacar", "p1", null, null, []]);
  // El que lidera: pasa el turno.
  m = start();
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.assault, m.state.roll], ["atacar", "p2", null, null]);
  // El atacado: se sigue contra sus ejércitos.
  m = start();
  remove(m, "p4");
  assert.deepEqual([m.state.phase, m.active(), m.state.assault!.target], ["dados", ["p1"], "brasil"]);
  m.play("p1", { type: "tirar" });
  assert.ok(m.state.events.some((e) => e.type === "ataque"));
});

test("sacar a uno que elegía cuántos pasan o reagrupaba hacia el condominio", () => {
  const shared = (phase: State["phase"], turn: string) => {
    const m = world({ argentina: 5, brasil: 1 }, { bolivia: 5 });
    patch(m, (s) => {
      s.condo.brasil = { player: "p2", armies: 1, missiles: 0, allied: true, peace: true, breakBy: null };
      s.allies = [{ player: "p2", country: "brasil" }];
      s.turn = turn;
      s.phase = phase;
      if (phase === "ocupar") s.pending = [{ player: "p1", from: "argentina", to: "brasil", min: 1, max: 2, loot: 0 }, { player: "p2", from: "bolivia", to: "brasil", min: 1, max: 2, loot: 0 }];
    });
    return m;
  };
  // El aliado: sigue eligiendo el del turno, y después no hay reagrupamiento del aliado.
  let m = shared("ocupar", "p1");
  remove(m, "p2");
  assert.deepEqual([m.active(), m.state.pending.length, m.state.allies], [["p1"], 1, []]);
  m.play("p1", { type: "ocupar", n: 2 });
  m.play("p1", { type: "terminar" });
  assert.equal(m.state.turn, "p3");
  // El del turno: el aliado todavía reagrupa, y después pasa.
  m = shared("ocupar", "p1");
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.active(), m.state.pending], ["aliado", ["p2"], []]);
  m.play("p2", { type: "terminar" });
  assert.deepEqual([m.state.phase, m.state.turn], ["atacar", "p2"]);
  m = shared("aliado", "p1");
  remove(m, "p2");
  assert.deepEqual([m.state.phase, m.state.turn], ["atacar", "p3"]);
  m = shared("aliado", "p1");
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.active()], ["aliado", ["p2"]]);

  // Entrar al condominio de otro es a elección: los misiles quedan para el que ya estaba.
  m = world({ argentina: 5 }, { brasil: 1 });
  patch(m, (s) => { s.phase = "ocupar"; s.pending = [{ player: "p1", from: "argentina", to: "brasil", min: 0, max: 3, loot: 2 }]; });
  remove(m, "p1");
  assert.deepEqual([m.state.missiles.brasil, m.state.phase, m.state.turn], [2, "atacar", "p2"]);
});

test("sacar a uno en la preparación y en cada etapa de la vuelta", () => {
  // Quién empieza: ya habían tirado los demás.
  let m = match(3);
  patch(m, (s) => { s.roll = { kind: "inicio", count: { p1: 1, p2: 1, p3: 1 }, waiting: ["p1"], dice: { p2: [3], p3: [5] }, attack: null }; });
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.state.turn], ["inicio", "p3"]);
  const fill = (p: string) => put(m, p, { [ownedBy(m.state, p)[0]!]: m.state.free });
  fill("p3");
  fill("p2");
  assert.deepEqual([m.state.turn, m.state.initial], ["p3", 1]);
  // Sale el que abre, con la colocación empezada: siguen los que quedan.
  m = match(4);
  patch(m, (s) => Object.assign(s, { phase: "inicio", turn: "p1", starter: "p1", free: 8, roll: null }));
  remove(m, "p1");
  for (const p of ["p2", "p3", "p4", "p2", "p3", "p4"]) fill(p);
  assert.deepEqual([m.state.phase, m.state.lap, m.state.turn, m.state.starter], ["situacion", 1, "p2", "p2"]);
  remove(m, "p2");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.starter], ["situacion", "p3", "p3"]);

  // Crisis: el que salió no cuenta para el más bajo, y abre el siguiente.
  m = world({ argentina: 9 }, { angola: 1 });
  patch(m, (s) => Object.assign(s, { phase: "dados", situation: "crisis", roll: { kind: "crisis", count: { p1: 1, p2: 1, p3: 1, p4: 1 }, waiting: ["p1"], dice: { p2: [3], p3: [5], p4: [2] }, attack: null } }));
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.crisis], ["incorporar", "p2", ["p4"]]);

  // Ronda de refuerzos y de incorporación.
  m = world({ argentina: 9, peru: 1 }, { angola: 1 });
  patch(m, (s) => Object.assign(s, { phase: "refuerzos", situation: "refuerzos", free: 1 }));
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.state.turn], ["refuerzos", "p3"]);
  m = world({ argentina: 9 }, { angola: 1 });
  patch(m, (s) => Object.assign(s, { phase: "incorporar", turn: "p4", free: 4, placed: { chile: 2 } }));
  remove(m, "p1");
  assert.equal(m.state.turn, "p4");
  remove(m, "p4");
  assert.deepEqual([m.state.phase, m.state.turn, m.state.placed], ["atacar", "p2", {}]);
  // Vuelta guardada con la 0.3: incorporaba al empezar su turno.
  m = world({ argentina: 9 }, { angola: 1 });
  patch(m, (s) => { Object.assign(s, { phase: "incorporar", free: 4 }); delete s.incomeLap; });
  remove(m, "p1");
  assert.deepEqual([m.state.phase, m.state.turn], ["incorporar", "p2"]);

  for (const phase of ["atacar", "reagrupar", "tarjeta"] as const) {
    m = world({ argentina: 9, brasil: 1 }, { angola: 1 });
    patch(m, (s) => Object.assign(s, { phase, won: ["brasil"] }));
    remove(m, "p1");
    assert.deepEqual([m.state.phase, m.state.turn, m.state.hands.p1], ["atacar", "p2", []], phase);
  }
});

test("si queda uno solo en juego, gana", () => {
  const m = match(2);
  remove(m, "p2");
  assert.deepEqual([m.state.phase, m.state.winner, m.state.winBy], ["fin", "p1", "solo"]);
  assert.deepEqual(m.status(), { phase: "over", ranking: [["p1"], ["p2"]], label: "Quedó sin rivales" });
  assert.ok(!admin(m, "remove", "p1").ok);
});

for (const n of [2, 3, 4, 5, 6])
  test(`partidas al azar de ${n} sacando jugadores en cualquier momento: siguen y terminan`, () => {
    for (let i = 0; i < 12; i++) {
      const m: M = new TestMatch(game, { players: makePlayers(n, COLORS), seed: `sale-${n}-${i}` });
      const rng = createRandom(`${n}/${i}`);
      let next = rng.int([30, 200, 600][i % 3]!);
      let moves = 0;
      for (; !m.isOver() && moves < 20000; moves++) {
        if (moves === next) {
          const alive = m.state.order.filter((p) => !m.state.out.includes(p));
          remove(m, alive[rng.int(alive.length)]!);
          next += 1 + rng.int(300);
          assert.ok(COUNTRY_IDS.every((id) => m.state.armies[id]! >= 1));
          continue;
        }
        const p = m.active()[0]!;
        m.play(p, botMove(m.view(p), p, rng));
        assert.ok(m.active().every((x) => !m.state.out.includes(x)), "le toca a uno que salió");
      }
      assert.ok(m.isOver(), `no terminó: ${m.state.phase} ${m.state.turn}`);
      assert.ok(!m.state.out.includes(m.state.winner!));
    }
  });
