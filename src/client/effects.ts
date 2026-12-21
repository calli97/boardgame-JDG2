// Qué animar en cada jugada. Una jugada puede tener varios pasos (los dados y
// después la tropa que entra), y cada paso dice cómo se ve el mapa mientras dura.
import { CARD_BONUS, type Forces, type GameEvent, type View } from "../logic/state.ts";

type Of<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;
export type Step = { map: Forces } & (
  | { type: "dados"; event: Of<"ataque"> }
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

export function planEffect(prev: View, next: View): Effect | null {
  const after = forces(next);
  // Cómo se ve el mapa hasta acá: cada suceso le suma lo suyo.
  let now = forces(prev);
  const steps: Step[] = [];
  for (const e of next.events) {
    switch (e.type) {
      case "ataque":
        steps.push({ type: "dados", event: e, map: now });
        now = withCountry(now, e.from, next);
        if (e.enters) {
          // El país queda vacío hasta que entra la primera tropa.
          steps.push({ type: "marcha", player: e.player, from: e.from, to: e.to, n: e.enters, missiles: 0, map: empty(now, e.to) });
          const { [e.to]: _, ...condo } = now.condo;
          now = { ...now, owner: { ...now.owner, [e.to]: e.player }, armies: { ...now.armies, [e.to]: e.enters }, condo };
        } else now = withCountry(now, e.to, next);
        break;
      case "misil":
        steps.push({ type: "misil", event: e, map: withCountry(now, e.from, next) });
        now = after;
        break;
      case "mover":
        now = withCountry(now, e.from, next);
        steps.push({ type: "marcha", player: e.player, from: e.from, to: e.to, n: e.n, missiles: e.missiles, map: now });
        now = withCountry(now, e.to, next);
        break;
      case "colocar":
        if (Object.keys(e.puts).length) steps.push({ type: "colocar", player: e.player, puts: e.puts, map: now });
        now = after;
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
  if (next.winner && !prev.winner) steps.push({ type: "victoria", player: next.winner, map: after });
  return steps.length ? steps : null;
}

/** País en el que pasa el paso, para llevar el mapa hasta ahí en pantallas chicas. */
export function focusOf(step: Step): string | null {
  if (step.type === "marcha") return step.to;
  if (step.type === "dados" || step.type === "misil") return step.event.to;
  if (step.type === "colocar") return Object.keys(step.puts)[0] ?? null;
  return null;
}
