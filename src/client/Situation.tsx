// La tarjeta de situación de la vuelta.
import { restColor, situationKind, SITUATIONS, type SituationKind } from "../logic/cards.ts";
import { PLAYER_COLORS } from "./colors.ts";

const ICONS: Record<SituationKind, string> = { clasico: "⚔️", nieve: "❄️", viento: "🌬️", crisis: "📉", refuerzos: "➕", abiertas: "🌐", cerradas: "🧱", descanso: "💤" };

export function SituationCard({ card }: { card: string }) {
  const kind = situationKind(card);
  const color = restColor(card);
  return (
    <div className={"situation " + kind}>
      <span className="situation-icon" aria-hidden="true">{ICONS[kind]}</span>
      <div>
        <b>{SITUATIONS[kind].name}{color && <> <span className="dot" style={{ background: PLAYER_COLORS[color] }} /> {color}</>}</b>
        <p>{SITUATIONS[kind].text}</p>
      </div>
    </div>
  );
}
