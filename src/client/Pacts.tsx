// Pactos: los que hay (son públicos), las propuestas y el formulario para armar uno.
import { useState } from "react";
import type { UseAnimatedGame } from "@boardgames/react";
import type { Move } from "../logic/game.ts";
import { CONTINENTS, CONTINENT_IDS, COUNTRIES, COUNTRY_IDS, type ContinentId } from "../logic/map.ts";
import { offerError, pactText, type Offer } from "../logic/pacts.ts";
import { isAlive, isAt, occupants, ownedBy, type View } from "../logic/state.ts";
import type { Effect } from "./effects.ts";

type Game = UseAnimatedGame<View, Move, Effect>;
const name = (id: string) => COUNTRIES[id]!.name;
const byName = (ids: string[]) => ids.slice().sort((a, b) => name(a).localeCompare(name(b), "es"));
/** Cambia `{p1}` por el nombre. */
export const withNames = (line: string, nameOf: (p: string) => string) => line.replace(/\{([^}]+)\}/g, (_, p: string) => nameOf(p));

/** Lo que me propusieron: va arriba de los controles, aunque no sea mi turno. */
export function Requests({ g, v }: { g: Game; v: View }) {
  const mine = v.proposals.filter((x) => x.to === g.me);
  return mine.map((x) => (
    <div key={x.id} className="request">
      <p>
        {x.kind === "pacto" ? <><b>{g.nameOf(x.from)}</b> te propone: {withNames(pactText(x.terms), g.nameOf)}.</> : <><b>{g.nameOf(x.from)}</b> no tomó la zona internacional y pagó la multa. ¿La mantenés?</>}
      </p>
      <div className="row">
        <button disabled={g.busy} onClick={() => g.sendMove({ type: "responder", id: x.id, accept: true })}>{x.kind === "pacto" ? "Aceptar" : "Mantener"}</button>
        <button className="soft" disabled={g.busy} onClick={() => g.sendMove({ type: "responder", id: x.id, accept: false })}>{x.kind === "pacto" ? "Rechazar" : "Terminar la zona"}</button>
      </div>
    </div>
  ));
}

export function Pacts({ g, v }: { g: Game; v: View }) {
  const [open, setOpen] = useState(false);
  const canDeal = g.me !== null && v.turn === g.me && ["incorporar", "atacar", "reagrupar", "tarjeta"].includes(v.phase);
  const peaces = Object.keys(v.condo).filter((id) => v.condo[id]!.peace);
  const breaking = (by: string | null) => by && <span className="small"> · {g.nameOf(by)} lo rompió: vale hasta el próximo turno del otro</span>;
  const rows = v.pacts.map((x) => ({
    key: String(x.id), who: [x.a, x.b], text: withNames(pactText(x), g.nameOf), by: x.breakBy, id: x.id as number | string,
    breakable: x.kind !== "tregua" && x.kind !== "agresion",
  })).concat(peaces.map((id) => ({ key: id, who: occupants(v, id), text: `Condominio en ${name(id)}`, by: v.condo[id]!.breakBy, id, breakable: true })));
  const sent = v.proposals.filter((x) => x.kind === "pacto");
  return (
    <section>
      <h2>Pactos {canDeal && <button className="link" onClick={() => setOpen(!open)}>{open ? "cerrar" : "proponer"}</button>}</h2>
      {open && canDeal && <PactForm g={g} v={v} me={g.me!} onSent={() => setOpen(false)} />}
      {rows.length === 0 && sent.length === 0 && <p className="small">Todavía no hay. Se proponen en tu turno y los ven todos.</p>}
      <ul className="pacts">
        {rows.map((r) => (
          <li key={r.key}>
            <span><b>{r.who.map(g.nameOf).join(" y ")}</b>: {r.text}{breaking(r.by)}</span>
            {canDeal && r.breakable && !r.by && r.who.includes(g.me!) && <button className="soft tiny" disabled={g.busy} onClick={() => g.sendMove({ type: "romper", pact: r.id })}>Romper</button>}
          </li>
        ))}
        {sent.map((x) => x.kind === "pacto" && <li key={"s" + x.id} className="small"><span>{g.nameOf(x.from)} espera a {g.nameOf(x.to)}: {withNames(pactText(x.terms), g.nameOf)}</span></li>)}
      </ul>
    </section>
  );
}

const KINDS: Record<Offer["kind"], string> = {
  paises: "No agresión entre dos países", continente: "No agresión en un continente", fronteras: "No agresión entre dos continentes",
  mundial: "No agresión en todo el mapa", zona: "Zona internacional", agresion: "Atacar juntos a un tercero",
};

function Pick({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label>
      <span className="small">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">elegí</option>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>
  );
}

function PactForm({ g, v, me, onSent }: { g: Game; v: View; me: string; onSent: () => void }) {
  const [to, setTo] = useState("");
  const [kind, setKind] = useState<Offer["kind"]>("paises");
  const [f, setF] = useState<Record<string, string>>({});
  const field = (k: string) => (value: string) => setF({ ...f, [k]: value });
  const val = (k: string) => f[k] ?? "";
  const rivals = v.order.filter((p) => p !== me && isAlive(v, p));
  const rival = rivals.includes(to) ? to : "";

  const countries = (ids: string[]) => byName(ids).map((id): [string, string] => [id, name(id)]);
  const continents = CONTINENT_IDS.map((k): [string, string] => [k, CONTINENTS[k].name]);
  const ok = (t: Offer) => offerError(v, me, rival, t) === null;
  const near = (target: string, p: string) => (target ? COUNTRIES[target]!.borders.filter((b) => isAt(v, b, p)) : []);

  let terms: Offer | null = null;
  let fields = null;
  let none = "";
  if (rival) {
    if (kind === "mundial") terms = { kind };
    if (kind === "continente") {
      if (val("k1")) terms = { kind, continent: val("k1") as ContinentId };
      fields = <Pick label="Continente" value={val("k1")} options={continents} onChange={field("k1")} />;
    }
    if (kind === "fronteras") {
      if (val("k1") && val("k2")) terms = { kind, continents: [val("k1") as ContinentId, val("k2") as ContinentId] };
      fields = <><Pick label="Entre" value={val("k1")} options={continents} onChange={field("k1")} /><Pick label="y" value={val("k2")} options={continents} onChange={field("k2")} /></>;
    }
    if (kind === "paises") {
      const mine = val("mine");
      if (mine && val("theirs")) terms = { kind, from: mine, to: val("theirs") };
      const theirs = mine ? ownedBy(v, rival).filter((x) => ok({ kind, from: mine, to: x })) : [];
      fields = <><Pick label="País tuyo" value={mine} options={countries(ownedBy(v, me))} onChange={field("mine")} /><Pick label={`País de ${g.nameOf(rival)}`} value={val("theirs")} options={countries(theirs)} onChange={field("theirs")} /></>;
    }
    if (kind === "zona") {
      const zones = COUNTRY_IDS.filter((country) => ok({ kind, country }));
      if (val("zone")) terms = { kind, country: val("zone") };
      if (zones.length) fields = <Pick label="País" value={val("zone")} options={countries(zones)} onChange={field("zone")} />;
      else none = "Hace falta que los dos tengan 3 canjes, y un país de uno de ustedes con 1 ejército que limite con los dos.";
    }
    if (kind === "agresion") {
      const target = val("target");
      const targets = COUNTRY_IDS.filter((x) => near(x, me).some((from) => near(x, rival).some((allyFrom) => ok({ kind, from, allyFrom, target: x, leader: me }))));
      if (target && val("from") && val("allyFrom") && val("leader")) terms = { kind, from: val("from"), allyFrom: val("allyFrom"), target, leader: val("leader") };
      if (targets.length) {
        fields = (
          <>
            <Pick label="País a atacar" value={target} options={byName(targets).map((x) => [x, `${name(x)} (${g.nameOf(v.owner[x]!)})`])} onChange={(x) => setF({ target: x, leader: val("leader") })} />
            <Pick label="Atacás desde" value={val("from")} options={countries(near(target, me))} onChange={field("from")} />
            <Pick label={`${g.nameOf(rival)} ataca desde`} value={val("allyFrom")} options={countries(near(target, rival))} onChange={field("allyFrom")} />
            <Pick label="En el turno de" value={val("leader")} options={[me, rival].map((p) => [p, g.nameOf(p)])} onChange={field("leader")} />
          </>
        );
      } else none = "No hay ningún país de un tercero que limite con los dos.";
    }
  }
  const error = terms && offerError(v, me, rival, terms);
  const kinds = (Object.keys(KINDS) as Offer["kind"][]).filter((k) => v.rules.special || (k !== "zona" && k !== "agresion"));
  return (
    <div className="pact-form">
      <Pick label="Con" value={rival} options={rivals.map((p) => [p, g.nameOf(p)])} onChange={(p) => { setTo(p); setF({}); }} />
      <label>
        <span className="small">Pacto</span>
        <select value={kind} onChange={(e) => { setKind(e.target.value as Offer["kind"]); setF({}); }}>
          {kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}
        </select>
      </label>
      {fields}
      {none && <p className="small">{none}</p>}
      {error && <p className="error">{error}</p>}
      <button disabled={g.busy || !terms || !!error} onClick={() => { g.sendMove({ type: "proponer", to: rival, terms: terms! }); onSent(); }}>Proponer</button>
    </div>
  );
}
