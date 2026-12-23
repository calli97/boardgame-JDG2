import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlayers, TestMatch } from "@boardgames/testing";
import { botMove } from "../logic/bot.ts";
import game, { type Move } from "../logic/game.ts";
import type { State, View } from "../logic/state.ts";
import { COLORS } from "../logic/objectives.ts";
import { planEffect } from "./effects.ts";

test("en una partida entera cada jugada con sucesos se anima, y nadie ve la tarjeta que robó otro", () => {
  const m = new TestMatch<State, Move, View>(game, { players: makePlayers(4, COLORS), seed: "fx4" });
  const seen = new Set<string>();
  for (let i = 0; i < 20000 && !m.isOver(); i++) {
    const p = m.active()[0]!;
    const before = { mine: m.view(p), other: m.view(null) };
    m.play(p, botMove(before.mine, p, m.random));
    const steps = planEffect(before.other, m.view(null));
    const s = m.state;
    // Colocar se ve en el mapa sin animación que frene, y repetir un ataque no se anuncia otra vez.
    const animated = s.events.some((e) => !["colocar", "armar", "anuncio"].includes(e.type));
    if (animated || m.isOver()) assert.ok(steps);
    if (s.events.some((e) => e.type === "colocar" || e.type === "armar")) assert.equal(steps, null);
    const notices = (steps ?? []).flatMap((x) => (x.type === "cartel" ? [x.notice] : []));
    for (const n of notices) seen.add("cartel " + n.kind);
    // Cada turno que empieza tiene su cartel.
    if (s.turn !== before.other.turn && s.phase !== "fin" && s.lap) {
      const last = notices.at(-1)!;
      assert.ok(last.kind === "turno" || last.kind === "vuelta", `${before.other.phase} → ${s.phase}`);
      assert.equal(last.player, s.phase === "aliado" ? s.allies[0]!.player : s.turn);
    }
    for (const s of steps ?? []) {
      seen.add(s.type);
      if (s.type === "robar") assert.equal(s.event.card, null);
      if (s.type === "dados" && s.event.enters) assert.equal(steps![steps!.indexOf(s) + 1]!.type, "marcha");
    }
    const own = planEffect(before.mine, m.view(p))?.find((s) => s.type === "robar");
    if (own?.type === "robar") assert.ok(own.event.card);
  }
  assert.ok(m.isOver());
  for (const t of ["tirada", "ronda", "cartel vuelta", "cartel turno", "cartel etapa", "cartel ataque", "cartel misil", "cartel eliminado", "cartel pacto", "dados", "marcha", "colocar", "situacion", "misil", "robar", "usar", "canje", "victoria"]) assert.ok(seen.has(t), "no pasó: " + t);
});
