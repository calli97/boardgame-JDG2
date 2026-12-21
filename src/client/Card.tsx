import { CONTINENT_SYMBOLS, cardContinent, symbolOf, type Symbol } from "../logic/cards.ts";
import { CONTINENTS, COUNTRIES, countriesOf } from "../logic/map.ts";
import { CARD_BONUS } from "../logic/state.ts";
import { CONTINENT_COLORS } from "./colors.ts";
import { SHAPES } from "./map.ts";

export const SYMBOL_NAMES: Record<Symbol, string> = { soldado: "soldados (comodín)", avion: "avión", tanque: "tanque", granada: "granada", barco: "barco", super: "supertarjeta" };

export function cardName(id: string): string {
  const k = cardContinent(id);
  return k ? CONTINENTS[k].name : COUNTRIES[id]!.name;
}

/** Dibujo de la figura en un cuadro de 40x40 centrado en (0, 0). */
export function SymbolIcon({ symbol }: { symbol: Symbol }) {
  const line = { stroke: "#2d2a26", strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round" } as const;
  switch (symbol) {
    case "avion":
      return (
        <g {...line} fill="#6f93b5">
          <path d="M-3 -4 L-10 -16 H-5 L6 -4 Z M-3 4 L-10 16 H-5 L6 4 Z" />
          <path d="M-14 -7 H-10 L-7 0 L-10 7 H-14 L-13 0 Z" />
          <path d="M-13 -3 H9 Q17 -2 17 0 Q17 2 9 3 H-13 Z" fill="#c9d9e8" />
        </g>
      );
    case "tanque":
      return (
        <g {...line} fill="#7d8a4a">
          <path d="M4 -8 L18 -11 V-8 L5 -4 Z" />
          <path d="M-8 -3 L-5 -11 H4 L7 -3 Z" />
          <path d="M-15 -3 H14 L17 4 H-17 Z" />
          <rect x={-16} y={4} width={32} height={9} rx={4.5} fill="#4d5234" />
          {[-10, -3.3, 3.3, 10].map((x) => <circle key={x} cx={x} cy={8.5} r={2.6} fill="#b9bd95" strokeWidth={1} />)}
        </g>
      );
    case "granada":
      return (
        <g {...line} fill="#4f7a4a">
          <path d="M-3 -10 V-15 H7 L13 -4" fill="none" strokeWidth={2.6} />
          <circle cx={-8} cy={-12} r={3.6} fill="none" />
          <ellipse cy={3} rx={10} ry={12.5} />
          <path d="M-9 -2 H9 M-10 4 H10 M-8 10 H8 M-3.5 -8 V15 M3.5 -8 V15" fill="none" strokeWidth={1.1} />
          <rect x={-4.5} y={-13} width={9} height={5} rx={1} fill="#9aa39a" />
        </g>
      );
    case "barco":
      return (
        <g {...line} fill="#8b9299">
          <path d="M-7 -4 V-11 H-2 V-15 H3 V-4 Z" fill="#c6ccd1" />
          <path d="M5 -4 V-8 H9 V-4 M9 -7 H15" fill="none" strokeWidth={2.4} />
          <path d="M-17 -4 H18 L12 9 H-13 Z" />
          <path d="M-17 13 Q-12 9 -8 13 T1 13 T10 13 T18 13" fill="none" stroke="#2c6c96" />
        </g>
      );
    case "soldado":
      return (
        <g {...line} fill="#d9a77c">
          <path d="M-13 17 Q-13 6 0 6 Q13 6 13 17 Z" fill="#6a7446" />
          <path d="M-6 -4 V2 Q-6 8 0 8 Q6 8 6 2 V-4 Z" />
          <path d="M-11 -3 Q-11 -15 0 -15 Q11 -15 11 -3 Z" fill="#59623a" />
          <path d="M-13 -3 H13" strokeWidth={3} />
        </g>
      );
    case "super":
      return <Icons symbols={["avion", "barco", "tanque"]} />;
  }
}

function Icons({ symbols }: { symbols: Symbol[] }) {
  const step = 25;
  return <g>{symbols.map((s, i) => <g key={s} transform={`translate(${(i - (symbols.length - 1) / 2) * step} 0) scale(${symbols.length > 2 ? 0.7 : 0.9})`}><SymbolIcon symbol={s} /></g>)}</g>;
}

/** Tarjeta de país o de continente ("cont:ams"). */
export function CardFace({ id, used = false }: { id: string; used?: boolean }) {
  const k = cardContinent(id);
  const shapes = k ? countriesOf(k) : [id];
  const boxes = shapes.map((x) => SHAPES[x]!.box);
  const [x, y] = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
  const [w, h] = [Math.max(...boxes.map((b) => b[0] + b[2])) - x, Math.max(...boxes.map((b) => b[1] + b[3])) - y];
  const color = CONTINENT_COLORS[k ?? COUNTRIES[id]!.continent];
  const symbols = k ? CONTINENT_SYMBOLS[k] : null;
  const what = k ? (symbols ? symbols.map((s) => SYMBOL_NAMES[s]).join(" y ") : "vale un canje") : SYMBOL_NAMES[symbolOf(id)];
  return (
    <svg className="card-face" viewBox="0 0 120 170" role="img" aria-label={`${cardName(id)}, ${what}${used ? ", ya usada" : ""}`}>
      <title>{`${cardName(id)}: ${what}`}</title>
      <rect x={1.5} y={1.5} width={117} height={167} rx={10} fill={k ? "#fff3cf" : "#fffaf0"} stroke={k ? "#a8781a" : "#5b4a36"} strokeWidth={k ? 3 : 2} />
      <rect x={8} y={8} width={104} height={24} rx={5} fill={color} />
      <text x={60} y={25} textAnchor="middle" className="card-name" textLength={cardName(id).length > 13 ? 98 : undefined} lengthAdjust="spacingAndGlyphs">{cardName(id)}</text>
      <svg x={12} y={38} width={96} height={72} viewBox={`${x - 6} ${y - 6} ${w + 12} ${h + 12}`}>
        {shapes.map((s) => <path key={s} d={SHAPES[s]!.d} fill={color} fillOpacity={0.45} stroke={color} strokeWidth={2} fillRule="evenodd" />)}
      </svg>
      <g transform="translate(60 136) scale(1.25)">
        {!k ? <SymbolIcon symbol={symbolOf(id)} /> : symbols ? <Icons symbols={symbols} /> : <text className="card-whole" textAnchor="middle" y={5}>1 canje</text>}
      </g>
      {used && <text x={110} y={163} textAnchor="end" className="card-used">+{CARD_BONUS} ✓</text>}
    </svg>
  );
}

export function CardBack() {
  return (
    <svg className="card-face" viewBox="0 0 120 170" aria-hidden="true">
      <rect x={1.5} y={1.5} width={117} height={167} rx={10} fill="#23414f" stroke="#10232c" strokeWidth={2} />
      <rect x={10} y={10} width={100} height={150} rx={6} fill="none" stroke="#e6c27a" strokeWidth={2} />
      <g fill="none" stroke="#e6c27a" strokeWidth={2}>
        <circle cx={60} cy={85} r={30} />
        <ellipse cx={60} cy={85} rx={12} ry={30} />
        <path d="M30 85H90M34 70H86M34 100H86" />
      </g>
    </svg>
  );
}
