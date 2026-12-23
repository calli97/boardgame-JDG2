// Juego de guerra 2. Ver README para las reglas tal como están implementadas.
// Corre en el host con goja: dados, mazos y sorteos salen de ctx.random.
import { accept, defineGame, nextPlayer, reject, seatOrder, sum, type PlayerID, type Random } from "@boardgames/logic";
import { cardContinent, continentCard, isSet, restColor, situationDeck, situationKind, SITUATIONS, tradeValue } from "./cards.ts";
import { isAdmin, type Logic, type Status } from "./host.ts";
import { areNeighbors, CONTINENT_IDS, CONTINENTS, continentOf, COUNTRIES, COUNTRY_IDS, isCountry } from "./map.ts";
import { COLORS, COMMON_GOAL, EXTRA_OF_THREE, goalParts, isDone, objectiveCards, occupyText, type Goal, type GoalPart } from "./objectives.ts";
import { attackError, missileDamage, missileError, missileReach, offerError, otherOf, pactText, stillStands, type Offer, type Pact } from "./pacts.ts";
import {
  armiesAt, attackDice, CARD_BONUS, defenseDice, enemiesAt, HAND_LIMIT, holdsContinent, income, isAlive, isAt, isBlocked, isResting, kindOf,
  MISSILE_COST, missilesAt, movable, movableMissiles, openCountries, ownedBy, presentIn, soleOwner,
  type GameEvent, type HandCard, type ObjectiveView, type Roll, type State, type Table, type View,
} from "./state.ts";

export type { State, View } from "./state.ts";

export type Move =
  /** Pone `n` ejércitos en un país; negativo, saca de los que puso en este turno. */
  | { type: "colocar"; country: string; n: number }
  /** Cambia 6 ejércitos de un país por un misil, o con -1 lo deshace. */
  | { type: "armar"; country: string; n: 1 | -1 }
  /** Terminó de colocar. */
  | { type: "listo" }
  | { type: "darVuelta" }
  /** Tirar los dados propios. Con `player`, los de otro: solo puede el admin. */
  | { type: "tirar"; player?: PlayerID }
  /** `target`: a cuál de los dueños, si es un condominio. `from` = `to`: desde adentro. */
  | { type: "atacar"; from: string; to: string; target?: PlayerID }
  | { type: "misil"; from: string; to: string; target?: PlayerID }
  | { type: "ocupar"; n: number }
  /** Mover en reagrupamiento; el primero cierra los ataques. */
  | { type: "reagrupar"; from: string; to: string; n: number; missiles?: number }
  /** Terminar los ataques y pasar a reagrupar. */
  | { type: "finAtaque" }
  | { type: "terminar" }
  | { type: "usar"; card: string }
  /** Ids de países y "cont:ams" para las de continente. */
  | { type: "canjear"; cards: string[] }
  | { type: "proponer"; to: PlayerID; terms: Offer }
  | { type: "responder"; id: number; accept: boolean }
  /** Romper un pacto por su número, o el de un condominio por el país. */
  | { type: "romper"; pact: number | string }
  /** Empezar el ataque de a dos de un pacto de agresión. */
  | { type: "asaltar"; pact: number }
  | { type: "retirarse" };

/** Jugada rechazada: `move` la convierte en la respuesta del host. */
class Rejected {
  readonly code: string;
  readonly message: string;
  constructor(code: string, message: string) {
    this.code = code;
    this.message = message;
  }
}
const fail = (code: string, message: string): never => {
  throw new Rejected(code, message);
};
const check = (ok: unknown, code: string, message: string) => {
  if (!ok) fail(code, message);
};

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isCount = (n: unknown): n is number => typeof n === "number" && n % 1 === 0 && n >= 1;
const isRecord = (o: unknown): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o);
const countryName = (id: string) => COUNTRIES[id]!.name;
/** `{p1}` en el registro lo reemplaza la UI por el nombre. */
const at = (p: PlayerID) => `{${p}}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function log(s: State, ...lines: string[]) {
  s.log = s.log.concat(lines).slice(-40);
}

/** Quién tiene que mover ahora: casi siempre el del turno. Los dados los pueden deber varios. */
export function acting(s: Table): PlayerID {
  if (s.phase === "dados") return s.roll!.waiting[0]!;
  if (s.phase === "ocupar") return s.pending[0]!.player;
  if (s.phase === "aliado") return s.allies[0]!.player;
  return s.turn;
}

/** Ejércitos que hay para poner en este turno, con los que ya puso. */
export const toPlace = (s: Pick<Table, "free" | "bonus">): number => s.free + sum(CONTINENT_IDS.map((k) => s.bonus[k] ?? 0));
export const placedSoFar = (s: Pick<Table, "placed">): number => sum(Object.keys(s.placed).map((id) => s.placed[id]!));

/** Por qué no se pueden poner `n` ejércitos más en ese país, o null. */
export function placementError(s: Table, p: PlayerID, id: string, n: number): string | null {
  if (!isCountry(id) || !isAt(s, id, p)) return "solo podés poner ejércitos en países tuyos";
  if (openCountries(s, p).indexOf(id) < 0) return isBlocked(s, id, p) ? `${countryName(id)} está bloqueado: no recibe ejércitos` : `${countryName(id)} es zona internacional: queda con 1 ejército`;
  const left = toPlace(s) - placedSoFar(s) - n;
  if (left < 0) return `te quedan ${left + n} ejércitos para poner`;
  // Alcanza con que en cada continente completo quede al menos su bonus.
  let owed = 0;
  for (const k of CONTINENT_IDS) {
    const here = sum(Object.keys(s.placed).filter((x) => continentOf(x) === k).map((x) => s.placed[x]!)) + (continentOf(id) === k ? n : 0);
    owed += Math.max(0, (s.bonus[k] ?? 0) - here);
  }
  if (left < owed) return `los ${left + n} que quedan van en ${CONTINENT_IDS.filter((k) => s.bonus[k]).map((k) => CONTINENTS[k].name).join(" y ")}`;
  return null;
}

/** Países conquistados que cuentan para levantar tarjeta. Los de a dos valen si son 2 o más. */
export const conquests = (s: Pick<Table, "won" | "wonAllied">): number => s.won.length + (s.wonAllied.length >= 2 ? s.wonAllied.length : 0);
/** Cuántos hay que conquistar: 1, o 2 desde el tercer canje. */
export const conquestsNeeded = (s: Pick<Table, "trades">, p: PlayerID): number => (s.trades[p]! >= 3 ? 2 : 1);
/** ¿Levanta tarjeta al terminar? Si no, por qué. */
export function drawStatus(s: Table, p: PlayerID, cards: number): "si" | "faltan" | "crisis" | "limite" | "multa" {
  if (conquests(s) < conquestsNeeded(s, p)) return "faltan";
  if (s.crisis.indexOf(p) >= 0) return "crisis";
  if (s.penalized.indexOf(p) >= 0) return "multa";
  return cards >= HAND_LIMIT ? "limite" : "si";
}

/** El ataque de a dos que `p` tiene que hacer en este turno, si se puede. */
export function dueAssault(s: Table, p: PlayerID): (Pact & { kind: "agresion" }) | null {
  for (const x of s.pacts) {
    if (x.kind !== "agresion" || x.leader !== p || s.phase !== "atacar") continue;
    const rest = { ...s, pacts: s.pacts.filter((y) => y !== x) };
    const q = soleOwner(s, x.target);
    if (!q || attackError(rest, x.a, x.from, x.target, q) || attackError(rest, x.b, x.allyFrom, x.target, q)) continue;
    if (armiesAt(s, x.from, x.a) >= 2 || armiesAt(s, x.allyFrom, x.b) >= 2) return x;
  }
  return null;
}

/* ---------- Mapa: todo esto modifica el borrador de la jugada ---------- */

function addForces(s: State, id: string, p: PlayerID, armies: number, missiles = 0) {
  if (s.owner[id] === p) {
    s.armies[id]! += armies;
    s.missiles[id]! += missiles;
  } else {
    const c = s.condo[id]!;
    c.armies += armies;
    c.missiles += missiles;
  }
}

/** Entra a un país que comparte con el que ya está. */
function join(s: State, id: string, p: PlayerID, armies: number, missiles: number, allied: boolean) {
  s.condo[id] = { player: p, armies, missiles, allied, peace: allied, breakBy: null };
}

/** Saca a uno de los dueños de un condominio: el país queda para el otro. */
function leaveCondo(s: State, id: string, p: PlayerID) {
  const c = s.condo[id]!;
  if (c.player !== p) {
    s.owner[id] = c.player;
    s.armies[id] = c.armies;
    s.missiles[id] = c.missiles;
  }
  delete s.condo[id];
}

/** Después de cambiar el mapa: eliminados, pactos que se caen y tarjetas de continente perdidas. */
function settle(s: State, by: PlayerID) {
  for (const p of s.order) {
    if (!isAlive(s, p) || presentIn(s, p).length) continue;
    s.out.push(p);
    s.killer[p] = by;
    s.hands[by] = s.hands[by]!.concat(s.hands[p]!);
    s.hands[p] = [];
    s.continents[p] = [];
    s.proposals = s.proposals.filter((x) => x.from !== p && x.to !== p);
    s.allies = s.allies.filter((x) => x.player !== p);
    for (const q of s.order) s.goals[q] = s.goals[q]!.map((g) => (g.kind === "destruir" && g.player === p && q !== by ? { kind: "comun" } : g));
    const last = s.events[s.events.length - 1];
    if (last && last.type === "ataque") last.eliminated = true;
    log(s, `${at(by)} eliminó a ${at(p)}`);
  }
  for (const x of s.pacts) if (!stillStands(s, x)) log(s, `Se cayó un pacto entre ${at(x.a)} y ${at(x.b)}: ${pactText(x)}`);
  s.pacts = s.pacts.filter((x) => stillStands(s, x));
  s.proposals = s.proposals.filter((x) => x.kind === "pacto" || s.pacts.some((y) => y.id === x.pact));
  for (const p of s.order) s.continents[p] = s.continents[p]!.filter((k) => holdsContinent(s, p, k));
}

/* ---------- Objetivos ---------- */

function partsOf(s: State, p: PlayerID, g: Goal): GoalPart[] {
  const destroyed = g.kind === "destruir" && s.killer[g.player] === p;
  return goalParts(g, (id) => soleOwner(s, id) === p, destroyed, s.order.length === 3 ? EXTRA_OF_THREE : 0);
}
const fulfilled = (s: State, p: PlayerID): boolean => s.goals[p]!.every((g) => g.kind !== "comun" && isDone(partsOf(s, p, g)));

/** Cierra la partida si alguien cumplió. Primero mira al que juega. */
function checkWin(s: State) {
  for (const p of !s.lap ? [] : [s.turn].concat(s.order.filter((x) => x !== s.turn))) {
    if (!isAlive(s, p)) continue;
    const secret = fulfilled(s, p);
    if (!secret && ownedBy(s, p).length < COMMON_GOAL) continue;
    s.phase = "fin";
    s.winner = p;
    s.winBy = secret ? "objetivo" : "comun";
    s.pending = [];
    s.proposals = [];
    log(s, `${at(p)} ${secret ? "cumplió su objetivo y ganó" : `ocupó ${COMMON_GOAL} países y ganó`}`);
    return;
  }
  const left = s.order.filter((p) => isAlive(s, p));
  if (left.length > 1) return;
  Object.assign(s, { phase: "fin", winner: left[0]!, winBy: "solo", roll: null, assault: null, pending: [], proposals: [] });
  log(s, `${at(left[0]!)} quedó sin rivales y ganó`);
}

/** Convierte la tarjeta de objetivo en lo que vale para ese jugador. */
function goalFor(card: string, p: PlayerID, order: PlayerID[], color: Record<PlayerID, string>): Goal {
  const all = () => true;
  // El turno sigue por la izquierda: a la derecha está el que juega antes.
  if (card === "izquierda") return { kind: "destruir", player: nextPlayer(order, p, all)! };
  if (card.indexOf("destruir-") !== 0) return { kind: "ocupar", id: card };
  const target = order.filter((x) => color[x] === card.slice("destruir-".length))[0];
  return { kind: "destruir", player: target && target !== p ? target : nextPlayer(order, p, all, -1)! };
}

function objectiveViews(s: State, p: PlayerID): ObjectiveView[] {
  return s.objectives[p]!.map((card, i) => {
    const goal = s.goals[p]![i]!;
    const destroy = card.indexOf("destruir-") === 0 ? card.slice("destruir-".length) : null;
    const text = destroy ? `Destruir al ejército ${destroy}.` : card === "izquierda" ? "Destruir al jugador de la izquierda." : occupyText(card);
    let note: string | null = null;
    if (goal.kind === "comun") note = `Quedó fuera de la partida: pasó a ser ocupar ${COMMON_GOAL} países.`;
    else if (goal.kind === "destruir" && card === "izquierda") note = `Es el ejército ${s.color[goal.player]}.`;
    else if (goal.kind === "destruir" && s.color[goal.player] !== destroy) note = `Pasó a ser: destruir al jugador de tu derecha, el ejército ${s.color[goal.player]}.`;
    else if (s.order.length === 3 && goal.kind === "ocupar") note = `De a 3, además hay que tener ${EXTRA_OF_THREE} países de más.`;
    return { text, note, parts: partsOf(s, p, goal) };
  });
}

/* ---------- Turnos ---------- */

function cleanTurn(s: State) {
  s.free = 0;
  s.bonus = {};
  s.placed = {};
  s.built = {};
  s.roll = null;
  s.won = [];
  s.wonAllied = [];
  s.pending = [];
  s.assault = null;
  s.allies = [];
  s.arrived = {};
  s.arrivedMissiles = {};
  s.traded = false;
  s.drawn = null;
}

/** Siguiente jugador de la vuelta, o null si ya jugaron todos desde `starter`. */
function nextInLap(s: State): PlayerID | null {
  const n = s.order.length;
  const from = s.order.indexOf(s.starter);
  for (let i = ((s.order.indexOf(s.turn) - from + n) % n) + 1; i < n; i++) {
    const p = s.order[(from + i) % n]!;
    if (isAlive(s, p)) return p;
  }
  return null;
}

/** Quién abre las rondas de esta vuelta: si salió de la partida, el que le sigue. */
const opener = (s: State): PlayerID => (isAlive(s, s.starter) ? s.starter : nextPlayer(s.order, s.starter, (x) => isAlive(s, x))!);

/** Empieza una vuelta: quien la abre tiene que dar vuelta la tarjeta de situación. */
function startLap(s: State, starter: PlayerID) {
  cleanTurn(s);
  s.starter = s.turn = starter;
  s.lap++;
  s.crisis = [];
  s.situation = null;
  s.phase = "situacion";
}

function flipSituation(s: State, random: Random) {
  const playing = s.order.filter((p) => isAlive(s, p));
  let card = "";
  do {
    if (!s.situations.length) {
      s.situations = random.shuffle(s.usedSituations);
      s.usedSituations = [];
    }
    card = s.situations.shift()!;
    s.usedSituations.push(card);
    // El descanso de un color que no juega se cambia por otra tarjeta.
  } while (restColor(card) && !playing.some((p) => s.color[p] === restColor(card)));
  s.situation = card;
  const kind = situationKind(card);
  s.events.push({ type: "situacion", card });
  log(s, `Vuelta ${s.lap}: ${SITUATIONS[kind].name}${restColor(card) ? ` para el ${restColor(card)}` : ""}`);
  if (kind === "crisis") askRoll(s, "crisis", playing);
  else if (kind === "refuerzos") reinforce(s, opener(s), random);
  else openLap(s, random);
}

/** Refuerzos extras: le toca a `p`, o al que siga si no tiene nada que poner. */
function reinforce(s: State, p: PlayerID | null, random: Random) {
  cleanTurn(s);
  for (; p; p = nextInLap(s)) {
    s.turn = p;
    s.phase = "refuerzos";
    s.free = openCountries(s, p).length ? Math.floor(ownedBy(s, p).length / 2) : 0;
    if (s.free) return;
  }
  openLap(s, random);
}

/* ---------- Dados: cada uno tira los suyos ---------- */

/** Un dado para cada uno de `players`. */
function askRoll(s: State, kind: "inicio" | "crisis", players: PlayerID[]) {
  const count: Record<PlayerID, number> = {};
  for (const p of players) count[p] = 1;
  s.roll = { kind, count, waiting: players.slice(), dice: {}, attack: null };
  s.phase = "dados";
}

/** Anuncia un ataque: falta que tiren el atacante y el defensor. */
function announce(s: State, player: PlayerID, from: string, to: string, defender: PlayerID, ally: PlayerID | null) {
  const theirs = armiesAt(s, to, defender);
  s.roll = {
    kind: "ataque", waiting: [player, defender], dice: {}, attack: { player, defender, from, to },
    count: { [player]: attackDice(armiesAt(s, from, player), theirs, kindOf(s)), [defender]: defenseDice(theirs, kindOf(s)) },
  };
  s.phase = "dados";
  s.events.push({ type: "anuncio", player, ally, defender, from, to });
}

/** Salen los dados de `p`. */
function throwDice(s: State, p: PlayerID, random: Random) {
  const r = s.roll!;
  const dice: number[] = [];
  for (let i = 0; i < r.count[p]!; i++) dice.push(random.die(6));
  r.dice[p] = dice.sort((a, b) => b - a);
  r.waiting = r.waiting.filter((x) => x !== p);
  s.events.push({ type: "tirada", player: p, dice, roll: JSON.parse(JSON.stringify(r)) as Roll });
}

/** Si ya tiraron todos los que juegan, tiran los que salieron de la partida y se ve qué pasó. */
function settleRoll(s: State, random: Random) {
  const r = s.roll!;
  if (r.waiting.some((x) => isAlive(s, x))) return;
  for (const x of r.waiting) throwDice(s, x, random);

  s.roll = null;
  if (r.attack) {
    s.phase = "atacar";
    if (s.assault) resolveAssault(s, r);
    else resolveAttack(s, r);
    return;
  }
  const players = Object.keys(r.dice);
  const value = (x: PlayerID) => r.dice[x]![0]!;
  if (r.kind === "crisis") {
    const min = Math.min(...players.map(value));
    s.crisis = s.order.filter((x) => players.indexOf(x) >= 0 && value(x) === min);
    s.events.push({ type: "crisis", out: s.crisis });
    log(s, `Sin tarjeta en esta vuelta: ${s.crisis.map(at).join(", ")}`);
    return openLap(s, random);
  }
  const max = Math.max(...players.map(value));
  const tied = s.order.filter((x) => players.indexOf(x) >= 0 && value(x) === max);
  if (tied.length > 1) {
    s.events.push({ type: "desempate", players: tied });
    return askRoll(s, "inicio", tied);
  }
  s.turn = s.starter = tied[0]!;
  s.phase = "inicio";
  s.free = initialArmies(s.order.length)[0]!;
  s.events.push({ type: "empieza", player: s.turn });
  log(s, `${at(s.turn)} sacó el dado más alto y empieza`);
}

/** Ya está la situación: incorporan todos, uno por uno, y después empiezan los ataques. En la primera se ataca directo. */
function openLap(s: State, random: Random) {
  s.incomeLap = s.lap;
  if (s.lap === 1) return startTurn(s, opener(s), random);
  log(s, "Incorporan todos");
  startIncome(s, opener(s));
}

function startIncome(s: State, p: PlayerID) {
  cleanTurn(s);
  s.turn = p;
  s.phase = "incorporar";
  const got = income(s, p);
  s.free = got.free;
  s.bonus = got.bonus;
}

/** En una vuelta guardada con la versión 0.3 o anterior, cada uno incorpora al empezar su turno. */
const incomeInTurn = (s: State) => s.lap > 1 && s.incomeLap !== s.lap;

/** Turno de ataque. */
function startTurn(s: State, p: PlayerID, random: Random) {
  cleanTurn(s);
  s.turn = p;
  s.proposals = s.proposals.filter((x) => x.kind !== "pacto" || x.from !== p);
  s.pacts = s.pacts.filter((x) => !(x.kind === "tregua" && x.b === p && s.lap > x.lap));
  if (incomeInTurn(s)) startIncome(s, p);
  else if (isResting(s, p)) finishTurn(s, random);
  else s.phase = "atacar";
}

/** Termina la parte de ataques y movimientos: tarjetas y fin del turno. */
function closeTurn(s: State, random: Random) {
  const p = s.turn;
  for (const k of CONTINENT_IDS) {
    // La tarjeta de continente es para el que lo conquistó con sus ataques de este turno.
    const mine = s.won.concat(s.wonAllied).some((id) => continentOf(id) === k) && holdsContinent(s, p, k);
    if (!mine || s.continents[p]!.indexOf(k) >= 0 || s.usedContinents[p]!.indexOf(k) >= 0) continue;
    s.continents[p]!.push(k);
    log(s, `${at(p)} recibió la tarjeta de ${CONTINENTS[k].name}`);
  }
  const status = drawStatus(s, p, s.hands[p]!.length);
  if (status === "multa") {
    s.penalized = s.penalized.filter((x) => x !== p);
    log(s, `${at(p)} pierde esta tarjeta por la zona internacional`);
  }
  if (status === "si") {
    if (!s.deck.length) {
      s.deck = random.shuffle(s.discard);
      s.discard = [];
    }
    const card = s.deck.shift();
    if (card) {
      s.drawn = card;
      s.hands[p]!.push({ id: card, used: false });
      s.events.push({ type: "robar", player: p, card });
      log(s, `${at(p)} levantó una tarjeta`);
    }
  }
  // Se pasa por esta fase tenga o no un país de sus tarjetas: si no, los demás lo sabrían.
  if (s.hands[p]!.some((c) => !c.used)) s.phase = "tarjeta";
  else finishTurn(s, random);
}

function finishTurn(s: State, random: Random) {
  const p = s.turn;
  checkZone(s, p, random);
  nextAlly(s, random);
}

/**
 * Turno del próximo aliado que pueda reagrupar hacia el condominio, o fin del
 * turno. Si `last` ganó otro condominio sigue él, y lo que ya movió no se mueve otra vez.
 */
function nextAlly(s: State, random: Random, last: PlayerID | null = null) {
  while (s.allies.length) {
    const next = s.allies.filter((x) => x.player === last)[0] ?? s.allies[0]!;
    if (next.player !== last) {
      s.arrived = {};
      s.arrivedMissiles = {};
    }
    last = next.player;
    s.allies = [next].concat(s.allies.filter((x) => x !== next));
    if (isAt(s, next.country, last) && COUNTRIES[next.country]!.borders.some((b) => movable(s, b, last!) > 0 || movableMissiles(s, b, last!) > 0)) {
      s.phase = "aliado";
      return;
    }
    s.allies.shift();
  }
  passTurn(s, random);
}

function passTurn(s: State, random: Random) {
  const p = s.turn;
  // Los pactos que rompió otro valían hasta acá.
  s.pacts = s.pacts.filter((x) => !(x.breakBy && x.breakBy !== p && (x.a === p || x.b === p)));
  for (const id of Object.keys(s.condo)) {
    const c = s.condo[id]!;
    if (c.breakBy && c.breakBy !== p && isAt(s, id, p)) {
      c.peace = false;
      c.breakBy = null;
    }
  }
  s.proposals = s.proposals.filter((x) => x.kind === "pacto" || s.pacts.some((y) => y.id === x.pact));
  const next = nextInLap(s);
  if (next) startTurn(s, next, random);
  else startLap(s, nextPlayer(s.order, s.starter, (x) => isAlive(s, x))!);
}

/** Si pudo tomar su zona internacional y no lo hizo, paga la multa. */
function checkZone(s: State, p: PlayerID, random: Random) {
  for (const x of s.pacts) {
    if (x.kind !== "zona" || (x.a !== p && x.b !== p) || isResting(s, p)) continue;
    const other = otherOf(x, p);
    if (soleOwner(s, x.country) !== other || s.won.indexOf(x.country) >= 0) continue;
    const could = COUNTRIES[x.country]!.borders.some((b) => armiesAt(s, b, p) >= 2 && !attackError(s, p, b, x.country, other));
    if (!could) continue;
    const hand = s.hands[p]!;
    if (hand.length) {
      const lost = hand.splice(random.int(hand.length), 1)[0]!;
      s.deck = random.shuffle(s.deck.concat([lost.id]));
      log(s, `${at(p)} no tomó la zona internacional: pierde una tarjeta`);
    } else {
      if (s.penalized.indexOf(p) < 0) s.penalized.push(p);
      log(s, `${at(p)} no tomó la zona internacional: pierde su próxima tarjeta`);
    }
    if (!s.proposals.some((y) => y.kind === "zona" && y.pact === x.id)) s.proposals.push({ id: s.nextId++, kind: "zona", from: p, to: other, pact: x.id });
  }
}

/* ---------- Ataques ---------- */

function targetAt(s: State, p: PlayerID, to: string, target: unknown): PlayerID {
  const enemies = enemiesAt(s, to, p);
  if (target === undefined && enemies.length === 1) return enemies[0]!;
  check(target === undefined || enemies.indexOf(target as PlayerID) >= 0, "rival", "ese jugador no está en ese país");
  check(target !== undefined, "rival", "decí a cuál de los dos dueños atacás");
  return target as PlayerID;
}

/** Compara las dos tiradas. Devuelve si el defensor se quedó sin ejércitos ahí. */
function battle(s: State, r: Roll): boolean {
  const { player: p, defender, from, to } = r.attack!;
  const [a, d] = [r.dice[p]!, r.dice[defender]!];
  const theirs = armiesAt(s, to, defender);
  const { attackLoss, defenseLoss } = compareDice(a, d, armiesAt(s, from, p) - 1, theirs);
  addForces(s, from, p, -attackLoss);
  addForces(s, to, defender, -defenseLoss);
  const conquered = theirs === defenseLoss;
  s.events.push({ type: "ataque", player: p, defender, from, to, attack: a, defense: d, attackLoss, defenseLoss, conquered, enters: 0, eliminated: false });
  log(s, `${at(p)} atacó ${countryName(to)}${from === to ? " desde adentro" : ` desde ${countryName(from)}`}: ${a.join("-")} contra ${d.join("-")}`);
  return conquered;
}

/**
 * Compara las tiradas ya ordenadas; el empate es del defensor. Con un dado
 * extra se pueden tirar más dados que ejércitos: nadie pierde más de los que
 * puso en juego.
 */
export function compareDice(attack: readonly number[], defense: readonly number[], attackers = 9, defenders = 9): { attackLoss: number; defenseLoss: number } {
  let attackLoss = 0;
  let defenseLoss = 0;
  for (let i = 0; i < Math.min(attack.length, defense.length); i++) {
    if (attack[i]! > defense[i]!) defenseLoss++;
    else attackLoss++;
  }
  return { attackLoss: Math.min(attackLoss, attackers), defenseLoss: Math.min(defenseLoss, defenders) };
}

const lastAttack = (s: State) => s.events[s.events.length - 1] as Extract<GameEvent, { type: "ataque" }>;

/** `p` toma un país que quedó vacío: pasa un ejército y elige si pasan más. */
function takeOver(s: State, p: PlayerID, from: string, to: string, most: number) {
  s.owner[to] = p;
  s.armies[to] = 0;
  addForces(s, from, p, -1);
  addForces(s, to, p, 1);
  lastAttack(s).enters = 1;
  askEntry(s, p, from, to, 1, most, 0);
  log(s, `${at(p)} conquistó ${countryName(to)}`);
}

function askEntry(s: State, player: PlayerID, from: string, to: string, min: 0 | 1, most: number, loot: number) {
  // Una zona internacional queda siempre con 1.
  const zone = s.pacts.some((x) => x.kind === "zona" && x.country === to);
  const max = zone ? 1 : Math.min(most, armiesAt(s, from, player) - 1 + min);
  if (max > min) s.pending.push({ player, from, to, min, max, loot });
}

function attack(s: State, p: PlayerID, from: string, to: string, target: unknown) {
  check(isCountry(from) && isCountry(to), "pais", "país inválido");
  check(isAt(s, from, p), "pais", "tenés que atacar desde un país tuyo");
  check(soleOwner(s, to) !== p, "pais", "ese país ya es tuyo");
  check(from === to || areNeighbors(from, to), "limite", `${countryName(from)} no limita con ${countryName(to)}`);
  const q = targetAt(s, p, to, target);
  const err = attackError(s, p, from, to, q);
  if (err) fail("ataque", err);
  check(armiesAt(s, from, p) >= 2, "ejercitos", "para atacar hacen falta al menos 2 ejércitos");
  announce(s, p, from, to, q, null);
}

function resolveAttack(s: State, r: Roll) {
  const { player: p, defender: q, from, to } = r.attack!;
  if (!battle(s, r)) return;

  if (!s.condo[to]) {
    s.won.push(to);
    takeOver(s, p, from, to, 3);
  } else {
    const inside = isAt(s, to, p);
    const loot = missilesAt(s, to, q);
    addForces(s, to, q, 0, -loot);
    leaveCondo(s, to, q);
    log(s, `${at(p)} echó a ${at(q)} de ${countryName(to)}`);
    if (inside) {
      addForces(s, to, p, 0, loot);
      s.won.push(to);
    } else {
      // Queda el otro dueño: puede entrar y compartirlo, o dejárselo.
      askEntry(s, p, from, to, 0, 3, loot);
      if (!s.pending.length) addForces(s, to, s.owner[to]!, 0, loot);
    }
  }
  settle(s, p);
  if (s.pending.length) s.phase = "ocupar";
}

/** En el ataque de a dos, le toca a `p`. */
function announceAssault(s: State, p: PlayerID) {
  const a = s.assault!;
  a.next = p;
  announce(s, p, p === a.leader ? a.from : a.allyFrom, a.target, s.owner[a.target]!, p === a.leader ? a.ally : a.leader);
}

function resolveAssault(s: State, r: Roll) {
  const a = s.assault!;
  const p = a.next;
  const other = p === a.leader ? a.ally : a.leader;
  const fromOf = (x: PlayerID) => (x === a.leader ? a.from : a.allyFrom);
  const { target } = a;
  if (!battle(s, r)) {
    const next = [other, p].filter((x) => armiesAt(s, fromOf(x), x) >= 2)[0];
    if (next) announceAssault(s, next);
    else endAssault(s, "se quedaron sin ejércitos para seguir");
    return;
  }
  // Entra un ejército de cada uno y cada uno decide si pasa otro.
  takeOver(s, p, fromOf(p), target, 2);
  s.assault = null;
  if (armiesAt(s, fromOf(other), other) >= 2) {
    addForces(s, fromOf(other), other, -1);
    join(s, target, other, 1, 0, true);
    s.events.push({ type: "mover", player: other, from: fromOf(other), to: target, n: 1, missiles: 0 });
    askEntry(s, other, fromOf(other), target, 1, 2, 0);
    s.allies.push({ player: a.ally, country: target });
    log(s, `${countryName(target)} queda en condominio de ${at(p)} y ${at(other)}`);
  }
  if (isAt(s, target, a.leader)) s.wonAllied.push(target);
  settle(s, p);
  if (s.pending.length) s.phase = "ocupar";
}

function endAssault(s: State, why: string) {
  log(s, `Terminó el ataque de a dos a ${countryName(s.assault!.target)}: ${why}`);
  s.assault = null;
  s.roll = null;
  s.phase = "atacar";
}

function regroup(s: State, p: PlayerID, m: Extract<Move, { type: "reagrupar" }>) {
  const { from, to } = m;
  const n = m.n;
  const missiles = m.missiles ?? 0;
  check(isCountry(from) && isCountry(to) && isAt(s, from, p) && isAt(s, to, p), "pais", "solo entre países tuyos");
  check(areNeighbors(from, to), "limite", `${countryName(from)} no limita con ${countryName(to)}`);
  check(s.phase !== "aliado" || to === s.allies[0]!.country, "pais", "solo podés mover hacia el país en condominio");
  check(!s.pacts.some((x) => x.kind === "zona" && x.country === to), "zona", `${countryName(to)} es zona internacional: queda con 1 ejército`);
  const max = movable(s, from, p);
  const maxMissiles = movableMissiles(s, from, p);
  check((n === 0 || isCount(n)) && (missiles === 0 || isCount(missiles)) && n + missiles > 0, "cantidad", "cantidad inválida");
  check(n <= max, "cantidad", max ? `de ${countryName(from)} podés mover hasta ${max}` : `de ${countryName(from)} no podés mover más ejércitos`);
  check(missiles <= maxMissiles, "cantidad", `de ${countryName(from)} podés mover ${count(maxMissiles, "misil", "misiles")}`);
  addForces(s, from, p, -n, -missiles);
  addForces(s, to, p, n, missiles);
  s.arrived[to] = (s.arrived[to] ?? 0) + n;
  s.arrivedMissiles[to] = (s.arrivedMissiles[to] ?? 0) + missiles;
  s.events.push({ type: "mover", player: p, from, to, n, missiles });
  const what = [n ? count(n, "ejército", "ejércitos") : "", missiles ? count(missiles, "misil", "misiles") : ""].filter((x) => x).join(" y ");
  log(s, `${at(p)} movió ${what} de ${countryName(from)} a ${countryName(to)}`);
}

/** Copia solo los campos conocidos de una propuesta y controla sus tipos. */
function readOffer(t: unknown): Offer {
  const bad = () => fail("pacto", "pacto inválido");
  if (!isRecord(t)) return bad();
  const country = (k: string): string => (isCountry(t[k]) ? (t[k] as string) : bad());
  const continent = (k: unknown) => (CONTINENT_IDS as unknown[]).indexOf(k) >= 0 ? (k as (typeof CONTINENT_IDS)[number]) : bad();
  switch (t.kind) {
    case "paises": return { kind: "paises", from: country("from"), to: country("to") };
    case "continente": return { kind: "continente", continent: continent(t.continent) };
    case "fronteras": {
      const ks = Array.isArray(t.continents) ? t.continents : [];
      return { kind: "fronteras", continents: [continent(ks[0]), continent(ks[1])] };
    }
    case "mundial": return { kind: "mundial" };
    case "zona": return { kind: "zona", country: country("country") };
    case "agresion": return { kind: "agresion", from: country("from"), allyFrom: country("allyFrom"), target: country("target"), leader: String(t.leader) };
  }
  return bad();
}

const RIVALS_ONLY = "elegí a otro jugador que siga en juego";
const ON_TURN = ["incorporar", "atacar", "reagrupar", "tarjeta"];

/** Pactos: proponer y romper en el turno propio; contestar, en cualquier momento. */
function diplomacy(s: State, p: PlayerID, m: Extract<Move, { type: "proponer" | "responder" | "romper" }>) {
  if (m.type === "responder") {
    const x = s.proposals.filter((y) => y.id === m.id && y.to === p)[0] ?? fail("pacto", "esa propuesta ya no está");
    s.proposals = s.proposals.filter((y) => y !== x);
    if (x.kind === "zona") {
      if (m.accept) return log(s, `${at(p)} mantiene la zona internacional`);
      s.pacts = s.pacts.filter((y) => y.id !== x.pact);
      s.events.push({ type: "pacto", a: p, b: x.from, text: "termina la zona internacional", broken: true });
      return log(s, `${at(p)} dio por terminada la zona internacional`);
    }
    if (!m.accept) return log(s, `${at(p)} rechazó el pacto de ${at(x.from)}: ${pactText(x.terms)}`);
    const err = offerError(s, x.from, p, x.terms);
    if (err) fail("pacto", err);
    s.pacts.push({ ...x.terms, id: x.id, a: x.from, b: p, breakBy: null });
    s.events.push({ type: "pacto", a: x.from, b: p, text: pactText(x.terms), broken: false });
    return log(s, `Pacto entre ${at(x.from)} y ${at(p)}: ${pactText(x.terms)}`);
  }
  check(p === s.turn && ON_TURN.indexOf(s.phase) >= 0, "turno", "los pactos se proponen y se rompen en tu turno");
  if (m.type === "proponer") {
    check(s.order.indexOf(m.to) >= 0 && m.to !== p && isAlive(s, m.to), "rival", RIVALS_ONLY);
    const terms = readOffer(m.terms);
    const err = offerError(s, p, m.to, terms);
    if (err) fail("pacto", err);
    check(s.proposals.filter((x) => x.from === p).length < 6, "pacto", "ya tenés muchas propuestas sin contestar");
    s.proposals.push({ id: s.nextId++, kind: "pacto", from: p, to: m.to, terms });
    return log(s, `${at(p)} le propuso a ${at(m.to)}: ${pactText(terms)}`);
  }
  if (typeof m.pact === "string") {
    const c = has(s.condo, m.pact) && isAt(s, m.pact, p) ? s.condo[m.pact]! : fail("pacto", "ese pacto no existe");
    check(c.peace && !c.breakBy, "pacto", "ese pacto ya está roto");
    c.breakBy = p;
    const other = enemiesAt(s, m.pact, p)[0]!;
    s.events.push({ type: "pacto", a: p, b: other, text: `el condominio de ${countryName(m.pact)}`, broken: true });
    return log(s, `${at(p)} rompe el pacto del condominio de ${countryName(m.pact)}: vale hasta que termine el próximo turno de ${at(other)}`);
  }
  const x = s.pacts.filter((y) => y.id === m.pact && (y.a === p || y.b === p))[0] ?? fail("pacto", "ese pacto no existe");
  check(x.kind !== "tregua" && x.kind !== "agresion", "pacto", "ese pacto no se puede romper: termina solo");
  check(!x.breakBy, "pacto", "ese pacto ya está roto");
  x.breakBy = p;
  s.events.push({ type: "pacto", a: p, b: otherOf(x, p), text: pactText(x), broken: true });
  log(s, `${at(p)} rompe un pacto (${pactText(x)}): vale hasta que termine el próximo turno de ${at(otherOf(x, p))}`);
}

function trade(s: State, p: PlayerID, cards: unknown) {
  const hand = s.hands[p]!;
  const owns = (c: string) => hand.some((h) => h.id === c) || s.continents[p]!.some((k) => continentCard(k) === c);
  if (!Array.isArray(cards) || !cards.length || cards.length > 3 || cards.some((c, i) => typeof c !== "string" || cards.indexOf(c) !== i || !owns(c))) return fail("canje", "elegí tarjetas tuyas");
  check(!s.traded, "canje", "ya hiciste el canje de esta vuelta");
  check(isSet(cards), "canje", "tienen que sumar 3 figuras iguales o 3 distintas");
  check(openCountries(s, p).length, "canje", "no tenés ningún país donde poner los ejércitos");
  const n = ++s.trades[p]!;
  const armies = tradeValue(n);
  s.traded = true;
  s.free += armies;
  s.hands[p] = hand.filter((h) => cards.indexOf(h.id) < 0);
  for (const c of cards as string[]) {
    const k = cardContinent(c);
    if (!k) s.discard.push(c);
    else {
      s.continents[p] = s.continents[p]!.filter((x) => x !== k);
      s.usedContinents[p]!.push(k);
    }
  }
  s.events.push({ type: "canje", player: p, cards: cards.slice(), armies });
  log(s, `${at(p)} hizo su canje n.º ${n}: ${armies} ejércitos`);
}

/** Pone o saca ejércitos de a poco: queda a la vista de todos hasta que dice "listo". */
function put(s: State, p: PlayerID, id: string, n: number) {
  check(isCountry(id) && typeof n === "number" && n % 1 === 0 && n !== 0, "colocar", "cantidad inválida");
  const now = has(s.placed, id) ? s.placed[id]! : 0;
  if (n > 0) {
    const err = placementError(s, p, id, n);
    if (err) fail("colocar", err);
  } else {
    check(now >= -n, "colocar", "solo podés sacar los que pusiste en este turno");
    check(armiesAt(s, id, p) + n >= 1, "colocar", "primero desarmá el misil");
  }
  addForces(s, id, p, n);
  if (now + n) s.placed[id] = now + n;
  else delete s.placed[id];
  s.events.push({ type: "colocar", player: p, country: id, n });
}

function build(s: State, p: PlayerID, id: string, n: number) {
  check(isCountry(id) && isAt(s, id, p), "colocar", "los misiles van en países tuyos");
  check(n === 1 || n === -1, "colocar", "cantidad inválida");
  const now = has(s.built, id) ? s.built[id]! : 0;
  if (n > 0) check(armiesAt(s, id, p) > MISSILE_COST, "colocar", `en ${countryName(id)} no alcanzan los ejércitos: cada misil cuesta ${MISSILE_COST} y tiene que quedar 1`);
  else check(now, "colocar", "solo podés desarmar los que armaste en este turno");
  addForces(s, id, p, -MISSILE_COST * n, n);
  if (now + n) s.built[id] = now + n;
  else delete s.built[id];
  s.events.push({ type: "armar", player: p, country: id, n });
}

/** Terminó de colocar: sigue el próximo, o la etapa que viene. */
function donePlacing(s: State, p: PlayerID, random: Random) {
  const left = toPlace(s) - placedSoFar(s);
  check(!left, "colocar", `te faltan poner ${left}`);
  const lines = COUNTRY_IDS.filter((id) => s.placed[id] || s.built[id]).map(
    (id) => countryName(id) + (s.placed[id] ? ` +${s.placed[id]}` : "") + (s.built[id] ? ` (${count(s.built[id]!, "misil", "misiles")})` : ""),
  );
  if (lines.length) log(s, `${at(p)} puso ${placedSoFar(s)}: ${lines.join(", ")}`);
  afterPlacing(s, p, random);
}

function afterPlacing(s: State, p: PlayerID, random: Random) {
  s.free = 0;
  s.bonus = {};
  s.placed = {};
  s.built = {};
  if (s.phase === "refuerzos") return reinforce(s, nextInLap(s), random);
  const next = nextInLap(s);
  if (s.phase === "incorporar") {
    if (incomeInTurn(s)) {
      if (isResting(s, p) || !isAlive(s, p)) finishTurn(s, random);
      else s.phase = "atacar";
    } else if (next) startIncome(s, next);
    else {
      log(s, "Empiezan los ataques");
      startTurn(s, opener(s), random);
    }
    return;
  }
  const rounds = initialArmies(s.order.length);
  if (next) {
    s.turn = next;
    s.free = rounds[s.initial]!;
  } else if (++s.initial < rounds.length) {
    s.turn = opener(s);
    s.free = rounds[s.initial]!;
  } else startLap(s, opener(s));
}

/** Ejércitos de cada vuelta de la colocación inicial. */
export const initialArmies = (players: number): number[] => (players === 2 ? [18] : [8, 4]);

function apply(s: State, p: PlayerID, m: Move, random: Random, admin: boolean) {
  if (m.type === "proponer" || m.type === "responder" || m.type === "romper") return diplomacy(s, p, m);
  if (m.type === "tirar") {
    check(s.phase === "dados", "fase", "ahora no hay que tirar los dados");
    const mine = m.player === undefined || m.player === p;
    const x = mine ? p : m.player!;
    if (!mine) {
      check(admin, "admin", "solo el admin puede tirar por otro");
      check(s.roll!.waiting.indexOf(p) < 0, "dados", "primero tirá los tuyos");
    }
    check(s.order.indexOf(x) >= 0 && isAlive(s, x), "turno", mine ? "ya no estás en juego" : "ese jugador no está en juego");
    check(s.roll!.waiting.indexOf(x) >= 0, "dados", mine ? "ahora no te toca tirar" : "ese jugador no tiene que tirar");
    if (!mine) log(s, `El admin tiró los dados de ${at(x)}`);
    throwDice(s, x, random);
    return settleRoll(s, random);
  }
  check(p === (s.phase === "dados" ? s.turn : acting(s)) || m.type === "retirarse", "turno", "no es tu turno");
  const phase = (...ok: string[]) => {
    check(s.phase !== "ocupar" || ok.indexOf("ocupar") >= 0, "fase", "primero decidí cuántos ejércitos pasan");
    check(s.phase !== "dados" || ok.indexOf("dados") >= 0, "fase", "primero hay que tirar los dados");
    check(ok.indexOf(s.phase) >= 0, "fase", "ahora no podés hacer eso");
  };
  /** Al dejar de atacar: el ataque de a dos era para este turno, y si se podía hacer es obligatorio. */
  const endAttacks = () => {
    if (s.phase !== "atacar") return;
    check(!dueAssault(s, p), "pacto", "primero tenés que hacer el ataque de a dos que pactaste");
    s.pacts = s.pacts.filter((x) => !(x.kind === "agresion" && x.leader === p));
  };

  switch (m.type) {
    case "colocar":
      phase("inicio", "refuerzos", "incorporar");
      return put(s, p, m.country, m.n);

    case "armar":
      phase("inicio", "refuerzos", "incorporar");
      return build(s, p, m.country, m.n);

    case "listo":
      phase("inicio", "refuerzos", "incorporar");
      return donePlacing(s, p, random);

    case "darVuelta":
      phase("situacion");
      return flipSituation(s, random);

    case "atacar":
      phase("atacar");
      return attack(s, p, m.from, m.to, m.target);

    case "misil": {
      phase("atacar");
      const { from, to } = m;
      check(isCountry(from) && isCountry(to) && isAt(s, from, p), "pais", "tenés que tirarlo desde un país tuyo");
      check(soleOwner(s, to) !== p, "pais", "ese país ya es tuyo");
      const q = targetAt(s, p, to, m.target);
      const err = missileError(s, p, from, to, q);
      if (err) fail("misil", err);
      const damage = missileDamage(s, to, q, missileReach(s, p, from)[to]!);
      addForces(s, from, p, 0, -1);
      addForces(s, to, q, -damage);
      s.events.push({ type: "misil", player: p, defender: q, from, to, damage });
      return log(s, `${at(p)} tiró un misil de ${countryName(from)} a ${countryName(to)}: destruyó ${damage}`);
    }

    case "ocupar": {
      phase("ocupar");
      const x = s.pending[0]!;
      check((m.n === 0 || isCount(m.n)) && m.n >= x.min && m.n <= x.max, "cantidad", `podés pasar de ${x.min} a ${x.max} ejércitos`);
      s.pending = s.pending.slice(1);
      // Con min 1, el primero ya pasó al conquistar.
      const n = m.n - x.min;
      if (n) {
        addForces(s, x.from, p, -n);
        if (x.min) addForces(s, x.to, p, n);
        else {
          join(s, x.to, p, n, x.loot, false);
          log(s, `${at(p)} entró en ${countryName(x.to)}: lo comparte con ${at(s.owner[x.to]!)}`);
        }
        s.events.push({ type: "mover", player: p, from: x.from, to: x.to, n, missiles: 0 });
      } else if (!x.min) addForces(s, x.to, s.owner[x.to]!, 0, x.loot);
      settle(s, p);
      if (!s.pending.length) s.phase = "atacar";
      return;
    }

    case "asaltar": {
      phase("atacar");
      const x = dueAssault(s, p);
      if (!x || x.id !== m.pact) return fail("pacto", "ahora no se puede hacer ese ataque");
      const mine = x.a === p;
      const ally = otherOf(x, p);
      const [from, allyFrom] = mine ? [x.from, x.allyFrom] : [x.allyFrom, x.from];
      s.pacts = s.pacts.filter((y) => y !== x).concat([{ kind: "tregua", lap: s.lap, id: s.nextId++, a: p, b: ally, breakBy: null }]);
      s.assault = { leader: p, ally, from, allyFrom, target: x.target, next: armiesAt(s, from, p) >= 2 ? p : ally, optional: from === allyFrom };
      log(s, `${at(p)} y ${at(ally)} atacan juntos ${countryName(x.target)}`);
      return announceAssault(s, s.assault.next);
    }

    case "retirarse":
      phase("dados");
      check(s.assault && p === s.assault.next && s.roll!.waiting.length === 2, "turno", "ahora no podés retirarte");
      check(s.assault!.optional, "pacto", "hay que seguir hasta conquistarlo o quedarse con 1 ejército");
      return endAssault(s, `se retiró ${at(p)}`);

    case "finAtaque":
      phase("atacar");
      endAttacks();
      s.phase = "reagrupar";
      return;

    case "reagrupar":
      phase("atacar", "reagrupar", "aliado");
      endAttacks();
      regroup(s, p, m);
      if (s.phase === "atacar") s.phase = "reagrupar";
      return;

    case "terminar":
      phase("atacar", "reagrupar", "tarjeta", "aliado");
      endAttacks();
      if (s.phase === "tarjeta") return finishTurn(s, random);
      if (s.phase !== "aliado") return closeTurn(s, random);
      s.allies = s.allies.slice(1);
      return nextAlly(s, random, p);

    case "usar": {
      phase("tarjeta");
      const held = s.hands[p]!.filter((c) => c.id === m.card)[0] ?? fail("tarjeta", "no tenés esa tarjeta");
      const err = cardError(s, p, held);
      if (err) fail("tarjeta", err);
      held.used = true;
      addForces(s, held.id, p, CARD_BONUS);
      s.events.push({ type: "usar", player: p, card: held.id });
      log(s, `${at(p)} mostró la tarjeta de ${countryName(held.id)} y sumó ${CARD_BONUS} ahí`);
      if (!s.hands[p]!.some((c) => !c.used)) finishTurn(s, random);
      return;
    }

    case "canjear":
      phase("incorporar");
      return trade(s, p, m.cards);
  }
  fail("jugada", "jugada desconocida");
}

/** El admin saca a `p`: sus países quedan en el mapa, y la partida sigue sin él. */
function removePlayer(s: State, p: PlayerID, random: Random) {
  s.out.push(p);
  s.gone = (s.gone ?? []).concat([p]);
  s.events.push({ type: "afuera", player: p });
  log(s, `${at(p)} salió de la partida: sus países quedan en el mapa`);
  s.deck = random.shuffle(s.deck.concat(s.hands[p]!.map((c) => c.id)));
  s.hands[p] = [];
  s.continents[p] = [];
  s.crisis = s.crisis.filter((x) => x !== p);
  s.penalized = s.penalized.filter((x) => x !== p);
  s.proposals = s.proposals.filter((x) => x.from !== p && x.to !== p);
  for (const q of s.order) s.goals[q] = s.goals[q]!.map((g) => (g.kind === "destruir" && g.player === p ? { kind: "comun" } : g));
  for (const id of Object.keys(s.condo)) if (isAt(s, id, p)) Object.assign(s.condo[id]!, { allied: false, peace: false, breakBy: null });
  if (s.order.filter((x) => isAlive(s, x)).length > 1) skipPlayer(s, p, random);
}

/** Lo que `p` tenía que hacer ahora se saltea. */
function skipPlayer(s: State, p: PlayerID, random: Random) {
  // Si era su turno, tampoco se sigue eligiendo cuántos pasan: entra lo mínimo.
  const drop = s.pending.filter((x) => x.player === p || s.turn === p);
  for (const x of drop) if (!x.min) addForces(s, x.to, s.owner[x.to]!, 0, x.loot);
  s.pending = s.pending.filter((x) => drop.indexOf(x) < 0);
  if (s.phase === "ocupar" && !s.pending.length) s.phase = "atacar";

  const wasMoving = s.phase === "aliado" && s.allies[0]!.player === p;
  s.allies = s.allies.filter((x) => x.player !== p);
  if (s.assault && (s.assault.leader === p || s.assault.ally === p)) endAssault(s, `${at(p)} salió de la partida`);
  settle(s, p);

  const r = s.roll;
  if (r && !r.attack) {
    delete r.dice[p];
    delete r.count[p];
    r.waiting = r.waiting.filter((x) => x !== p);
    return settleRoll(s, random);
  }
  if (s.phase === "aliado") {
    if (wasMoving) nextAlly(s, random);
    return;
  }
  if (s.turn !== p) {
    if (r) settleRoll(s, random);
    return;
  }
  if (s.phase === "situacion") s.starter = s.turn = opener(s);
  else if (s.phase === "inicio" || s.phase === "refuerzos" || s.phase === "incorporar") afterPlacing(s, p, random);
  else {
    s.roll = null;
    finishTurn(s, random);
  }
}

/** Por qué una tarjeta no da su premio ahora, o null. */
export function cardError(s: Table, p: PlayerID, card: HandCard): string | null {
  if (card.used) return "esa tarjeta ya dio sus ejércitos";
  if (soleOwner(s, card.id) !== p) return "ese país no es tuyo";
  if (isBlocked(s, card.id, p)) return "ese país está bloqueado";
  if (openCountries(s, p).indexOf(card.id) < 0) return "ese país es zona internacional";
  return null;
}

const logic: Logic<State, Move, View> = {
  setup(ctx) {
    const n = ctx.players.length;
    if (n < 2 || n > 6) throw new Error("el juego de guerra 2 es de 2 a 6 jugadores");
    const order = seatOrder(ctx.players);

    // Color elegido en la sala; al que no tenga (o lo repita) le toca uno libre.
    const color: Record<PlayerID, string> = {};
    const taken: string[] = [];
    for (const p of order) {
      const c = ctx.players.filter((x) => x.id === p)[0]!.color;
      if (c && COLORS.indexOf(c) >= 0 && taken.indexOf(c) < 0) {
        color[p] = c;
        taken.push(c);
      }
    }
    const spare = COLORS.filter((c) => taken.indexOf(c) < 0);
    for (const p of order) if (!color[p]) color[p] = spare.shift()!;

    // Se reparten todos los países; los que sobran van a jugadores sorteados.
    const owner: Record<string, PlayerID> = {};
    const armies: Record<string, number> = {};
    const missiles: Record<string, number> = {};
    const lucky = ctx.random.shuffle(order);
    const even = COUNTRY_IDS.length - (COUNTRY_IDS.length % n);
    ctx.random.shuffle(COUNTRY_IDS).forEach((id, i) => {
      owner[id] = i < even ? order[i % n]! : lucky[i - even]!;
      armies[id] = 1;
      missiles[id] = 0;
    });

    // Objetivos: si el reparto ya cumple el que salió, se saca otra tarjeta.
    const objectives: Record<PlayerID, string[]> = {};
    const goals: Record<PlayerID, Goal[]> = {};
    let cards = ctx.random.shuffle(objectiveCards(n));
    const extra = n === 3 ? EXTRA_OF_THREE : 0;
    for (const p of order) {
      const done = (x: string) => isDone(goalParts(goalFor(x, p, order, color), (k) => owner[k] === p, false, extra));
      objectives[p] = cards.filter((x) => !done(x)).slice(0, n === 2 ? 2 : 1);
      cards = cards.filter((x) => objectives[p]!.indexOf(x) < 0);
      goals[p] = objectives[p]!.map((x) => goalFor(x, p, order, color));
    }

    const perPlayer = <T>(make: () => T): Record<PlayerID, T> => {
      const out: Record<PlayerID, T> = {};
      for (const p of order) out[p] = make();
      return out;
    };
    const s: State = {
      order, color, owner, armies, missiles, condo: {}, phase: "dados", turn: order[0]!, starter: order[0]!, lap: 0, incomeLap: 0, initial: 0,
      free: 0, bonus: {}, placed: {}, built: {}, roll: null, won: [], wonAllied: [], pending: [], assault: null, allies: [], arrived: {}, arrivedMissiles: {},
      trades: perPlayer(() => 0), traded: false, continents: perPlayer(() => []), usedContinents: perPlayer(() => []),
      situation: null, crisis: [], penalized: [], pacts: [], proposals: [], nextId: 1, out: [], gone: [], winner: null, winBy: null,
      rules: { special: ctx.options.pactosEspeciales === undefined ? true : !!ctx.options.pactosEspeciales },
      events: [], log: ["Se tiran los dados para ver quién empieza"],
      deck: ctx.random.shuffle(COUNTRY_IDS), discard: [], situations: ctx.random.shuffle(situationDeck(COLORS)), usedSituations: [],
      hands: perPlayer(() => []), drawn: null, objectives, goals, killer: {},
    };
    askRoll(s, "inicio", order);
    return s;
  },

  move(s0, player, m, ctx) {
    if (!m || typeof m !== "object") return reject("jugada", "jugada inválida");
    if (s0.phase === "fin") return reject("terminado", "la partida terminó");
    // Se trabaja sobre una copia: si la jugada no vale, se descarta entera.
    const s = JSON.parse(JSON.stringify(s0)) as State;
    s.events = [];
    try {
      apply(s, player, m, ctx.random, isAdmin(ctx));
    } catch (e) {
      if (e instanceof Rejected) return reject(e.code, e.message);
      throw e;
    }
    // Las propuestas que ya no se pueden cumplir se retiran solas.
    s.proposals = s.proposals.filter((x) => x.kind !== "pacto" || !offerError(s, x.from, x.to, x.terms));
    checkWin(s);
    return accept(s);
  },

  remove(s0, player, ctx) {
    if (s0.phase === "fin") return reject("terminado", "la partida terminó");
    if (s0.order.indexOf(player) < 0 || !isAlive(s0, player)) return reject("jugador", "ya no está en juego");
    const s = JSON.parse(JSON.stringify(s0)) as State;
    s.events = [];
    removePlayer(s, player, ctx.random);
    s.proposals = s.proposals.filter((x) => x.kind !== "pacto" || !offerError(s, x.from, x.to, x.terms));
    checkWin(s);
    return accept(s);
  },

  view(s, viewer, ctx) {
    const { deck, discard: _d, situations: _s, usedSituations: _u, hands, drawn, objectives: _o, goals: _g, killer: _k, ...table } = s;
    const cardCount: Record<PlayerID, number> = {};
    for (const p of s.order) cardCount[p] = hands[p]!.length;
    let reveal: Record<PlayerID, ObjectiveView[]> | null = null;
    if (s.phase === "fin") {
      reveal = {};
      for (const p of s.order) reveal[p] = objectiveViews(s, p);
    }
    return {
      ...table, cardCount, deckCount: deck.length, admin: isAdmin(ctx),
      events: s.events.map((e) => (e.type === "robar" && e.player !== viewer ? { ...e, card: null } : e)),
      me: viewer !== null && has(hands, viewer) ? { hand: hands[viewer]!, drawn: viewer === s.turn ? drawn : null, objectives: objectiveViews(s, viewer) } : null,
      reveal,
    };
  },

  status(s): Status {
    if (s.phase === "fin") {
      const size = (p: PlayerID) => ownedBy(s, p).length;
      const rest = s.order.filter((p) => p !== s.winner && isAlive(s, p)).sort((a, b) => size(b) - size(a));
      const ranking: PlayerID[][] = [[s.winner!]];
      for (const p of rest) {
        const prev = ranking[ranking.length - 1]!;
        if (prev[0] !== s.winner && size(prev[0]!) === size(p)) prev.push(p);
        else ranking.push([p]);
      }
      for (const p of s.out.slice().reverse()) ranking.push([p]);
      return { phase: "over", ranking, label: s.winBy === "solo" ? "Quedó sin rivales" : s.winBy === "objetivo" ? "Cumplió su objetivo secreto" : `Ocupó ${COMMON_GOAL} países` };
    }
    // También puede mover quien tiene un pacto para contestar.
    const active = s.phase === "dados" ? s.roll!.waiting.filter((p) => isAlive(s, p)) : [acting(s)];
    for (const x of s.proposals) if (active.indexOf(x.to) < 0) active.push(x.to);
    const label = !s.lap ? (s.phase === "dados" ? "Preparación: quién empieza" : `Preparación: poner ${s.free} ejércitos`) : `Vuelta ${s.lap}` + (s.situation ? `: ${SITUATIONS[kindOf(s)].name}` : "");
    return { phase: "playing", activePlayers: active, adminMoves: s.phase === "dados", label };
  },
};

export default defineGame<State, Move, View>(logic);
