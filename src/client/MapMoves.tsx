// Animaciones sobre el mapa: tropas que caen en un país, tropas que marchan y
// misiles que vuelan.
import { useState } from "react";
import * as m from "motion/react-m";
import { route, SHAPES, WIDTH } from "./map.ts";
import { MissileIcon, Troop } from "./Troop.tsx";

/** Las fichas nuevas caen de a una sobre cada país y rebotan. */
export function DropTroops({ puts, color, onEnd }: { puts: Record<string, number>; color: string; onEnd: () => void }) {
  const ids = Object.keys(puts);
  const gap = Math.min(0.14, 1 / ids.length);
  return (
    <>
      {ids.map((id, i) => {
        const [x, y] = SHAPES[id]!.center;
        const delay = i * gap;
        return (
          <g key={id} transform={`translate(${x} ${y - 4})`}>
            <m.circle r={14} fill="none" stroke="#fff" strokeWidth={3} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 0], scale: [0.6, 1.2, 2.3] }} transition={{ delay: delay + 0.34, duration: 0.4 }} />
            <m.g
              initial={{ y: -150, opacity: 0 }}
              animate={{ y: [-150, 0, -16, 0], opacity: [0, 1, 1, 1] }}
              transition={{ delay, duration: 0.75, times: [0, 0.48, 0.72, 1], ease: ["easeIn", "easeOut", "easeIn"] }}
              onAnimationComplete={i === ids.length - 1 ? onEnd : undefined}
            >
              <Troop color={color} n={`+${puts[id]}`} r={15} />
            </m.g>
          </g>
        );
      })}
    </>
  );
}

/** Los ejércitos que alguien acaba de poner: caen sobre el país sin frenar el juego. */
export function Landing({ id, n: added, color }: { id: string; n: number; color: string }) {
  // Lo que cayó no cambia aunque después se ponga en otro país.
  const [n] = useState(added);
  if (n <= 0) return null;
  const [x, y] = SHAPES[id]!.center;
  return (
    <g transform={`translate(${x} ${y - 4})`}>
      <m.circle r={15} fill="none" stroke="#fff" strokeWidth={4} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 0], scale: [0.6, 1.3, 2.8] }} transition={{ delay: 0.28, duration: 0.5 }} />
      <m.g initial={{ y: -150, opacity: 0 }} animate={{ y: [-150, 0, -18, 0, 0], opacity: [0, 1, 1, 1, 0] }} transition={{ duration: 0.95, times: [0, 0.32, 0.5, 0.68, 1], ease: "easeInOut" }}>
        <Troop color={color} n={`+${n}`} r={17} />
      </m.g>
    </g>
  );
}

/** La tropa va de un país al otro a los saltitos, dejando huellas. */
export function March({ from, to, n, missiles, color, onEnd }: { from: string; to: string; n: number; missiles: number; color: string; onEnd: () => void }) {
  const { points, jump } = route(from, to);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1] - 4);
  const length = Math.hypot(xs[1]! - xs[0]!, ys[1]! - ys[0]!) + (jump ? Math.hypot(xs[3]! - xs[2]!, ys[3]! - ys[2]!) : 0);
  const duration = Math.min(1.5, Math.max(0.7, length / 170));
  const hops = Math.max(2, Math.round(duration / 0.22));
  // Al dar la vuelta al mundo, desaparece en un borde y sigue en el otro.
  const times = jump ? [0, 0.5, 0.501, 1] : [0, 1];
  const trail = (jump ? [[points[0]!, points[1]!], [points[2]!, points[3]!]] : [[points[0]!, points[1]!]]).map(([a, b], i) => (
    <m.line
      key={i} x1={a![0]} y1={a![1]} x2={b![0]} y2={b![1]} stroke="#fff" strokeWidth={5} strokeLinecap="round" strokeDasharray="1 11"
      initial={{ opacity: 0 }} animate={{ opacity: 0.95 }} transition={{ delay: jump ? (i * duration) / 2 : 0, duration: 0.2 }}
    />
  ));
  return (
    <>
      {trail}
      <m.g initial={{ x: xs[0], y: ys[0] }} animate={{ x: xs, y: ys }} transition={{ duration, times, ease: "linear" }} onAnimationComplete={onEnd}>
        {Array.from({ length: Math.min(3, n) }, (_, i) => (
          <m.g key={i} animate={{ y: [0, -9, 0] }} transition={{ duration: duration / hops, repeat: hops - 1, delay: i * 0.05, ease: "easeInOut" }}>
            <g transform={`translate(${-i * 9 * Math.sign(xs[1]! - xs[0]! || 1)} ${i * 2})`}>
              <Troop color={color} n={i === 0 ? n : ""} r={14} />
            </g>
          </m.g>
        )).reverse()}
        {missiles > 0 && <g transform="translate(20 -10)"><MissileIcon n={missiles} /></g>}
      </m.g>
    </>
  );
}

/** El misil sale, hace una curva y explota sobre el blanco. */
export function MissileFlight({ from, to, damage, onEnd }: { from: string; to: string; damage: number; onEnd: () => void }) {
  const [a, b] = [SHAPES[from]!.center, SHAPES[to]!.center];
  // Por el lado corto del mundo: de Chile a Australia se sale por el borde.
  const around = Math.abs(b[0] - a[0]) > WIDTH * 0.6;
  const shift = around ? Math.sign(a[0] - b[0]) * (WIDTH + 40) : 0;
  const end = [b[0] + shift, b[1]] as const;
  const lift = 60 + Math.hypot(end[0] - a[0], end[1] - a[1]) * 0.25;
  const points = Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    return [a[0] + (end[0] - a[0]) * t, a[1] + (end[1] - a[1]) * t - lift * 4 * t * (1 - t)] as const;
  });
  const angles = points.map((p, i) => {
    const [q, r] = i < 24 ? [p, points[i + 1]!] : [points[23]!, p];
    return (Math.atan2(r[1] - q[1], r[0] - q[0]) * 180) / Math.PI + 90;
  });
  const flight = { duration: 1.2, ease: "easeIn" } as const;
  // Al dar la vuelta se dibuja dos veces, corrido un mundo: una sale y la otra entra.
  return (
    <>
      {(around ? [0, -shift] : [0]).map((dx) => (
        <g key={dx} transform={`translate(${dx} 0)`}>
          <m.path d={"M" + points.map((p) => p.join(" ")).join("L")} fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" initial={{ pathLength: 0, opacity: 0.9 }} animate={{ pathLength: 1, opacity: 0.9 }} transition={flight} />
          <m.g initial={{ x: a[0], y: a[1], rotate: angles[0] }} animate={{ x: points.map((p) => p[0]), y: points.map((p) => p[1]), rotate: angles, opacity: [1, 1, 0] }} transition={{ ...flight, opacity: { duration: 1.25, times: [0, 0.96, 1] } }}>
            <g transform="scale(1.8)"><MissileIcon /></g>
          </m.g>
        </g>
      ))}
      <g transform={`translate(${b[0]} ${b[1]})`}>
        {["#ff5a1f", "#ffb02e", "#fff3b0"].map((fill, i) => (
          <m.circle key={fill} r={34 - i * 10} fill={fill} initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1.3, 1.6], opacity: [0, 0.95, 0] }} transition={{ delay: 1.15 + i * 0.05, duration: 0.6 }} />
        ))}
        <m.text className="boom" textAnchor="middle" initial={{ opacity: 0, y: 0 }} animate={{ opacity: [0, 1, 1, 0], y: [0, -26, -34, -40] }} transition={{ delay: 1.25, duration: 1 }} onAnimationComplete={onEnd}>−{damage}</m.text>
      </g>
    </>
  );
}
