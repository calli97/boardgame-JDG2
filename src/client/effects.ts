// Qué animar en cada jugada. Una jugada puede tener varios pasos (los dados y
// después la tropa que entra), y cada paso dice cómo se ve el mapa mientras dura.
import { toPlace } from "../logic/game.ts";
import { CARD_BONUS, type Forces, type GameEvent, type Roll, type View } from "../logic/state.ts";

type Of<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;
/** Las etapas que se anuncian. Tirar los dados u ocupar son parte de la que está en curso. */
export type Stage = "sorteo" | "inicio" | "situacion" | "refuerzos" | "incorporar" | "atacar" | "reagrupar" | "tarjeta" | "aliado";
/** Un cartel grande sobre el mapa, que ven todos. */
export type Notice =
  | { kind: "vuelta"; lap: number; player: string }
  /** `armies`: los que tiene para poner. */
  | { kind: "turno" | "etapa"; player: string; stage: Stage; armies: number }
  | { kind: "ataque"; event: Of<"anuncio"> }
  | { kind: "misil"; event: Of<"misil"> }
  | { kind: "eliminado"; player: string; by: string }
  | { kind: "pacto"; event: Of<"pacto"> };
export type Step = { map: Forces } & (
  | { type: "cartel"; notice: Notice }
  | { type: "tirada"; event: Of<"tirada"> }
  /** Se comparan los dados del ataque. */
  | { type: "dados"; event: Of<"ataque">; roll: Roll }
  /** Se ve quién sacó el más alto o el más bajo. */
  | { type: "ronda"; roll: Roll; why: "crisis" | "desempate" | "empieza"; players: string[] }
  | { type: "misil"; event: Of<"misil"> }
  | { type: "marcha"; player: string; from: string; to: string; n: number; missiles: number }
  | { type: "colocar"; player: string; puts: Record<string, number> }
  | { type: "situacion"; event: Of<"situacion"> }
  | { type: "robar"; event: Of<"robar"> }
  | { type: "usar"; event: Of<"usar"> }
  | { type: "canje"; event: Of<"canje"> }
  | { type: "victoria"; player: string }
);
export type Effect = Step[];

const forces = ({ owner, armies, missiles, condo }: Forces): Forces => ({ owner, armies, missiles, condo });

/** El mapa `base`, con el país `id` como está en `src`. */
function withCountry(base: Forces, id: string, src: Forces): Forces {
  const { [id]: _, ...condo } = base.condo;
  if (src.condo[id]) condo[id] = src.condo[id];
  return { owner: { ...base.owner, [id]: src.owner[id]! }, armies: { ...base.armies, [id]: src.armies[id]! }, missiles: { ...base.missiles, [id]: src.missiles[id]! }, condo };
}
const empty = (base: Forces, id: string): Forces => ({ ...base, armies: { ...base.armies, [id]: 0 } });

export function stageOf(v: View): Stage {
  if (v.phase === "dados") return v.roll!.kind === "ataque" ? "atacar" : v.lap ? "situacion" : "sorteo";
  return v.phase === "ocupar" || v.phase === "fin" ? "atacar" : v.phase;
}
const playerOf = (v: View) => (v.phase === "aliado" ? v.allies[0]!.player : v.turn);

/** El cartel del turno o la etapa que empieza con esta jugada, si empieza alguna. */
function noticeOf(prev: View, next: View): Notice | null {
  const [from, stage] = [stageOf(prev), stageOf(next)];
  const player = playerOf(next);
  const same = prev.lap === next.lap && prev.initial === next.initial && playerOf(prev) === player;
  if (next.phase === "fin" || stage === "sorteo" || (same && from === stage)) return null;
  if (stage === "situacion") return { kind: "vuelta", lap: next.lap, player };
  // La animación de levantar la tarjeta ya lo cuenta.
  if (stage === "tarjeta" && next.events.some((e) => e.type === "robar")) return null;
  const turn = !same || from === "situacion" || from === "sorteo";
  return { kind: turn ? "turno" : "etapa", player, stage, armies: toPlace(next) };
}

export function planEffect(prev: View, next: View): Effect | null {
  const after = forces(next);
  // Cómo se ve el mapa hasta acá: cada suceso le suma lo suyo.
  let now = forces(prev);
  const steps: Step[] = [];
  let roll: Roll | null = null;
  const notice = (n: Notice) => steps.push({ type: "cartel", notice: n, map: now });
  for (const e of next.events) {
    switch (e.type) {
      case "anuncio": {
        // Insistir con el mismo ataque no lo anuncia otra vez: van directo a los dados.
        const last = prev.events.find((x) => x.type === "ataque");
        const again = last && last.player === e.player && last.defender === e.defender && last.from === e.from && last.to === e.to;
        if (!again && prev.phase !== "dados") notice({ kind: "ataque", event: e });
        break;
      }
      case "tirada":
        roll = e.roll;
        steps.push({ type: "tirada", event: e, map: now });
        break;
      case "crisis":
        steps.push({ type: "ronda", roll: roll!, why: "crisis", players: e.out, map: now });
        break;
      case "desempate":
        steps.push({ type: "ronda", roll: roll!, why: "desempate", players: e.players, map: now });
        break;
      case "empieza":
        steps.push({ type: "ronda", roll: roll!, why: "empieza", players: [e.player], map: now });
        break;
      case "pacto":
        notice({ kind: "pacto", event: e });
        break;
      case "ataque":
        steps.push({ type: "dados", event: e, roll: roll!, map: now });
        now = withCountry(now, e.from, next);
        if (e.enters) {
          // El país queda vacío hasta que entra la primera tropa.
          steps.push({ type: "marcha", player: e.player, from: e.from, to: e.to, n: e.enters, missiles: 0, map: empty(now, e.to) });
          const { [e.to]: _, ...condo } = now.condo;
          now = { ...now, owner: { ...now.owner, [e.to]: e.player }, armies: { ...now.armies, [e.to]: e.enters }, condo };
        } else now = withCountry(now, e.to, next);
        if (e.eliminated) notice({ kind: "eliminado", player: e.defender, by: e.player });
        break;
      case "misil":
        notice({ kind: "misil", event: e });
        steps.push({ type: "misil", event: e, map: withCountry(now, e.from, next) });
        now = after;
        break;
      case "mover":
        now = withCountry(now, e.from, next);
        steps.push({ type: "marcha", player: e.player, from: e.from, to: e.to, n: e.n, missiles: e.missiles, map: now });
        now = withCountry(now, e.to, next);
        break;
      case "situacion":
        steps.push({ type: "situacion", event: e, map: after });
        break;
      case "robar":
        steps.push({ type: "robar", event: e, map: after });
        break;
      case "usar":
        steps.push({ type: "usar", event: e, map: now }, { type: "colocar", player: e.player, puts: { [e.card]: CARD_BONUS }, map: now });
        now = after;
        break;
      case "canje":
        steps.push({ type: "canje", event: e, map: after });
        break;
    }
  }
  // Colocar y armar misiles no pasa por acá: se ve en el mapa al momento, sin frenar a quien juega.
  const begins = noticeOf(prev, next);
  if (begins) steps.push({ type: "cartel", notice: begins, map: after });
  if (next.winner && !prev.winner) steps.push({ type: "victoria", player: next.winner, map: after });
  return steps.length ? steps : null;
}

/** País en el que pasa el paso, para llevar el mapa hasta ahí en pantallas chicas. */
export function focusOf(step: Step): string | null {
  if (step.type === "marcha") return step.to;
  if (step.type === "cartel") return step.notice.kind === "ataque" || step.notice.kind === "misil" ? step.notice.event.to : null;
  if (step.type === "dados" || step.type === "misil") return step.event.to;
  if (step.type === "colocar") return Object.keys(step.puts)[0] ?? null;
  return null;
}
