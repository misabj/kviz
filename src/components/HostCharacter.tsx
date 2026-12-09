import { Component, lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Presenter } from "../../shared/types";

export type HostMood = "talk" | "smile" | "happy" | "wow";
export type PresenterId = Exclude<Presenter, "none">;

export const PRESENTERS: Record<PresenterId, { name: string; blurb: string }> = {
  marisol: { name: "Gotičarka", blurb: "Mračna, oštra i ne prašta netačne odgovore." },
  rik: { name: "Bajker", blurb: "Kožna jakna, lobanja na leđima, zna odgovor na sve (skoro)." },
};

const LIP = "#7a1f3d";

/** Eyes, brows, cheeks, nose and mouth: the part that acts. Shared by both presenters. */
function Face({ mood, skinShade, brow, lashes }: { mood: HostMood; skinShade: string; brow: string; lashes?: boolean }) {
  const browsUp = mood === "wow" || mood === "happy";
  return (
    <>
      <g style={{ transform: browsUp ? "translateY(-5px)" : undefined, transition: "transform .25s" }}>
        <path d="M86 111 Q98 104 110 109" stroke={brow} strokeWidth={lashes ? 4.5 : 6} strokeLinecap="round" fill="none" />
        <path d="M130 109 Q142 104 154 111" stroke={brow} strokeWidth={lashes ? 4.5 : 6} strokeLinecap="round" fill="none" />
      </g>
      <g className="host-blink">
        {[98, 142].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="129" rx="9.5" ry={mood === "wow" ? 12 : 10} fill="#fff" />
            <circle cx={x + 1} cy="130" r="6.2" fill="#2a1a12" />
            <circle cx={x + 3} cy="127" r="2" fill="#fff" />
          </g>
        ))}
        {lashes && <path d="M88 121 L81 116 M152 121 L159 116 M107 122 L111 119 M133 122 L129 119" stroke="#1a0a12" strokeWidth="3" strokeLinecap="round" />}
      </g>
      <circle cx="86" cy="152" r="10" fill="#ff5c8a" opacity={mood === "happy" ? 0.45 : 0.22} />
      <circle cx="154" cy="152" r="10" fill="#ff5c8a" opacity={mood === "happy" ? 0.45 : 0.22} />
      <path d="M121 133 Q115 147 122 149" stroke={skinShade} strokeWidth="3" strokeLinecap="round" fill="none" />
      {mood === "talk" && <ellipse className="host-talk" cx="120" cy="166" rx="10" ry="7.5" fill={LIP} />}
      {mood === "smile" && <path d="M104 162 Q120 176 136 162" stroke={LIP} strokeWidth="4.5" strokeLinecap="round" fill="none" />}
      {mood === "happy" && (
        <g>
          <path d="M101 159 Q120 187 139 159 Z" fill={LIP} />
          <path d="M105 160 L135 160 L132 165 Q120 168 108 165 Z" fill="#fff" />
        </g>
      )}
      {mood === "wow" && <ellipse cx="120" cy="167" rx="8" ry="10.5" fill={LIP} />}
    </>
  );
}

/** Cue card with a neon edge, held low on the right. */
function CueCard({ skin }: { skin: string }) {
  return (
    <>
      <g transform="rotate(-10 190 266)">
        <rect x="154" y="236" width="74" height="52" rx="6" fill="#fff4f8" stroke="#ff3d9a" strokeWidth="3" />
        <rect x="165" y="249" width="50" height="5" rx="2.5" fill="#ff3d9a" />
        <rect x="165" y="260" width="40" height="4" rx="2" fill="#7fe8f0" />
        <rect x="165" y="269" width="46" height="4" rx="2" fill="#7fe8f0" />
      </g>
      <circle cx="166" cy="290" r="13" fill={skin} />
    </>
  );
}

function Marisol({ mood }: { mood: HostMood }) {
  const skin = "#d99a70";
  const shade = "#b8774f";
  return (
    <>
      {/* big wavy hair, back */}
      <path
        d="M30 150 C18 96 44 30 120 26 C196 30 224 96 210 150 C222 176 214 206 196 214 C200 226 184 236 170 228 L70 228 C56 236 40 226 44 214 C26 206 18 176 30 150 Z"
        fill="#2b0f22"
      />
      <path d="M44 120 C40 90 58 60 84 48" stroke="#a3246a" strokeWidth="6" strokeLinecap="round" fill="none" opacity=".7" />
      {/* jacket: teal, cropped, rolled shoulders; magenta top */}
      <path d="M12 320 C14 254 58 226 120 222 C182 226 226 254 228 320 Z" fill="#17b3ae" />
      <path d="M86 228 L120 290 L154 228 C140 238 100 238 86 228 Z" fill="#ff3d9a" />
      <path d="M60 236 L92 320 L56 320 C50 286 52 256 60 236 Z M180 236 L148 320 L184 320 C190 286 188 256 180 236 Z" fill="#0f8f8b" />
      <rect x="106" y="188" width="28" height="42" rx="10" fill={shade} />
      <path d="M100 232 Q120 252 140 232" stroke="#ffc53d" strokeWidth="3" fill="none" />
      {/* face */}
      <ellipse cx="120" cy="124" rx="57" ry="65" fill={skin} />
      {/* hoops */}
      <circle cx="64" cy="166" r="13" fill="none" stroke="#ffc53d" strokeWidth="4" />
      <circle cx="176" cy="166" r="13" fill="none" stroke="#ffc53d" strokeWidth="4" />
      {/* bangs swept to one side */}
      <path d="M62 104 C64 58 104 40 150 50 C176 58 188 80 182 104 C170 84 146 74 120 80 C98 86 80 96 62 104 Z" fill="#2b0f22" />
      {/* sunglasses pushed up on the hair */}
      <g>
        <rect x="72" y="52" width="40" height="24" rx="10" fill="url(#lens-pink)" stroke="#1a0a12" strokeWidth="3" />
        <rect x="128" y="52" width="40" height="24" rx="10" fill="url(#lens-pink)" stroke="#1a0a12" strokeWidth="3" />
        <path d="M112 62 Q120 56 128 62" stroke="#1a0a12" strokeWidth="3" fill="none" />
      </g>
      <Face mood={mood} skinShade={shade} brow="#2b0f22" lashes />
      <CueCard skin={skin} />
    </>
  );
}

function Rik({ mood }: { mood: HostMood }) {
  const skin = "#c98d64";
  const shade = "#a46d47";
  return (
    <>
      {/* light blazer over a palm-print shirt */}
      <path d="M10 320 C12 252 58 224 120 220 C182 224 228 252 230 320 Z" fill="#f1e4cf" />
      <path d="M84 226 L120 300 L156 226 C142 236 98 236 84 226 Z" fill="#ff7a3d" />
      <path d="M96 246 q8 -10 14 2 M128 262 q8 -10 14 2 M108 282 q8 -10 14 2" stroke="#0f8f8b" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M58 234 L96 320 L58 320 C50 286 50 256 58 234 Z M182 234 L144 320 L182 320 C190 286 190 256 182 234 Z" fill="#d9c8ad" />
      <rect x="104" y="186" width="32" height="44" rx="11" fill={shade} />
      <path d="M102 230 Q120 246 138 230" stroke="#ffc53d" strokeWidth="3" fill="none" />
      {/* ears, face, stubble */}
      <ellipse cx="62" cy="132" rx="9" ry="14" fill={shade} />
      <ellipse cx="178" cy="132" rx="9" ry="14" fill={shade} />
      <path d="M64 120 C64 70 88 52 120 52 C152 52 176 70 176 120 C176 166 152 192 120 192 C88 192 64 166 64 120 Z" fill={skin} />
      <path d="M72 150 C80 186 104 194 120 194 C136 194 160 186 168 150 C160 172 142 182 120 182 C98 182 80 172 72 150 Z" fill="#5a3a2a" opacity=".35" />
      {/* hair with a quiff */}
      <path d="M62 112 C56 62 84 34 124 34 C150 34 178 46 182 78 C186 96 180 108 176 114 C172 92 160 80 140 78 C150 66 142 58 128 62 C110 66 90 70 78 84 C70 94 66 104 62 112 Z" fill="#1e1414" />
      {/* aviators on the forehead */}
      <g>
        <path d="M76 82 Q78 70 96 70 Q114 70 112 82 Q110 96 94 96 Q78 96 76 82 Z" fill="url(#lens-cyan)" stroke="#c9a227" strokeWidth="3" />
        <path d="M128 82 Q126 70 144 70 Q162 70 164 82 Q162 96 146 96 Q130 96 128 82 Z" fill="url(#lens-cyan)" stroke="#c9a227" strokeWidth="3" />
        <path d="M112 78 L128 78" stroke="#c9a227" strokeWidth="3" />
      </g>
      <Face mood={mood} skinShade={shade} brow="#1e1414" />
      <CueCard skin={skin} />
    </>
  );
}

/**
 * The quiz presenters: original illustrated characters in the neon-night look. They "read" the
 * question (mouth moves while the text types out), blink, beam when teams get it right and gasp
 * when nobody does. Purely decorative: hidden from screen readers.
 */
export function HostCharacter({ who = "marisol", mood, className, style }: { who?: PresenterId; mood: HostMood; className?: string; style?: CSSProperties }) {
  const body: ReactNode = who === "rik" ? <Rik mood={mood} /> : <Marisol mood={mood} />;
  return (
    <svg viewBox="0 0 240 320" className={`host-bob ${className ?? ""}`} style={style} aria-hidden>
      <defs>
        <linearGradient id="lens-pink" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff7ab8" />
          <stop offset="1" stopColor="#7b2ff7" />
        </linearGradient>
        <linearGradient id="lens-cyan" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fe8f0" />
          <stop offset="1" stopColor="#2a6df4" />
        </linearGradient>
      </defs>
      {body}
    </svg>
  );
}

/**
 * Types `text` out over at most ~2.5 s and returns how many characters are shown.
 * With reduced motion the whole text appears at once.
 */
export function useTypewriter(text: string): number {
  const [shown, setShown] = useState(text.length);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !text) {
      setShown(text.length);
      return;
    }
    const total = Math.min(2500, Math.max(700, text.length * 28));
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const n = Math.min(text.length, Math.ceil(((t - start) / total) * text.length));
      setShown(n);
      if (n < text.length) raf = requestAnimationFrame(tick);
    };
    setShown(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return shown;
}

const Presenter3D = lazy(() => import("./Presenter3D"));

export type PresenterLook = {
  yaw: number;
  cue: string | number | null;
  delaySeconds?: number;
  /** Replay the whole look (delay included) every this many seconds. */
  repeatSeconds?: number;
  torsoFollow?: number;
  reaction?: { waitSeconds: number; pitch: number; roll: number };
};

/** Falls back to the drawn presenter when WebGL is missing or the model fails to load. */
class Fallback3D extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * The presenter as shown on screen: an animated 3D figure (loaded on demand, so phones that never
 * show a presenter never download three.js), or the drawn one if 3D cannot run. The box sets the size.
 */
export function PresenterFigure({
  who,
  mood,
  framing = "full",
  turn,
  headLook,
  className,
  style,
}: {
  who: PresenterId;
  mood: HostMood;
  framing?: "full" | "bust";
  turn?: number;
  headLook?: PresenterLook;
  className?: string;
  style?: CSSProperties;
}) {
  const drawn = <HostCharacter who={who} mood={mood} style={{ width: "100%", height: "100%" }} />;
  return (
    <div className={className} style={{ aspectRatio: framing === "bust" ? "1 / 1" : "3 / 4", ...style }} aria-hidden>
      <Fallback3D fallback={drawn}>
        <Suspense fallback={null}>
          <Presenter3D who={who} mood={mood} framing={framing} turn={turn} headLook={headLook} />
        </Suspense>
      </Fallback3D>
    </div>
  );
}
