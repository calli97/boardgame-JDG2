import { useEffect, useRef, useState } from "react";
import { useAnimatedGame } from "@boardgames/react";
import { LazyMotion, domAnimation } from "motion/react";
import { continentCard, isSet, tradeValue } from "../logic/cards.ts";
import { acting, placedSoFar, toPlace, type Move } from "../logic/game.ts";
import { areNeighbors, CONTINENTS, CONTINENT_IDS, COUNTRIES, countriesOf } from "../logic/map.ts";
import { COMMON_GOAL } from "../logic/objectives.ts";
import { armiesAt, holdsContinent, isAt, isBlocked, missilesAt, movable, movableMissiles, openCountries, ownedBy, presentIn, soleOwner, type View } from "../logic/state.ts";
import { missileReach } from "../logic/pacts.ts";
import { Banner } from "./Banner.tsx";
import { THROW, VERDICT } from "./BattleDice.tsx";
import { Board } from "./Board.tsx";
import { CardFace } from "./Card.tsx";
import { DrawCard, ShowCard, TradeCards } from "./CardScenes.tsx";
import { CONTINENT_COLORS, PLAYER_COLORS } from "./colors.ts";
import { Controls, EMPTY, targetsAt, type Selection } from "./Controls.tsx";
import { DiceScene } from "./DiceScene.tsx";
import { focusOf, planEffect, type Effect } from "./effects.ts";
import { HEIGHT, SHAPES, WIDTH } from "./map.ts";
import { DropTroops, Landing, March, MissileFlight } from "./MapMoves.tsx";
import { ObjectiveCard } from "./Objective.tsx";
import { Pacts, Requests, withNames } from "./Pacts.tsx";
import { SituationDeck, SituationScene, SituationSign } from "./Situation.tsx";
import { play, startSound } from "./sound/audio.ts";
import { cuesOf, placingCues } from "./sound/cues.ts";
import { SoundButtons } from "./sound/SoundButtons.tsx";
import { Victory } from "./Victory.tsx";

export function App() {
  // Una jugada puede encadenar dados, marcha y tarjetas: más margen que los 6 s de siempre.
  const g = useAnimatedGame<View, Move, Effect>(planEffect, { timeoutMs: 15000 });
  return (
    <LazyMotion features={domAnimation} strict>
      {g.ready && g.view ? <Game g={g} v={g.view} /> : <p className="pad">Cargando…</p>}
    </LazyMotion>
  );
}

const isPlacing = (v: View) => v.phase === "inicio" || v.phase === "refuerzos" || v.phase === "incorporar";
const isMoving = (v: View) => v.phase === "reagrupar" || v.phase === "aliado";

/** Países a los que se puede ir o atacar desde `from`. */
function targets(v: View, me: string, from: string, aiming: boolean): string[] {
  if (isMoving(v)) return COUNTRIES[from]!.borders.filter((b) => isAt(v, b, me) && !v.pacts.some((x) => x.kind === "zona" && x.country === b) && (v.phase !== "aliado" || b === v.allies[0]!.country));
  const near = aiming ? Object.keys(missileReach(v, me, from)) : armiesAt(v, from, me) >= 2 ? COUNTRIES[from]!.borders : [];
  return near.filter((b) => soleOwner(v, b) !== me && targetsAt(v, me, from, b, aiming).length > 0);
}
/** Países de los que se puede salir. */
function sources(v: View, me: string): string[] {
  return presentIn(v, me).filter((id) =>
    isMoving(v) ? (movable(v, id, me) > 0 || movableMissiles(v, id, me) > 0) && targets(v, me, id, false).length > 0
      : targets(v, me, id, false).length > 0 || (missilesAt(v, id, me) > 0 && targets(v, me, id, true).length > 0) || (armiesAt(v, id, me) >= 2 && targetsAt(v, me, id, id, false).length > 0 && v.condo[id] !== undefined));
}

function Game({ g, v }: { g: ReturnType<typeof useAnimatedGame<View, Move, Effect>>; v: View }) {
  const me = g.me;
  const colorOf = (p: string) => v.color[p]!;
  const nameOf = g.nameOf;
  const placing = isPlacing(v);

  // Lo elegido vale para un turno y una fase: al cambiar, se borra.
  const key = `${v.lap}/${v.turn}/${v.phase}/${v.phase === "inicio" ? v.initial : ""}`;
  const [stored, setStored] = useState({ key, sel: EMPTY });
  const raw = stored.key === key ? stored.sel : EMPTY;
  const set = (s: Partial<Selection>) => setStored({ key, sel: { ...raw, ...s } });
  // Contestar un pacto no es jugar: el mapa se toca solo cuando me toca a mí.
  const canPick = me !== null && v.phase !== "fin" && v.phase !== "dados" && acting(v) === me && !g.busy;
  // Colocando se toca rápido: no hace falta esperar la respuesta de cada ejército.
  const canPlace = placing && me !== null && acting(v) === me && g.animation === null;
  const left = toPlace(v) - placedSoFar(v);
  const picking = canPick && (v.phase === "atacar" || isMoving(v));
  // Después de un ataque o un movimiento lo elegido puede dejar de servir.
  const starts = picking ? sources(v, me) : [];
  const from = raw.from && starts.includes(raw.from) ? raw.from : null;
  // Si solo le quedan misiles para usar, apunta directamente.
  const aiming = v.phase === "atacar" && from !== null && missilesAt(v, from, me!) > 0 && (raw.aiming || armiesAt(v, from, me!) < 2);
  const ends = from ? targets(v, me!, from, aiming) : [];
  const sel: Selection = { ...raw, from, aiming, to: raw.to && ends.includes(raw.to) ? raw.to : null };
  const can = new Set(canPlace ? (left > 0 ? openCountries(v, me) : []) : [...starts, ...ends]);

  const pick = (id: string) => {
    if (placing) return void g.sendMove({ type: "colocar", country: id, n: Math.min(sel.step, left) });
    if (id === from) return set({ from: null, to: null, n: null, missiles: 0, aiming: false });
    // Tocar un vecino lo elige como destino; al reagrupar, tocarlo otra vez lo hace origen.
    if (ends.includes(id) && (id !== sel.to || !starts.includes(id))) return set({ from, to: id, n: null, missiles: 0 });
    if (starts.includes(id)) set({ from: id, to: null, n: null, missiles: 0, aiming: false });
  };

  // Pasos de la animación en curso.
  const anim = g.animation;
  const [progress, setProgress] = useState({ id: 0, i: 0 });
  const index = anim && progress.id === anim.id ? progress.i : 0;
  const step = anim ? anim.effect[index] : undefined;
  const onEnd = () => {
    if (!anim) return;
    if (index + 1 < anim.effect.length) setProgress({ id: anim.id, i: index + 1 });
    else anim.done();
  };
  const stepKey = anim ? `${anim.id}-${index}` : "";

  // En pantallas chicas el mapa se desplaza: llevarlo adonde pasa algo.
  const wrap = useRef<HTMLDivElement>(null);
  const landed = placing && !step ? v.events.find((e) => e.type === "colocar") : undefined;
  const focus = step ? focusOf(step) : landed && landed.player !== me ? landed.country : null;
  useEffect(() => {
    const el = wrap.current;
    if (!el || !focus || el.scrollWidth <= el.clientWidth) return;
    const [x, y] = SHAPES[focus]!.center;
    el.scrollTo({ left: (x / WIDTH) * el.scrollWidth - el.clientWidth / 2, top: (y / HEIGHT) * el.scrollHeight - el.clientHeight / 2, behavior: "smooth" });
  }, [focus, stepKey]);

  useEffect(startSound, []);
  useEffect(() => (step ? play(cuesOf(step, me)) : undefined), [stepKey]);
  // Lo que se coloca no pasa por los pasos: suena cuando cambia lo puesto.
  const puts = placing && !step ? JSON.stringify([key, v.placed, v.built]) : "";
  useEffect(() => {
    if (puts) play(placingCues(v.events));
  }, [puts]);

  const map = step?.map ?? v;
  const blocked = new Set(v.phase === "inicio" ? [] : v.order.flatMap((p) => presentIn(map, p).filter((id) => isBlocked(map, id, p))));
  const zones = new Set(v.pacts.flatMap((x) => (x.kind === "zona" ? [x.country] : [])));

  const notice = step?.type === "cartel" ? step.notice : null;
  // El cartel de un ataque marca los dos países en el mapa.
  const shown = notice?.kind === "ataque" || notice?.kind === "misil" ? notice.event : null;

  // La mesa de los dados sigue puesta entre una tirada y la otra.
  const diceStep = step?.type === "tirada" || step?.type === "dados" || step?.type === "ronda" ? step : null;
  const roll = !anim && v.phase === "dados" ? v.roll : !diceStep ? null : diceStep.type === "tirada" ? diceStep.event.roll : diceStep.roll;
  const diceSeconds = !diceStep ? null : diceStep.type === "tirada" ? THROW : diceStep.type === "dados" ? VERDICT : 2;

  return (
    <main>
      <ul className="players">
        {v.order.map((p) => (
          <li key={p} className={(v.turn === p && v.phase !== "fin" && v.roll?.kind !== "inicio" ? "turn" : "") + (v.out.includes(p) ? " out" : "")}>
            <span className="dot" style={{ background: PLAYER_COLORS[colorOf(p)] }} />
            <span className="who">{nameOf(p)}</span>
            {p === me && <span className="me">vos</span>}
            <span className="small" title="países · tarjetas · canjes">{v.out.includes(p) ? "eliminado" : `${ownedBy(v, p).length} países · ${v.cardCount[p]} tarj. · ${v.trades[p]} canjes`}</span>
          </li>
        ))}
      </ul>

      <div className="table">
        <div className="play">
          <div className="board">
            <SituationSign v={v} nameOf={nameOf} />
            <SoundButtons />
            <div className="map-frame">
              <div className="map-wrap" ref={wrap}>
                <Board map={map} colorOf={colorOf} nameOf={nameOf} can={can} from={shown?.from ?? sel.from} to={shown?.to ?? sel.to} puts={v.placed} blocked={blocked} zones={zones} onPick={pick}>
                  {Object.keys(v.placed).map((id) => <Landing key={`${id}-${v.placed[id]}`} id={id} n={landed?.country === id ? landed.n : 0} color={colorOf(v.turn)} />)}
                  {step?.type === "marcha" && <March key={stepKey} from={step.from} to={step.to} n={step.n} missiles={step.missiles} color={colorOf(step.player)} onEnd={onEnd} />}
                  {step?.type === "colocar" && <DropTroops key={stepKey} puts={step.puts} color={colorOf(step.player)} onEnd={onEnd} />}
                  {step?.type === "misil" && <MissileFlight key={stepKey} from={step.event.from} to={step.event.to} damage={step.event.damage} onEnd={onEnd} />}
                </Board>
              </div>
              {roll && (
                <DiceScene
                  roll={roll} throwing={diceStep?.type === "tirada" ? diceStep.event.player : null} result={diceStep?.type === "dados" ? diceStep.event : null} round={diceStep?.type === "ronda" ? diceStep : null}
                  me={me} playing={me !== null && !v.out.includes(me)} busy={g.busy} nameOf={nameOf} colorOf={colorOf}
                  onThrow={(player) => g.sendMove(player ? { type: "tirar", player } : { type: "tirar" })} seconds={diceSeconds} stepKey={stepKey} onEnd={onEnd}
                />
              )}
              {!anim && v.phase === "situacion" && <SituationDeck mine={v.turn === me} name={nameOf(v.turn)} busy={g.busy} onFlip={() => g.sendMove({ type: "darVuelta" })} />}
              {notice && <Banner key={stepKey} notice={notice} me={me} nameOf={nameOf} colorOf={colorOf} onEnd={onEnd} />}
              {step?.type === "situacion" && <SituationScene key={stepKey} card={step.event.card} onEnd={onEnd} />}
              {step?.type === "robar" && <DrawCard key={stepKey} event={step.event} name={nameOf(step.event.player)} mine={step.event.player === me} onEnd={onEnd} />}
              {step?.type === "usar" && <ShowCard key={stepKey} event={step.event} name={nameOf(step.event.player)} onEnd={onEnd} />}
              {step?.type === "canje" && <TradeCards key={stepKey} event={step.event} name={nameOf(step.event.player)} onEnd={onEnd} />}
              {step?.type === "victoria" && anim?.next.reveal && (
                <Victory key={stepKey} name={nameOf(step.player)} color={colorOf(step.player)} objectives={anim.next.reveal[step.player]!} common={anim.next.winBy === "comun"} onEnd={onEnd} />
              )}
            </div>
          </div>
          <section className="controls" aria-live="polite">
            {step?.type === "victoria" ? <p className="hint">Terminó la partida: ganó {nameOf(step.player)}.</p> : <><Requests g={g} v={v} /><Controls g={g} v={v} sel={sel} set={set} /></>}
            {g.lastError && <p className="error">{g.lastError.message}</p>}
          </section>
        </div>

        <aside>
          <Objectives g={g} v={v} />
          {v.me && <Hand g={g} v={v} me={me!} trading={canPick && v.phase === "incorporar" && !v.traded} />}
          <Pacts g={g} v={v} />
          <section>
            <h2>Continentes</h2>
            <ul className="continents">
              {CONTINENT_IDS.map((k) => {
                const all = countriesOf(k);
                const holder = v.order.find((p) => holdsContinent(v, p, k));
                return (
                  <li key={k}>
                    <span className="bar" style={{ background: CONTINENT_COLORS[k] }} />
                    <span className="who">{CONTINENTS[k].name} <b>+{CONTINENTS[k].bonus}</b></span>
                    <span className="small">{holder ? nameOf(holder) : me ? `${all.filter((id) => soleOwner(v, id) === me).length}/${all.length}` : all.length}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section>
            <h2>Últimas jugadas</h2>
            <ol className="log">{v.log.slice(-10).reverse().map((l, i) => <li key={v.log.length - i + l}>{withNames(l, nameOf)}</li>)}</ol>
          </section>
        </aside>
      </div>
    </main>
  );
}

type GameProps = Parameters<typeof Game>[0];

function Objectives({ g, v }: GameProps) {
  const [show, setShow] = useState(true);
  if (v.reveal)
    return (
      <section>
        <h2>Objetivos</h2>
        {v.order.flatMap((p) => v.reveal![p]!.map((o) => <ObjectiveCard key={p + o.text} o={o} owner={g.nameOf(p) + (p === v.winner ? " 🏆" : "")} />))}
      </section>
    );
  if (!v.me) return null;
  const { objectives } = v.me;
  return (
    <section>
      <h2>{objectives.length > 1 ? "Tus objetivos (los dos juntos)" : "Tu objetivo"} <button className="link" onClick={() => setShow(!show)}>{show ? "ocultar" : "ver"}</button></h2>
      {show && objectives.map((o) => <ObjectiveCard key={o.text} o={o} />)}
      <p className="small">O el común: ocupar {COMMON_GOAL} países (tenés {ownedBy(v, g.me!).length}).</p>
    </section>
  );
}

function Hand({ g, v, me, trading }: GameProps & { me: string; trading: boolean }) {
  const hand = v.me!.hand;
  const cards = [...v.continents[me]!.map((k) => ({ id: continentCard(k), used: false })), ...hand];
  const [chosen, setChosen] = useState<string[]>([]);
  const picks = chosen.filter((c) => cards.some((h) => h.id === c));
  return (
    <section>
      <h2>Tus tarjetas ({hand.length})</h2>
      {cards.length === 0 && <p className="small">Conquistá al menos {v.trades[me]! >= 3 ? "dos países" : "un país"} en tu turno para levantar una.</p>}
      <div className="hand">
        {cards.map((c) => (
          <button
            key={c.id} className={"card" + (picks.includes(c.id) ? " on" : "")} disabled={!trading} aria-pressed={picks.includes(c.id)}
            onClick={() => setChosen(picks.includes(c.id) ? picks.filter((x) => x !== c.id) : [...picks, c.id].slice(-3))}
          >
            <CardFace id={c.id} used={c.used} />
          </button>
        ))}
      </div>
      {trading && cards.length > 0 && (
        <button disabled={!isSet(picks)} onClick={() => g.sendMove({ type: "canjear", cards: picks })}>
          {isSet(picks) ? `Canjear por ${tradeValue(v.trades[me]! + 1)}` : "Elegí 3 figuras iguales o distintas"}
        </button>
      )}
    </section>
  );
}
