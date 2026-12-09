import { useEffect, useState, type ReactNode } from "react";
import { Mic, MicOff, Smartphone } from "lucide-react";
import { api } from "../lib/api";
import { reconnectSocket } from "../lib/socket";
import { savePresenter, savedPresenter } from "../lib/presenter";
import type { Presenter } from "../../shared/types";
import { PresenterFigure, PRESENTERS, type PresenterId } from "./HostCharacter";

/**
 * Home page and host login in one: a player column (room code) and a host column (password),
 * each followed by its short how-to, so the same page works as the guide people get sent.
 */
export function Landing({
  navigate,
  hostFocus = false,
  onHostLogin,
}: {
  navigate: (to: string) => void;
  /** Opened via /host: focus the password. */
  hostFocus?: boolean;
  onHostLogin?: () => void;
}) {
  return (
    <div className="board min-h-full px-[max(5vw,16px)] py-8 sm:py-12">
      <div className="mx-auto max-w-6xl">
        <header className="grid items-center gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-10">
          <div>
            <h1 className="m-0 font-sign text-[clamp(48px,8vw,96px)] leading-[0.95] font-black text-balance"><span className="sunset-text inline-block">To je samo igra</span></h1>
            <p className="mt-4 mb-0 max-w-[34ch] text-lg text-chalk-dim sm:text-xl">
              Pab-kviz na telefonu.
            </p>
          </div>
          <PresenterPicker />
        </header>

        <div className="mt-8 grid gap-5 sm:mt-10 lg:grid-cols-2 lg:gap-8">
          <Column
            icon={<Mic className="size-7" aria-hidden />}
            title="Voditelj"
            sub="Računar povezan sa TV-om i lozinka voditelja."
            tone="host"
            action={<HostLogin autoFocus={hostFocus} onDone={onHostLogin ?? (() => navigate("/host"))} />}
            steps={[
              ["Prijava.", <>Gore upišite lozinku voditelja i kliknite <K>Prijavi se</K>.</>],
              ["Soba.", <>Kod izdanja kviza kliknite <K>Otvori sobu</K>.</>],
              ["TV.", <>Kliknite <K>Otvori TV ekran</K>, prebacite ga na TV i tamo kliknite <K>Uključi ekran</K> (zvuk i ceo ekran).</>],
              ["Pozovite ekipe.", <><K>Pozovi igrače</K> daje QR kod i link za slanje.</>],
              ["Vodite kviz.", <>Sve ide dugmetom <K>Dalje</K>.</>],
              ["Bodujte.", <>U panelu <K>Bodovanje</K> dajte 0, 0,5 ili 1. Odgovori stižu odozgo, najnoviji prvi.</>],
              ["Rešenja i kraj.", <>Tačna rešenja vidite samo vi, u levoj listi pod „Rešenja“. Na kraju ide Konačna tabela sa pobednikom.</>],
            ]}
          />
          <Column
            icon={<Smartphone className="size-7" aria-hidden />}
            title="Igrači"
            sub="Treba vam samo telefon sa internetom."
            tone="player"
            action={<JoinForm navigate={navigate} autoFocus={!hostFocus && matchMedia("(min-width: 1024px)").matches} />}
            steps={[
              ["Uđite u sobu.", <>Skenirajte QR kod sa TV-a ili gore upišite kod sobe od 4 slova.</>],
              ["Prijavite ekipu.", <>Upišite ime ekipe i kliknite <K>Uđi u sobu</K>. Jedan telefon po ekipi; telefon pamti ekipu i kad osvežite stranicu.</>],
              ["Odgovarajte.", <>Pitanje stiže na TV i na telefon. Upišite odgovor i kliknite <K>Pošalji</K>.</>],
              ["Pazite na sat.", <>Odgovor možete menjati dok je predaja oblasti otvorena. Kad vreme istekne, predaja se zaključava.</>],
              ["Rešenja i tabela.", <>Posle oblasti stižu rešenja i bodovi, a na poluvremenu i na kraju vidite tabelu i svoje mesto.</>],
            ]}
            note={
              <div className="mt-5 rounded-2xl border border-mat/50 bg-mat/15 px-4 py-3">
                <b className="text-[#f0a08f]">Džoker:</b> imate jedan za celu partiju i duplira poene jedne oblasti. Igra se dugmetom „Igraj džoker“.
                Odluka je konačna, džoker se ne može povući.
              </div>
            }
          />
        </div>

        <p className="mt-10 mb-0 text-center text-chalk-dim">Srećno, i ne zaboravite: to je samo igra.</p>
      </div>
    </div>
  );
}

/** A button or screen name inside step text. */
function K({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-brass/15 px-1.5 font-bold whitespace-nowrap text-brass">{children}</span>;
}

function Column({
  icon,
  title,
  sub,
  tone,
  action,
  steps,
  note,
  className,
}: {
  icon: ReactNode;
  title: string;
  sub: string;
  tone: "player" | "host";
  action: ReactNode;
  steps: [string, ReactNode][];
  note?: ReactNode;
  className?: string;
}) {
  // Host leads (felt and brass); players follow in the walnut and chalk look.
  const walnut = tone === "player";
  return (
    <section
      aria-labelledby={`col-${tone}`}
      className={`rounded-3xl p-5 ring-1 ring-chalk/10 shadow-2xl shadow-black/30 sm:p-8 ${
        walnut ? "bg-linear-to-br from-walnut/90 to-bottle/70" : "bg-linear-to-br from-felt/90 to-bottle/70"
      } ${className ?? ""}`}
    >
      <div className="flex items-center gap-3">
        <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${walnut ? "bg-chalk text-bottle-deep" : "bg-brass text-bottle-deep"}`}>{icon}</span>
        <h2 id={`col-${tone}`} className="m-0 font-sign text-4xl leading-none font-black sm:text-5xl">{title}</h2>
      </div>
      <p className="mt-2 mb-5 text-chalk-dim">{sub}</p>

      <div className="rounded-2xl bg-bottle-deep/70 p-4 ring-1 ring-chalk/10 sm:p-5">{action}</div>

      <h3 className="mt-7 mb-4 font-sign text-2xl font-black">Kako ide</h3>
      <ol className="m-0 grid list-none gap-3.5 p-0">
        {steps.map(([lead, text], i) => (
          <li key={lead} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-3.5">
            <span
              className={`grid size-10 place-items-center rounded-full font-sign text-2xl font-black text-bottle-deep ${walnut ? "bg-chalk" : "bg-brass"}`}
              aria-hidden
            >
              {i + 1}
            </span>
            <p className="m-0 pt-1.5 text-chalk/90">
              <b className="text-chalk">{lead}</b> {text}
            </p>
          </li>
        ))}
      </ol>
      {note}
    </section>
  );
}

function JoinForm({ navigate, autoFocus }: { navigate: (to: string) => void; autoFocus: boolean }) {
  const [code, setCode] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim().length === 4) navigate(`/p/${code.trim().toUpperCase()}`);
      }}
    >
      <label htmlFor="code" className="text-sm font-bold text-chalk-dim">
        Kod sobe sa TV ekrana
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id="code"
          className="field min-w-0 flex-1 rounded-xl py-2 text-center font-sign text-4xl font-black tracking-[0.35em] uppercase placeholder:text-chalk/15"
          placeholder="ABCD"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^a-zA-Z]/g, "").slice(0, 4))}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          autoFocus={autoFocus}
        />
        <button className="btn btn-brass rounded-xl px-6 py-3 text-lg" disabled={code.length !== 4}>
          Uđi kao ekipa
        </button>
      </div>
    </form>
  );
}

function HostLogin({ autoFocus, onDone }: { autoFocus: boolean; onDone: () => void }) {
  const [signedIn, setSignedIn] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ host: boolean }>("/host/me").then((r) => setSignedIn(r.host), () => {});
  }, []);

  if (signedIn) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <p className="m-0 flex-1 text-chalk-dim">Već ste prijavljeni kao voditelj.</p>
          <button className="btn btn-brass rounded-xl px-6 py-3 text-lg" onClick={onDone}>
            Otvori kontrolnu tablu
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api("/host/login", { password });
          reconnectSocket();
          onDone();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="pw" className="text-sm font-bold text-chalk-dim">
        Lozinka voditelja
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id="pw"
          type="password"
          className="field min-w-0 flex-1 rounded-xl py-3"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus={autoFocus}
        />
        <button className="btn btn-brass rounded-xl px-6 py-3 text-lg" disabled={busy || !password}>
          Prijavi se
        </button>
      </div>
      {error && <p role="alert" className="m-0 text-[#f0a08f]">{error}</p>}
    </form>
  );
}

/** Pick who presents on the TV. Remembered on this device and applied to the next room opened. */
function PresenterPicker() {
  const [pick, setPick] = useState<Presenter>(() => savedPresenter());
  const choose = (p: Presenter) => {
    setPick(p);
    savePresenter(p);
  };
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-bold text-chalk-dim">Ko vodi kviz? Kliknite na voditelja.</legend>
      <HeroPicture pick={pick} onPick={choose} />
      {/* Quiet opt-out, centred under the scene; lights up like the name tags when chosen. */}
      <div className="flex w-full max-w-120 justify-center">
        <button
          type="button"
          aria-pressed={pick === "none"}
          onClick={() => choose("none")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
            pick === "none"
              ? "neon-ring bg-felt font-bold text-chalk"
              : "text-chalk-dim/70 ring-1 ring-chalk/15 hover:text-chalk hover:ring-chalk/35"
          }`}
        >
          <MicOff className="size-3.5" aria-hidden />
          Bez voditelja
        </button>
      </div>
    </fieldset>
  );
}

/* ---------- Sunset backdrop (viewBox 500×400, horizon at HORIZON) ---------- */

const HORIZON = 252;
/** Long, thin clouds drifting across the sun: [cx, cy, rx, ry, opacity]. */
const CLOUDS = [
  [120, 118, 120, 5, 0.55], [330, 98, 150, 4, 0.45], [250, 196, 190, 4.5, 0.6],
  [180, 214, 110, 3, 0.5], [380, 176, 120, 3.5, 0.5], [90, 160, 90, 3, 0.4],
] as const;
/** Low skyline on the horizon: [x, width, height]. */
const TOWERS = [
  [18, 14, 26], [34, 10, 40], [46, 16, 30], [64, 8, 52], [74, 14, 34], [90, 12, 22], [104, 18, 30], [124, 10, 18],
  [372, 12, 20], [386, 16, 34], [404, 8, 56], [414, 14, 38], [430, 18, 28], [450, 10, 46], [462, 16, 30], [480, 14, 22],
] as const;

type Pt = [number, number];
const quad = (a: Pt, c: Pt, b: Pt, t: number): Pt => [
  (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t ** 2 * b[0],
  (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t ** 2 * b[1],
];
const f = (n: number) => n.toFixed(1);

/** Tapered, gently curved trunk from base to crown. */
function trunkPath(base: Pt, ctrl: Pt, top: Pt, w0: number, w1: number) {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = quad(base, ctrl, top, t);
    const q = quad(base, ctrl, top, Math.min(1, t + 0.01));
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const len = Math.hypot(dx, dy) || 1;
    const w = (w0 + (w1 - w0) * t) / 2;
    left.push([p[0] - (dy / len) * w, p[1] + (dx / len) * w]);
    right.push([p[0] + (dy / len) * w, p[1] - (dx / len) * w]);
  }
  const pts = [...left, ...right.reverse()];
  return `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(" L")} Z`;
}

/** One arching, drooping frond as a slim leaf shape. */
function frondPath(from: Pt, angleDeg: number, length: number, droop: number) {
  const a = (angleDeg * Math.PI) / 180;
  const dir: Pt = [Math.cos(a), Math.sin(a)];
  const tip: Pt = [from[0] + dir[0] * length, from[1] + dir[1] * length + droop * length];
  const mid: Pt = [from[0] + dir[0] * length * 0.55, from[1] + dir[1] * length * 0.55 - length * 0.16];
  const [nx, ny] = [-dir[1], dir[0]];
  const w = length * 0.14;
  return `M${f(from[0])} ${f(from[1])} Q${f(mid[0] + nx * w)} ${f(mid[1] + ny * w)} ${f(tip[0])} ${f(tip[1])} Q${f(mid[0] - nx * w * 0.5)} ${f(mid[1] - ny * w * 0.5)} ${f(from[0])} ${f(from[1])} Z`;
}

function Palm({ base, ctrl, top, size }: { base: Pt; ctrl: Pt; top: Pt; size: number }) {
  const fronds: [number, number, number][] = [
    [192, 1, 0.42], [214, 0.95, 0.3], [240, 0.8, 0.16], [272, 0.62, 0.05],
    [304, 0.8, 0.16], [330, 0.95, 0.3], [352, 1, 0.42], [160, 0.7, 0.5], [22, 0.7, 0.5],
  ];
  return (
    <g fill="#0b0320" stroke="#ff4fa3" strokeOpacity=".32" strokeWidth="1" strokeLinejoin="round">
      <path d={trunkPath(base, ctrl, top, 13 * size, 5 * size)} />
      {fronds.map(([ang, len, droop]) => (
        <path key={ang} d={frondPath(top, ang, 92 * size * len, droop)} />
      ))}
      <circle cx={top[0] - 3} cy={top[1] + 5} r={3.4 * size} />
      <circle cx={top[0] + 3} cy={top[1] + 6} r={3.4 * size} />
    </g>
  );
}

/**
 * Miami-style sunset behind the presenters: a hot sky, a glowing sun low over the sea with thin
 * clouds across it, its reflection on the water, a small skyline, palms and a dark beach the
 * presenters stand on. Same 5:4 ratio as its box, so phones see the whole scene uncropped.
 */
function SunsetBackdrop() {
  const sunR = 92;
  const sunCy = HORIZON - 22;
  const seaH = 400 - HORIZON;
  // Shimmering reflection under the sun: short streaks that narrow and fade towards the beach.
  const glints = [3, 9, 16, 24, 33, 43, 54].map((dy, i) => ({ y: HORIZON + dy, w: 120 - i * 13, o: 0.85 - i * 0.1 }));
  return (
    <svg
      viewBox="0 0 500 400"
      preserveAspectRatio="xMidYMax slice"
      className="absolute inset-0 size-full"
      aria-hidden
      style={{
        // Soft fade on every edge so the scene melts into the page instead of ending in a box.
        maskImage:
          "linear-gradient(to right, transparent, black 9%, black 91%, transparent), linear-gradient(to bottom, transparent, black 8%, black 88%, transparent)",
        maskComposite: "intersect",
        WebkitMaskComposite: "source-in",
      }}
    >
      <defs>
        <linearGradient id="lp-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c0a3d" />
          <stop offset=".42" stopColor="#6a1f78" />
          <stop offset=".72" stopColor="#e2477f" />
          <stop offset="1" stopColor="#ffa260" />
        </linearGradient>
        <radialGradient id="lp-bloom" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#ffd08a" stopOpacity=".75" />
          <stop offset=".45" stopColor="#ff7a7a" stopOpacity=".35" />
          <stop offset="1" stopColor="#ff4fa3" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lp-sun" cx=".5" cy=".45" r=".55">
          <stop offset="0" stopColor="#fffbe8" />
          <stop offset=".45" stopColor="#ffe08a" />
          <stop offset=".85" stopColor="#ffa04d" />
          <stop offset="1" stopColor="#ff7a55" />
        </radialGradient>
        <linearGradient id="lp-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d94a86" />
          <stop offset=".35" stopColor="#7a2a85" />
          <stop offset="1" stopColor="#1e0a3c" />
        </linearGradient>
        <clipPath id="lp-above">
          <rect width="500" height={HORIZON} />
        </clipPath>
      </defs>

      {/* sky and the warm bloom around the sun */}
      <rect width="500" height={HORIZON} fill="url(#lp-sky)" />
      <ellipse cx="250" cy={sunCy} rx="260" ry="170" fill="url(#lp-bloom)" />

      {/* the sun, just touching the sea, with thin clouds across it */}
      <g clipPath="url(#lp-above)">
        <circle cx="250" cy={sunCy} r={sunR} fill="url(#lp-sun)" />
        {CLOUDS.map(([cx, cy, rx, ry, o]) => (
          <ellipse key={`${cx}-${cy}`} cx={cx} cy={cy} rx={rx} ry={ry} fill="#8e2a78" opacity={o} />
        ))}
      </g>

      {/* skyline on the far shore */}
      <g fill="#5a1d5e" opacity=".5">
        {TOWERS.map(([x, w, h]) => (
          <rect key={x} x={x} y={HORIZON - h * 0.7} width={w * 0.8} height={h * 0.7} />
        ))}
      </g>

      {/* sea with the sun's reflection */}
      <rect y={HORIZON} width="500" height={seaH} fill="url(#lp-sea)" />
      {glints.map(({ y, w, o }) => (
        <rect key={y} x={250 - w / 2} y={y} width={w} height="2.4" rx="1.2" fill="#ffe3a8" opacity={o} />
      ))}
      <line x1="0" y1={HORIZON} x2="500" y2={HORIZON} stroke="#ffd6a0" strokeWidth="1" opacity=".7" />

      {/* dark beach the presenters stand on */}
      <path d="M0 318 Q250 296 500 318 V400 H0 Z" fill="#160822" />

      {/* palms frame the scene, leaning in towards the presenters */}
      <Palm base={[18, 404]} ctrl={[30, 250]} top={[70, 118]} size={1} />
      <g transform="translate(500 0) scale(-1 1)">
        <Palm base={[14, 404]} ctrl={[24, 270]} top={[58, 150]} size={0.86} />
      </g>
    </svg>
  );
}

/** The two presenters in front of a Miami-style sunset, palms and the sea. */
function HeroPicture({ pick, onPick }: { pick: Presenter; onPick: (p: Presenter) => void }) {
  const spots: { id: PresenterId; turn: number; side: string }[] = [
    { id: "marisol", turn: 0.35, side: "left-[5%]" },
    { id: "rik", turn: -0.35, side: "right-[5%]" },
  ];
  return (
    <div className="relative aspect-5/4 w-full max-w-120 overflow-hidden rounded-2xl">
      <SunsetBackdrop />
      {spots.map(({ id, turn, side }) => {
        const on = pick === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            aria-label={`${PRESENTERS[id].name}, ${id === "marisol" ? "voditeljka" : "voditelj"}`}
            onClick={() => onPick(id)}
            // Explicit width: Safari does not size an absolute box from its child's aspect-ratio,
            // which made both presenters collapse into the middle on iPhones.
            className={`group absolute bottom-0 ${side} flex h-[92%] w-[42%] flex-col items-center rounded-2xl transition-[filter] ${on ? "" : "brightness-50 saturate-50 hover:brightness-90"}`}
          >
            <PresenterFigure
              who={id}
              mood={on ? "happy" : "smile"}
              turn={turn}
              headLook={{
                yaw: id === "marisol" ? 0.78 : -0.78,
                cue: "intro",
                delaySeconds: id === "marisol" ? 3 : 5,
                // Same period for both so they stay in step; Rik is back by ~11.3 s,
                // so the next round starts (12 + 3 s) after a short ~3.7 s rest.
                repeatSeconds: 12,
                torsoFollow: id === "rik" ? 0.2 : 0,
                reaction: id === "marisol"
                  ? { waitSeconds: 2.05, pitch: 0, roll: -0.065 }
                  : { waitSeconds: 0.85, pitch: 0.085, roll: 0 },
              }}
              className="min-h-0 w-full flex-1"
              style={{ aspectRatio: "auto" }}
            />
            <span
              className={`mb-2 rounded-full px-3 py-0.5 font-sign text-xl leading-tight font-black sm:text-2xl ${
                on ? "neon-ring bg-felt text-chalk" : "bg-bottle-deep/80 text-chalk-dim ring-1 ring-chalk/20 group-hover:text-chalk"
              }`}
            >
              {PRESENTERS[id].name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
