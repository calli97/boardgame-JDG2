// El panel de abajo: qué puede hacer el que juega en cada fase.
import type { UseAnimatedGame } from "@boardgames/react";
import { CONTINENTS, CONTINENT_IDS, COUNTRIES } from "../logic/map.ts";
import { acting, cardError, conquests, conquestsNeeded, drawStatus, dueAssault, placedSoFar, toPlace, type Move } from "../logic/game.ts";
import { attackError, missileDamage, missileError, missileReach } from "../logic/pacts.ts";
import {
  armiesAt, attackDice, CARD_BONUS, defenseDice, enemiesAt, HAND_LIMIT, isResting, kindOf, MISSILE_COST, missilesAt, movable, movableMissiles, openCountries, presentIn, type View,
} from "../logic/state.ts";
import type { Effect } from "./effects.ts";

const name = (id: string) => COUNTRIES[id]!.name;
const armies = (n: number) => (n === 1 ? "1 ejército" : `${n} ejércitos`);
const missilesText = (n: number) => (n === 1 ? "1 misil" : `${n} misiles`);

export interface Selection {
  from: string | null;
  to: string | null;
  /** Ejércitos por toque al colocar. */
  step: number;
  /** Cuántos mover (null = el máximo) y cuántos misiles. */
  n: number | null;
  missiles: number;
  /** Apuntando con un misil. */
  aiming: boolean;
}
export const EMPTY: Selection = { from: null, to: null, step: 1, n: null, missiles: 0, aiming: false };

/** A quién se puede atacar en ese país (o con un misil). */
export const targetsAt = (v: View, me: string, from: string, to: string, missile: boolean): string[] =>
  enemiesAt(v, to, me).filter((q) => !(missile ? missileError(v, me, from, to, q) : attackError(v, me, from, to, q)));

function Stepper({ value, min, max, label, onChange }: { value: number; min: number; max: number; label: string; onChange: (n: number) => void }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button className="soft" aria-label={`menos ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <output>{value}</output>
      <button className="soft" aria-label={`más ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      <span className="small">{label}</span>
    </span>
  );
}

interface Props {
  g: UseAnimatedGame<View, Move, Effect>;
  v: View;
  sel: Selection;
  set: (s: Partial<Selection>) => void;
}

const WAITING: Partial<Record<View["phase"], string>> = { ocupar: "decide cuántos ejércitos pasan", situacion: "da vuelta la tarjeta de situación", aliado: "reagrupa hacia el condominio" };

const INCOME_NOTE = "Primero incorporan todos, uno por uno. Después empiezan los ataques.";

export function Controls({ g, v, sel, set }: Props) {
  const send = (move: Move) => g.sendMove(move);
  if (v.phase === "fin") return <p className="hint">Terminó la partida: ganó {g.nameOf(v.winner!)}.</p>;
  // Mientras se ve la tirada, el pedido ya está cumplido.
  if (g.animation && (v.phase === "dados" || v.phase === "situacion")) return null;
  if (v.phase === "dados") return <Dice g={g} v={v} />;
  const now = acting(v);
  if (now !== g.me && (v.phase === "inicio" || v.phase === "refuerzos" || v.phase === "incorporar")) return <Placing g={g} v={v} />;
  if (now !== g.me) return <p>{WAITING[v.phase] ? <><b>{g.nameOf(now)}</b> {WAITING[v.phase]}</> : <>Juega <b>{g.nameOf(now)}</b></>}{g.me ? "" : " · estás mirando"}</p>;
  const me = now;

  switch (v.phase) {
    case "inicio":
    case "refuerzos":
    case "incorporar":
      return <Placement g={g} v={v} me={me} sel={sel} set={set} />;

    case "atacar":
      return <Attack g={g} v={v} me={me} sel={sel} set={set} />;

    case "reagrupar":
    case "aliado": {
      const { from, to } = sel;
      const max = from ? movable(v, from, me) : 0;
      const maxMissiles = from ? movableMissiles(v, from, me) : 0;
      const n = Math.min(sel.n ?? max, max);
      const missiles = Math.min(sel.missiles, maxMissiles);
      return (
        <>
          {from && to ? (
            <div className="row">
              <span>{name(from)} → {name(to)}</span>
              {max > 0 && <Stepper label="ejércitos" value={n} min={0} max={max} onChange={(x) => set({ n: x })} />}
              {maxMissiles > 0 && <Stepper label="misiles" value={missiles} min={0} max={maxMissiles} onChange={(x) => set({ missiles: x })} />}
              <button disabled={g.busy || n + missiles === 0} onClick={() => send({ type: "reagrupar", from, to, n, missiles })}>Mover</button>
            </div>
          ) : (
            <p className="hint">
              {from ? `¿A qué país vecino tuyo pasan desde ${name(from)}?`
                : v.phase === "aliado" ? `Podés pasar ejércitos a ${name(v.allies[0]!.country)}, el condominio nuevo.` : "Reagrupá: tocá el país del que salen los ejércitos. Los que muevas no se pueden volver a mover en este turno."}
            </p>
          )}
          <div className="row"><EndButton g={g} v={v} me={me} main /></div>
        </>
      );
    }

    case "ocupar": {
      const { to, from, min, max } = v.pending[0]!;
      const shared = v.condo[to] !== undefined;
      return (
        <>
          <p className="hint">
            {min === 0 ? `Echaste a uno de los dueños de ${name(to)}. ¿Entrás a compartirlo con ${g.nameOf(v.owner[to]!)}?` : `¡Conquistaste ${name(to)}${shared ? " con tu aliado" : ""}! ¿Cuántos ejércitos pasan desde ${name(from)}?`}
          </p>
          <div className="row">
            {Array.from({ length: max - min + 1 }, (_, i) => i + min).map((k) => (
              <button key={k} className={k === max ? "" : "soft"} disabled={g.busy} onClick={() => send({ type: "ocupar", n: k })}>{k === 0 ? "No entrar" : k}</button>
            ))}
          </div>
        </>
      );
    }

    case "situacion":
      return <p className="hint">Empieza la vuelta {v.lap}: te toca dar vuelta la tarjeta de situación.</p>;

    case "tarjeta": {
      const { drawn, hand } = v.me!;
      const ready = hand.filter((c) => !cardError(v, me, c));
      return (
        <>
          <p className="hint">{drawn ? `Sacaste ${name(drawn)}. ` : ""}{ready.length ? "Podés sumar ejércitos en países de tus tarjetas:" : "No tenés tarjetas de países tuyos para usar."}</p>
          <div className="row">
            {ready.map((c) => <button key={c.id} disabled={g.busy} onClick={() => send({ type: "usar", card: c.id })}>+{CARD_BONUS} en {name(c.id)}</button>)}
            <button className={ready.length ? "soft" : ""} disabled={g.busy} onClick={() => send({ type: "terminar" })}>Terminar turno</button>
          </div>
        </>
      );
    }
  }
}

/** Hay dados por tirar: el botón está en la mesa, arriba del mapa. */
function Dice({ g, v }: Pick<Props, "g" | "v">) {
  const { kind } = v.roll!;
  const waiting = v.roll!.waiting.filter((p) => !v.out.includes(p));
  const mine = g.me !== null && waiting.includes(g.me);
  const a = v.assault;
  return (
    <>
      <p className={mine ? "hint" : ""}>
        {mine ? "Te toca tirar los dados." : `Falta que tire${waiting.length > 1 ? "n" : ""}: ${waiting.map(g.nameOf).join(", ")}.`}
        {kind === "crisis" && " El más bajo no levanta tarjeta en esta vuelta."}
      </p>
      {a && a.optional && a.next === g.me && v.roll!.waiting.length === 2 && <div className="row"><button className="soft" disabled={g.busy} onClick={() => g.sendMove({ type: "retirarse" })}>Dejar de atacar</button></div>}
    </>
  );
}

/** Otro está colocando: cuántos le quedan y cuál fue el último. */
function Placing({ g, v }: Pick<Props, "g" | "v">) {
  const last = v.events.find((e) => e.type === "colocar" || e.type === "armar");
  const did = !last ? "" : last.type === "armar" ? (last.n > 0 ? `armó un misil en ${name(last.country)}` : `desarmó un misil en ${name(last.country)}`) : last.n > 0 ? `puso ${last.n} en ${name(last.country)}` : `sacó ${-last.n} de ${name(last.country)}`;
  return (
    <>
      <p><b>{g.nameOf(v.turn)}</b> está poniendo ejércitos: le quedan {toPlace(v) - placedSoFar(v)} de {toPlace(v)}{g.me ? "" : " · estás mirando"}</p>
      {did && <p className="small">Recién {did}.</p>}
      {v.phase === "incorporar" && v.incomeLap === v.lap && <p className="small">{INCOME_NOTE}</p>}
    </>
  );
}

function Placement({ g, v, me, sel, set }: Props & { me: string }) {
  const total = toPlace(v);
  const left = total - placedSoFar(v);
  const placed = Object.keys(v.placed);
  const built = Object.keys(v.built);
  const canBuild = presentIn(v, me).filter((id) => armiesAt(v, id, me) > MISSILE_COST);
  const waiting = g.animation !== null;
  const put = (country: string, n: number) => g.sendMove({ type: "colocar", country, n });
  return (
    <>
      <p className="hint">
        {v.phase === "refuerzos" ? "Refuerzos extras: " : ""}
        {!total ? (openCountries(v, me).length ? "No tenés ejércitos para poner." : "Todos tus países están cerrados: no podés poner ejércitos.")
          : left ? `Tocá tus países para poner ${armies(total)} · quedan ${left}` : "Pusiste todos. Si está bien, tocá Listo."}
      </p>
      {CONTINENT_IDS.filter((k) => v.bonus[k]).map((k) => <p key={k} className="small">{v.bonus[k]} van en {CONTINENTS[k].name}, por tener el continente completo.</p>)}
      {v.phase === "incorporar" && !v.traded && v.me!.hand.length >= HAND_LIMIT && <p className="small">Tenés {v.me!.hand.length} tarjetas: si no canjeás, no levantás otra.</p>}
      {v.phase === "incorporar" && v.incomeLap === v.lap && <p className="small">{INCOME_NOTE}</p>}
      {isResting(v, me) && v.phase === "incorporar" && <p className="small">Estás en descanso: ponés ejércitos, pero en esta vuelta no atacás.</p>}
      {placed.length + built.length > 0 && (
        <div className="chips">
          {placed.map((id) => <button key={id} className="chip" disabled={waiting} aria-label={`sacar uno de ${name(id)}`} onClick={() => put(id, -1)}>{name(id)} +{v.placed[id]} ✕</button>)}
          {built.map((id) => <button key={"m" + id} className="chip missile" disabled={waiting} aria-label={`desarmar un misil de ${name(id)}`} onClick={() => g.sendMove({ type: "armar", country: id, n: -1 })}>🚀 {name(id)} ×{v.built[id]} ✕</button>)}
        </div>
      )}
      <div className="row">
        <button disabled={g.busy || left > 0} onClick={() => g.sendMove({ type: "listo" })}>Listo</button>
        {total > 0 && <button className="soft" aria-pressed={sel.step === 5} onClick={() => set({ step: sel.step === 1 ? 5 : 1 })}>De a {sel.step}</button>}
        {canBuild.length > 0 && (
          <label className="small">
            Armar un misil (cuesta {MISSILE_COST}){" "}
            <select value="" disabled={g.busy} onChange={(e) => e.target.value && g.sendMove({ type: "armar", country: e.target.value, n: 1 })}>
              <option value="">elegí el país</option>
              {canBuild.map((id) => <option key={id} value={id}>{name(id)} ({armiesAt(v, id, me)})</option>)}
            </select>
          </label>
        )}
      </div>
    </>
  );
}

function Attack({ g, v, me, sel, set }: Props & { me: string }) {
  const { from, to, aiming } = sel;
  const kind = kindOf(v);
  const due = dueAssault(v, me);
  const stock = from ? missilesAt(v, from, me) : 0;
  const inside = from && v.condo[from] && armiesAt(v, from, me) >= 2 ? targetsAt(v, me, from, from, false)[0] : undefined;
  const which = (q: string) => (to && enemiesAt(v, to, me).length > 1 ? ` (${g.nameOf(q)})` : "");
  return (
    <>
      {due && (
        <div className="row">
          <button className="attack" disabled={g.busy} onClick={() => g.sendMove({ type: "asaltar", pact: due.id })}>⚔⚔ Atacar {name(due.target)} con {g.nameOf(due.a === me ? due.b : due.a)}</button>
          <span className="small">Lo pactaron para este turno: hay que hacerlo antes de terminar.</span>
        </div>
      )}
      {from && to ? (
        <div className="row">
          {targetsAt(v, me, from, to, aiming).map((q) =>
            aiming ? (
              <button key={q} className="attack" disabled={g.busy} onClick={() => g.sendMove({ type: "misil", from, to, target: q })}>
                🚀 Tirar a {name(to)}{which(q)}: destruye {missileDamage(v, to, q, missileReach(v, me, from)[to]!)}
              </button>
            ) : (
              <span key={q} className="row">
                <button className="attack" disabled={g.busy} onClick={() => g.sendMove({ type: "atacar", from, to, target: q })}>⚔ Atacar {name(to)}{which(q)} desde {name(from)}</button>
                <span className="small">{attackDice(armiesAt(v, from, me), armiesAt(v, to, q), kind)} contra {defenseDice(armiesAt(v, to, q), kind)} dados</span>
              </span>
            ),
          )}
        </div>
      ) : (
        <p className="hint">
          {!from ? "Atacá: tocá un país tuyo con 2 ejércitos o más, o con misiles."
            : aiming ? "Tocá el blanco del misil: hasta 3 fronteras y con 2 ejércitos o más." : `¿A quién ataca ${name(from)}? Tocá un país vecino.`}
        </p>
      )}
      <div className="row">
        {from && stock > 0 && <button className="soft" aria-pressed={aiming} onClick={() => set({ aiming: !aiming, to: null })}>{aiming ? "Atacar con dados" : `Usar misil (${missilesText(stock)})`}</button>}
        {from && inside && <button className="attack" disabled={g.busy} onClick={() => g.sendMove({ type: "atacar", from, to: from, target: inside })}>⚔ Echar a {g.nameOf(inside)} desde adentro</button>}
        <button className="soft" disabled={g.busy || !!due} onClick={() => g.sendMove({ type: "finAtaque" })}>Pasar a reagrupar</button>
        <EndButton g={g} v={v} me={me} disabled={!!due} />
      </div>
    </>
  );
}

const NO_CARD = { crisis: "sin tarjeta, por la crisis", multa: "sin tarjeta, por la zona internacional", limite: `sin tarjeta: ya tenés ${HAND_LIMIT}` };

function EndButton({ g, v, me, main = false, disabled = false }: Pick<Props, "g" | "v"> & { me: string; main?: boolean; disabled?: boolean }) {
  const status = v.phase === "aliado" ? "faltan" : drawStatus(v, me, v.me!.hand.length);
  const won = conquests(v);
  return (
    <>
      <button className={main ? "" : "soft"} disabled={g.busy || disabled} onClick={() => g.sendMove({ type: "terminar" })}>{status === "si" ? "Levantar tarjeta y terminar" : "Terminar turno"}</button>
      {status !== "si" && status !== "faltan" && <span className="small">{NO_CARD[status]}</span>}
      {status === "faltan" && won > 0 && <span className="small">Conquistaste {won} de {conquestsNeeded(v, me)} para levantar tarjeta.</span>}
    </>
  );
}
