// Every section gets its own colour and icon, used on the TV, the phones and the host panel,
// so a glance tells which section is running. Keyed by name, so GEOGRAFIJA looks the same in every edition.
import type { LucideIcon } from "lucide-react";
import { BookOpen, Clapperboard, Globe2, HelpCircle, Landmark, Lightbulb, Music, Puzzle, Star, Timer, Trophy } from "lucide-react";

export interface SectionStyle {
  color: string;
  Icon: LucideIcon;
}

const BY_NAME: { match: RegExp; style: SectionStyle }[] = [
  { match: /OP[ŠS]TE/i, style: { color: "#7fb7e0", Icon: Lightbulb } },
  { match: /GEOGRAF/i, style: { color: "#5cc98f", Icon: Globe2 } },
  { match: /KNJI[ŽZ]/i, style: { color: "#c7a3e0", Icon: BookOpen } },
  { match: /MOZGAL/i, style: { color: "#f2a65a", Icon: Puzzle } },
  { match: /ISTORIJ/i, style: { color: "#d9b38c", Icon: Landmark } },
  { match: /VE[ČC]ERI/i, style: { color: "#f4d35e", Icon: Star } },
  { match: /SPORT/i, style: { color: "#f07167", Icon: Trophy } },
  { match: /FILM/i, style: { color: "#5fd4d8", Icon: Clapperboard } },
  { match: /MUZI/i, style: { color: "#f497c0", Icon: Music } },
  { match: /PRODU[ŽZ]/i, style: { color: "#b8c4cf", Icon: Timer } },
];

const FALLBACK = ["#7fb7e0", "#5cc98f", "#c7a3e0", "#f2a65a", "#d9b38c", "#f4d35e", "#f07167", "#5fd4d8", "#f497c0"];

export function sectionStyle(name: string | null | undefined, index = 0): SectionStyle {
  const hit = name ? BY_NAME.find((x) => x.match.test(name)) : undefined;
  return hit?.style ?? { color: FALLBACK[index % FALLBACK.length]!, Icon: HelpCircle };
}

/** Colour with alpha, for tinted backgrounds and borders. */
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alpha})`;
}

/** Small pill with the section's icon and name. */
export function SectionChip({ name, className = "", style }: { name: string; className?: string; style?: React.CSSProperties }) {
  const s = sectionStyle(name);
  return (
    <span
      className={`inline-flex max-w-full items-center gap-[0.35em] rounded-full px-[0.6em] py-[0.15em] font-sign font-bold ${className}`}
      style={{ color: s.color, background: tint(s.color, 0.14), boxShadow: `inset 0 0 0 1px ${tint(s.color, 0.45)}`, ...style }}
    >
      <s.Icon className="h-[1em] w-[1em] shrink-0" aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  );
}
