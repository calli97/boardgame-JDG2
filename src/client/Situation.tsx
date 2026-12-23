// La tarjeta de situación de la vuelta: el mazo que se da vuelta, la escena
// grande, y el cartel que queda fijo arriba del mapa con su explicación.
import { useEffect, useRef, useState } from "react";
import * as m from "motion/react-m";
import { restColor, situationKind, SITUATIONS, type SituationKind } from "../logic/cards.ts";
import type { View } from "../logic/state.ts";
import { CardBack } from "./Card.tsx";
import { PLAYER_COLORS } from "./colors.ts";

const ICONS: Record<SituationKind, string> = { clasico: "⚔️", nieve: "❄️", viento: "🌬️", crisis: "📉", refuerzos: "🪖", abiertas: "🌐", cerradas: "🧱", descanso: "💤" };
const DURATION = 4;

/** Lo que cambia en la práctica, para quien toca el cartel. */
const DETAILS: Record<SituationKind, string> = {
  clasico: "No cambia nada: se ataca, se defiende y se levantan tarjetas como siempre.",
  nieve: "En cada ataque el defensor suma un dado: con 3 ejércitos o más tira 4. El atacante tira los de siempre.",
  viento: "En cada ataque el atacante suma un dado, hasta 4. El defensor tira los de siempre.",
  crisis: "Al empezar la vuelta tiraron todos un dado. Quien sacó el más bajo puede atacar, pero no levanta tarjeta aunque conquiste. Si empataron, vale para todos los empatados.",
  refuerzos: "Antes de los ataques, cada uno pone por turno la mitad de sus países en ejércitos. Después la vuelta sigue como siempre: incorporan todos y empiezan los ataques.",
  abiertas: "Los ataques y los misiles tienen que cruzar a otro continente. Dentro del mismo no se puede.",
  cerradas: "Los ataques y los misiles tienen que quedar en el mismo continente. No se puede cruzar a otro.",
  descanso: "Ese ejército incorpora con los demás, pero no tiene turno de ataque. A él sí lo pueden atacar.",
};

const Name = ({ card }: { card: string }) => {
  const color = restColor(card);
  return <>{SITUATIONS[situationKind(card)].name}{color && <> <i className="dot" style={{ background: PLAYER_COLORS[color] }} /> {color}</>}</>;
};

/** Cartel fijo y chico. Al tocarlo explica qué implica. */
export function SituationSign({ v, nameOf }: { v: View; nameOf: (p: string) => string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!v.situation) return <p className="sign empty">{v.lap ? `Vuelta ${v.lap} · falta dar vuelta la tarjeta de situación` : "Preparación"}</p>;
  const kind = situationKind(v.situation);
  return (
    <div className={"sign " + kind} ref={box}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="small">Vuelta {v.lap}</span> <span aria-hidden="true">{ICONS[kind]}</span> <b><Name card={v.situation} /></b> <span className="sign-more" aria-hidden="true">?</span>
      </button>
      {open && (
        <div className="sign-pop" role="note">
          <b>{SITUATIONS[kind].text}</b>
          <p>{DETAILS[kind]}</p>
          {v.crisis.length > 0 && <p>En esta vuelta no levanta{v.crisis.length > 1 ? "n" : ""} tarjeta: <b>{v.crisis.map(nameOf).join(", ")}</b>.</p>}
        </div>
      )}
    </div>
  );
}

const Deck = () => <>{[2, 1, 0].map((i) => <div key={i} className="card-pos" style={{ transform: `translate(${-i * 3}px, ${i * 3}px)` }}><CardBack /></div>)}</>;

/** Falta dar vuelta la tarjeta: lo hace quien abre la vuelta. */
export function SituationDeck({ mine, name, busy, onFlip }: { mine: boolean; name: string; busy: boolean; onFlip: () => void }) {
  return (
    <m.div className="scene cards-scene" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
      <button className="situation-deck" disabled={!mine || busy} aria-label="Dar vuelta la tarjeta de situación" onClick={onFlip}><Deck /></button>
      <div className="scene-action">
        {mine ? <button className="throw" disabled={busy} onClick={onFlip}>🃏 Dar vuelta la tarjeta</button> : <p className="scene-head">{name} da vuelta la tarjeta de situación</p>}
      </div>
    </m.div>
  );
}

/** Reparte los dibujitos de 0 a 1 sin azar: siempre caen igual. */
const spread = (i: number, k: number) => (i * k) % 1;

/** La tarjeta se da vuelta en grande y su dibujo llena la mesa. */
export function SituationScene({ card, onEnd }: { card: string; onEnd: () => void }) {
  const kind = situationKind(card);
  const wind = kind === "viento";
  return (
    <m.div className="scene cards-scene" initial={{ opacity: 1 }} animate={{ opacity: [1, 1, 0] }} transition={{ duration: DURATION, times: [0, 0.94, 1] }} onAnimationComplete={onEnd}>
      <div className="confetti" aria-hidden="true">
        {Array.from({ length: 26 }, (_, i) => (
          <m.span
            key={i} className="situation-bit" style={wind ? { top: `${spread(i, 0.618) * 95}%` } : { left: `${spread(i, 0.618) * 100}%` }}
            initial={wind ? { left: "-10%" } : { top: "-12%", rotate: 0 }} animate={wind ? { left: "108%" } : { top: "108%", rotate: spread(i, 0.37) * 240 - 120 }}
            transition={{ delay: 0.6 + spread(i, 0.271) * 1.4, duration: 1.5 + spread(i, 0.443) * 0.9, ease: "linear" }}
          >
            {ICONS[kind]}
          </m.span>
        ))}
      </div>
      <m.div className="situation-flip" initial={{ rotateY: 0, scale: 0.55 }} animate={{ rotateY: 180, scale: [0.55, 0.7, 1.06, 1] }} transition={{ duration: 0.9, ease: "easeInOut" }}>
        <div className="flip-side situation-back"><CardBack /></div>
        <div className={"flip-side flip-front situation-big " + kind}>
          <m.span className="situation-icon" aria-hidden="true" animate={{ scale: [1, 1, 1.35, 1], rotate: [0, 0, -8, 0] }} transition={{ duration: 1.7, times: [0, 0.5, 0.75, 1] }}>{ICONS[kind]}</m.span>
          <b><Name card={card} /></b>
          <p>{SITUATIONS[kind].text}</p>
        </div>
      </m.div>
    </m.div>
  );
}
