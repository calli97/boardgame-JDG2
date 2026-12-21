import { inkOn, PLAYER_COLORS } from "./colors.ts";

/** Una ficha de ejércitos centrada en (0, 0), con su cantidad. */
export function Troop({ color, n, r = 13 }: { color: string; n: number | string; r?: number }) {
  const fill = PLAYER_COLORS[color]!;
  return (
    <g>
      <ellipse cx={0} cy={r * 0.55} rx={r * 1.05} ry={r * 0.7} fill="#0004" />
      <circle cy={r * 0.22} r={r} fill={fill} stroke="#0009" strokeWidth={1.4} />
      <circle cy={r * 0.22} r={r} fill="#0003" />
      <circle r={r} fill={fill} stroke="#000a" strokeWidth={1.4} />
      <circle r={r * 0.78} fill="none" stroke={inkOn(color)} strokeOpacity={0.35} strokeWidth={1} />
      <text className="troop-n" y={r * 0.37} fontSize={r * 1.08} textAnchor="middle" fill={inkOn(color)}>{n}</text>
    </g>
  );
}

/** Un misil parado, centrado en (0, 0); con `n`, cuántos hay. */
export function MissileIcon({ n }: { n?: number }) {
  return (
    <g strokeLinejoin="round">
      <path d="M-3.5 5 L-7 11 H7 L3.5 5 Z" fill="#7d1f16" stroke="#2b0d09" strokeWidth={1} />
      <path d="M-3.8 8 V-4 Q-3.8 -9 0 -13 Q3.8 -9 3.8 -4 V8 Z" fill="#e9e6df" stroke="#2b2622" strokeWidth={1.2} />
      <path d="M-3.8 -4 Q-3.8 -9 0 -13 Q3.8 -9 3.8 -4 Z" fill="#c9342a" />
      {n !== undefined && n > 1 && <text className="missile-n" x={6} y={3}>×{n}</text>}
    </g>
  );
}
