import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlayers, TestMatch } from "@boardgames/testing";
import { botMove } from "../logic/bot.ts";
import game, { type Move } from "../logic/game.ts";
import type { State, View } from "../logic/state.ts";
import { COLORS } from "../logic/objectives.ts";
import { planEffect } from "./effects.ts";

test("en una partida entera cada jugada con sucesos se anima, y nadie ve la tarjeta que robó otro", () => {
  const m = new TestMatch<State, Move, View>(game, { players: makePlayers(4, COLORS), seed: "fx" });
  const seen = new Set<string>();
  for (let i = 0; i < 20000 && !m.isOver(); i++) {
    const p = m.active()[0]!;
    const before = { mine: m.view(p), other: m.view(null) };
    m.play(p, botMove(before.mine, p, m.random));
    const steps = planEffect(before.other, m.view(null));
    const animated = m.state.events.some((e) => e.type !== "colocar" || Object.keys(e.puts).length > 0);
    assert.equal(steps === null, !animated && !m.isOver());
    for (const s of steps ?? []) {
      seen.add(s.type);
      if (s.type === "robar") assert.equal(s.event.card, null);
      if (s.type === "dados" && s.event.enters) assert.equal(steps![1]!.type, "marcha");
    }
    const own = planEffect(before.mine, m.view(p))?.find((s) => s.type === "robar");
    if (own?.type === "robar") assert.ok(own.event.card);
  }
  assert.ok(m.isOver());
  for (const t of ["dados", "marcha", "colocar", "situacion", "misil", "robar", "usar", "canje", "victoria"]) assert.ok(seen.has(t), "no pasó: " + t);
});
