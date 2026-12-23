// El estado de la partida y lo que se puede calcular mirando el mapa. Todo lo
// de `Table` es público: la UI usa estas mismas funciones con su vista.
import type { PlayerID } from "@boardgames/logic";
import { CONTINENT_IDS, CONTINENTS, COUNTRIES, COUNTRY_IDS, countriesOf, type ContinentId } from "./map.ts";
import { situationKind, type SituationKind } from "./cards.ts";
import type { Goal, GoalPart } from "./objectives.ts";
import type { Pact, Proposal } from "./pacts.ts";

/** Ejércitos que cuesta un misil. */
export const MISSILE_COST = 6;
/** Fronteras que alcanza un misil. */
export const MISSILE_RANGE = 3;
/** Ejércitos que da una tarjeta de un país propio. */
export const CARD_BONUS = 3;
/** Tarjetas de país que se pueden tener sin canjear. */
export const HAND_LIMIT = 5;

export type Phase =
  | "dados" // hay dados por tirar: ver `roll`
  | "inicio" // colocación inicial
  | "situacion" // empieza la vuelta: quien la abre da vuelta la tarjeta
  | "refuerzos" // tarjeta de refuerzos extras: uno por vez, antes de los ataques
  | "incorporar"
  | "atacar"
  | "ocupar" // conquistó: elige cuántos ejércitos pasan
  | "reagrupar"
  | "tarjeta" // fin del turno: premio por países propios
  | "aliado" // el aliado reagrupa hacia el país en condominio
  | "fin";

export interface HandCard {
  id: string;
  /** Ya dio sus 3 ejércitos. */
  used: boolean;
}

/** El segundo dueño de un país en condominio. El primero está en owner, armies y missiles. */
export interface Condo {
  player: PlayerID;
  armies: number;
  missiles: number;
  /** Nació de un pacto de agresión: entre los dueños solo se ataca desde adentro. */
  allied: boolean;
  /** Pacto de no agresión adentro del país. */
  peace: boolean;
  /** Quién anunció que lo rompe. */
  breakBy: PlayerID | null;
}

export interface Pending {
  player: PlayerID;
  from: string;
  to: string;
  /** 1: el primer ejército ya pasó. 0: puede no entrar (queda otro dueño adentro). */
  min: 0 | 1;
  max: number;
  /** Misiles del que echaron: son del que entra. */
  loot: number;
}

export interface Assault {
  leader: PlayerID;
  ally: PlayerID;
  from: string;
  allyFrom: string;
  target: string;
  next: PlayerID;
  /** Desde un condominio no es obligatorio llegar hasta el final. */
  optional: boolean;
}

/** Una tirada en curso: cada uno tira los suyos cuando quiere. */
export interface Roll {
  /** Para ver quién empieza, por la tarjeta de crisis o en un ataque. */
  kind: "inicio" | "crisis" | "ataque";
  /** Cuántos dados tira cada uno. */
  count: Record<PlayerID, number>;
  /** Los que todavía no tiraron. */
  waiting: PlayerID[];
  /** Lo que ya salió, de mayor a menor. */
  dice: Record<PlayerID, number[]>;
  attack: { player: PlayerID; defender: PlayerID; from: string; to: string } | null;
}

/** Lo que pasó en la última jugada, en orden. La UI lo anima. */
export type GameEvent =
  /** Puso ejércitos en un país o, con `n` negativo, los sacó. */
  | { type: "colocar"; player: PlayerID; country: string; n: number }
  | { type: "armar"; player: PlayerID; country: string; n: number }
  | { type: "situacion"; card: string }
  /** `ally`: es un ataque de a dos. */
  | { type: "anuncio"; player: PlayerID; ally: PlayerID | null; defender: PlayerID; from: string; to: string }
  /** Alguien tiró sus dados. */
  | { type: "tirada"; player: PlayerID; dice: number[]; roll: Roll }
  /** Empate al ver quién empieza: vuelven a tirar esos. */
  | { type: "desempate"; players: PlayerID[] }
  | { type: "empieza"; player: PlayerID }
  /** El admin lo sacó de la partida. */
  | { type: "afuera"; player: PlayerID }
  | { type: "crisis"; out: PlayerID[] }
  | {
      type: "ataque"; player: PlayerID; defender: PlayerID; from: string; to: string;
      /** Dados ordenados de mayor a menor. */
      attack: number[]; defense: number[]; attackLoss: number; defenseLoss: number;
      /** El defensor se quedó sin ejércitos ahí. */
      conquered: boolean;
      /** Ejércitos que pasan solos al conquistar. */
      enters: number;
      eliminated: boolean;
    }
  | { type: "misil"; player: PlayerID; defender: PlayerID; from: string; to: string; damage: number }
  | { type: "mover"; player: PlayerID; from: string; to: string; n: number; missiles: number }
  /** `card` es null para los demás: solo la ve quien la robó. */
  | { type: "robar"; player: PlayerID; card: string | null }
  | { type: "usar"; player: PlayerID; card: string }
  | { type: "canje"; player: PlayerID; cards: string[]; armies: number }
  | { type: "pacto"; a: PlayerID; b: PlayerID; text: string; broken: boolean };

export interface Rules {
  /** Zona internacional, pactos de agresión y condominios. */
  special: boolean;
}

/** Lo que está a la vista de todos. */
export interface Table {
  order: PlayerID[];
  color: Record<PlayerID, string>;
  owner: Record<string, PlayerID>;
  armies: Record<string, number>;
  missiles: Record<string, number>;
  condo: Record<string, Condo>;
  phase: Phase;
  turn: PlayerID;
  /** Quién abre esta vuelta. */
  starter: PlayerID;
  /** 0 = preparación. En la 1 no se incorpora. */
  lap: number;
  /** Última vuelta en la que se incorpora en ronda, todos antes de atacar. Falta en partidas guardadas con la 0.3. */
  incomeLap?: number;
  /** Colocación inicial en curso. */
  initial: number;
  /** Ejércitos por poner en este turno: libres y atados a un continente. */
  free: number;
  bonus: Partial<Record<ContinentId, number>>;
  /** Lo que ya puso en este turno, y los misiles que armó: hasta que dice "listo" lo puede sacar. */
  placed: Record<string, number>;
  built: Record<string, number>;
  roll: Roll | null;
  /** Conquistas de este turno: propias y con un aliado. */
  won: string[];
  wonAllied: string[];
  pending: Pending[];
  assault: Assault | null;
  /** Aliados que todavía pueden reagrupar hacia un condominio de este turno. */
  allies: { player: PlayerID; country: string }[];
  /** Lo que llegó a cada país en este reagrupamiento (no se mueve otra vez). */
  arrived: Record<string, number>;
  arrivedMissiles: Record<string, number>;
  /** Canjes hechos, y si ya hizo el de esta vuelta. */
  trades: Record<PlayerID, number>;
  traded: boolean;
  continents: Record<PlayerID, ContinentId[]>;
  usedContinents: Record<PlayerID, ContinentId[]>;
  situation: string | null;
  /** Los que no levantan tarjeta en esta vuelta, por la crisis. */
  crisis: PlayerID[];
  /** Los que pierden la próxima tarjeta por faltar a una zona internacional. */
  penalized: PlayerID[];
  pacts: Pact[];
  proposals: Proposal[];
  nextId: number;
  /** Eliminados, en orden. */
  out: PlayerID[];
  /** De los que están en `out`, los que sacó el admin: sus países siguen en el mapa. Falta en partidas anteriores. */
  gone?: PlayerID[];
  winner: PlayerID | null;
  /** "solo": no quedó nadie más en juego. */
  winBy: "objetivo" | "comun" | "solo" | null;
  rules: Rules;
  events: GameEvent[];
  log: string[];
}

export interface State extends Table {
  deck: string[];
  discard: string[];
  situations: string[];
  usedSituations: string[];
  hands: Record<PlayerID, HandCard[]>;
  drawn: string | null;
  /** Tarjetas de objetivo (dos si juegan 2) y lo que valen para cada uno. */
  objectives: Record<PlayerID, string[]>;
  goals: Record<PlayerID, Goal[]>;
  killer: Record<PlayerID, PlayerID>;
}

export interface ObjectiveView {
  text: string;
  /** Aclaración cuando la tarjeta se convirtió en otro objetivo. */
  note: string | null;
  parts: GoalPart[];
}

export interface View extends Table {
  cardCount: Record<PlayerID, number>;
  deckCount: number;
  /** Quien mira es el admin. */
  admin: boolean;
  /** Solo para quien mira. */
  me: { hand: HandCard[]; drawn: string | null; objectives: ObjectiveView[] } | null;
  /** Objetivos de todos, al terminar la partida. */
  reveal: Record<PlayerID, ObjectiveView[]> | null;
}

/** El mapa y quién está en cada lugar. */
export type Forces = Pick<Table, "owner" | "armies" | "missiles" | "condo">;

export const occupants = (s: Forces, id: string): PlayerID[] => (s.condo[id] ? [s.owner[id]!, s.condo[id]!.player] : [s.owner[id]!]);
export const isAt = (s: Forces, id: string, p: PlayerID): boolean => occupants(s, id).indexOf(p) >= 0;
export const enemiesAt = (s: Forces, id: string, p: PlayerID): PlayerID[] => occupants(s, id).filter((x) => x !== p);
/** Dueño único: un condominio no es del todo de ninguno. */
export const soleOwner = (s: Forces, id: string): PlayerID | null => (s.condo[id] ? null : s.owner[id]!);
export const armiesAt = (s: Forces, id: string, p: PlayerID): number =>
  s.owner[id] === p ? s.armies[id]! : s.condo[id] && s.condo[id]!.player === p ? s.condo[id]!.armies : 0;
export const missilesAt = (s: Forces, id: string, p: PlayerID): number =>
  s.owner[id] === p ? s.missiles[id]! : s.condo[id] && s.condo[id]!.player === p ? s.condo[id]!.missiles : 0;

/** Países propios del todo: los que cuentan para ganar, incorporar y completar continentes. */
export const ownedBy = (s: Forces, p: PlayerID): string[] => COUNTRY_IDS.filter((id) => soleOwner(s, id) === p);
/** Países donde tiene ejércitos, con los condominios. */
export const presentIn = (s: Forces, p: PlayerID): string[] => COUNTRY_IDS.filter((id) => isAt(s, id, p));
export const holdsContinent = (s: Forces, p: PlayerID, k: ContinentId): boolean => countriesOf(k).every((id) => soleOwner(s, id) === p);
export const isAlive = (s: Pick<Table, "out">, p: PlayerID): boolean => s.out.indexOf(p) < 0;

export const kindOf = (s: Pick<Table, "situation">): SituationKind => (s.situation ? situationKind(s.situation) : "clasico");
export const isResting = (s: Pick<Table, "situation" | "color">, p: PlayerID): boolean => s.situation === "descanso-" + s.color[p];

/** Dados del atacante: hasta 3, o 4 con el doble de ejércitos contra 3 o más, o con viento a favor. */
export function attackDice(armies: number, defenders: number, kind: SituationKind = "clasico"): number {
  if (armies < 2) return 0;
  if (defenders >= 3 && armies >= 2 * defenders) return 4;
  return Math.min(3, armies - 1) + (kind === "viento" ? 1 : 0);
}
export const defenseDice = (armies: number, kind: SituationKind = "clasico"): number => Math.min(3, armies) + (kind === "nieve" ? 1 : 0);

/**
 * Bloqueo: 3 limítrofes o más, todos de un mismo rival y con 2 ejércitos o
 * más. No vale para el único país que le queda a un jugador.
 */
export function isBlocked(s: Forces, id: string, p: PlayerID): boolean {
  const around = COUNTRIES[id]!.borders;
  if (around.length < 3) return false;
  const by = soleOwner(s, around[0]!);
  if (!by || by === p) return false;
  return around.every((b) => soleOwner(s, b) === by && s.armies[b]! >= 2) && presentIn(s, p).length > 1;
}

/** Países donde ese jugador puede poner ejércitos nuevos. */
export function openCountries(s: Table, p: PlayerID): string[] {
  return presentIn(s, p).filter((id) => (s.phase === "inicio" || !isBlocked(s, id, p)) && !s.pacts.some((x) => x.kind === "zona" && x.country === id));
}

/**
 * Ejércitos que se pueden sacar de un país en el reagrupamiento: los que tenía
 * al empezar, menos el que queda. Los que llegan no se mueven otra vez ni
 * reemplazan al que tiene que quedar.
 */
export function movable(s: Pick<Table, keyof Forces | "arrived">, id: string, p: PlayerID): number {
  const n = armiesAt(s, id, p);
  return Math.max(0, n - 1 - (s.arrived[id] ?? 0));
}
export const movableMissiles = (s: Pick<Table, keyof Forces | "arrivedMissiles">, id: string, p: PlayerID): number => missilesAt(s, id, p) - (s.arrivedMissiles[id] ?? 0);

/** Lo que recibe un jugador al empezar su turno, sin contar canjes. */
export function income(s: Table, p: PlayerID): Pick<Table, "free" | "bonus"> {
  const open = openCountries(s, p);
  const bonus: Table["bonus"] = {};
  if (!open.length) return { free: 0, bonus };
  let free = Math.max(4, Math.floor(ownedBy(s, p).length / 2));
  for (const k of CONTINENT_IDS) {
    if (!holdsContinent(s, p, k)) continue;
    // Con todo el continente cerrado (bloqueos o zona internacional) no se pierden: van donde se pueda.
    if (open.some((id) => COUNTRIES[id]!.continent === k)) bonus[k] = CONTINENTS[k].bonus;
    else free += CONTINENTS[k].bonus;
  }
  return { free, bonus };
}
