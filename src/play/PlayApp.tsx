import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ArrowUp, Check, CircleAlert, Expand, Film, Loader2, Lock, Music, Sparkles, Trophy, Wifi, WifiOff, X } from "lucide-react";
import type { GameRules, PublicQuestion, SlideLayout, TeamAnswer, TeamView } from "../../shared/types";
import { timerSecondsLeft } from "../../shared/display";
import { api, roomMediaUrl } from "../lib/api";
import { SlideView } from "../components/SlideView";
import { SectionChip, sectionStyle, tint } from "../lib/sectionStyle";
import { emit, useNow, useRoomView, type AckResult } from "../lib/socket";
import { displayLines, fmtPoints, fmtTime, pointsWord, stripNumber } from "../lib/text";
import { Coaster, Confetti, isFinalBoard, JokerMark, medal } from "../components/Stage";
import { RoomCoaster, WelcomeCard } from "../components/Welcome";

const tokenKey = (code: string) => `kns:team:${code}`;

/** Keeps a CSS variable with the visible viewport height, so the answer box stays above the keyboard. */
function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    const set = () => document.documentElement.style.setProperty("--vvh", `${vv ? vv.height : window.innerHeight}px`);
    set();
    vv?.addEventListener("resize", set);
    vv?.addEventListener("scroll", set);
    return () => {
      vv?.removeEventListener("resize", set);
      vv?.removeEventListener("scroll", set);
    };
  }, []);
}

export function PlayApp({ code }: { code: string }) {
  useVisualViewport();
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(tokenKey(code)));
  const [roomInfo, setRoomInfo] = useState<{ editionTitle: string } | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);

  useEffect(() => {
    api<{ editionTitle: string }>(`/rooms/${code}/public`).then(setRoomInfo, (e: Error) => setRoomError(e.message));
  }, [code]);

  if (roomError)
    return (
      <WelcomeCard title="Soba nije pronađena">
        <p className="mt-3 mb-5 text-chalk-dim">{roomError}</p>
        <a className="btn btn-brass w-full rounded-xl py-3" href="/">
          Unesi drugi kod
        </a>
      </WelcomeCard>
    );
  if (!token) return <JoinForm code={code} editionTitle={roomInfo?.editionTitle} onJoined={(t) => { localStorage.setItem(tokenKey(code), t); setToken(t); }} />;
  return <TeamScreen code={code} token={token} onLost={() => { localStorage.removeItem(tokenKey(code)); setToken(null); }} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="board flex min-h-full flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-3xl bg-walnut/85 p-6 text-center shadow-2xl shadow-black/40 ring-1 ring-chalk/10 [&>*]:mx-auto">{children}</div>
    </div>
  );
}

function JoinForm({ code, editionTitle, onJoined }: { code: string; editionTitle?: string; onJoined: (token: string) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = name.trim();
  return (
    <WelcomeCard
      eyebrow={<RoomCoaster code={code} subtitle={editionTitle?.split(" · ")[0]} />}
      title="Prijavite ekipu"
      footer={
        <>
          Jedan telefon po ekipi. Nalog nije potreban:
          <br />
          telefon pamti ekipu i posle osvežavanja.
        </>
      }
    >
      <form
        className="mt-5 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const res = await emit<{ token: string }>("team:join", { code, name });
          setBusy(false);
          if (res.ok) onJoined(res.token);
          else setError(res.error);
        }}
      >
        <label htmlFor="team-name" className="text-sm font-bold text-chalk-dim">
          Naziv ekipe
        </label>
        <input
          id="team-name"
          className="field rounded-xl text-lg"
          placeholder="npr. Mozgići"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          autoComplete="off"
          autoFocus
          required
        />
        {error && (
          <p role="alert" className="m-0 flex items-center gap-2 rounded-lg bg-mat/20 px-3 py-2 text-sm text-chalk">
            <CircleAlert className="h-4 w-4 shrink-0 text-mat" aria-hidden /> {error}
          </p>
        )}
        <button className="btn btn-brass mt-1 rounded-xl py-3 text-lg" disabled={busy || !shown}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
          {busy ? "Ulazim…" : "Uđi u sobu"}
          {!busy && <ArrowRight className="h-5 w-5" aria-hidden />}
        </button>
      </form>
    </WelcomeCard>
  );
}

type SaveState = { status: "idle" | "saving" | "saved" | "error"; error?: string };
type Score = { base: number | null; bonus: number | null };

function TeamScreen({ code, token, onLost }: { code: string; token: string; onLost: () => void }) {
  const join = useCallback(() => emit("team:resume", { code, token }), [code, token]);
  const { view, connected, error, kicked, closed } = useRoomView<TeamView>(join);
  const now = useNow(view?.serverNow, 1000);

  const vt = view?.view;
  const current = vt && (vt.type === "item" || vt.type === "reveal") ? vt.questionId : null;

  // A new question: buzz the phone and bring it into view, unless the team is typing elsewhere.
  const lastCurrent = useRef<number | null | undefined>(undefined);
  const [toast, setToast] = useState<number | null>(null);
  useEffect(() => {
    if (!vt) return; // first view after (re)loading is not "new"
    const prev = lastCurrent.current;
    lastCurrent.current = current;
    if (prev === undefined || current === null || current === prev || vt?.type !== "item") return;
    navigator.vibrate?.(40);
    const active = document.activeElement;
    const typingElsewhere = active instanceof HTMLInputElement && !active.closest(`[data-q="${current}"]`);
    if (typingElsewhere) setToast(current);
    else window.scrollTo({ top: 0, behavior: "smooth" });
  }, [current, vt?.type]);

  useEffect(() => {
    if (error && /nije pronađena/.test(error)) onLost();
  }, [error, onLost]);

  if (kicked) return <Shell><p className="text-lg">{kicked}</p><button className="btn btn-ghost mt-4" onClick={onLost}>Uđi ponovo</button></Shell>;
  if (closed) return <Shell><p className="text-lg">Soba je zatvorena. Hvala na igri!</p></Shell>;
  if (!view) return <Shell><p className="flex items-center justify-center gap-2 text-lg"><Loader2 className="animate-spin" aria-hidden /> Povezujem ekipu…</p>{error && <p className="text-mat">{error}</p>}</Shell>;

  const v = view.view;
  const mediaUrl = (id: number) => roomMediaUrl(code, id);
  const currentQ = current !== null ? (view.answerable.find((q) => q.id === current) ?? view.questions[current] ?? null) : null;
  const sectionId = v.type === "section" || v.type === "locked" || v.type === "answers" ? v.sectionId : (currentQ?.sectionId ?? null);
  const section = view.sections.find((s) => s.id === sectionId) ?? null;
  const win = sectionId !== null ? view.windows[sectionId] : undefined;
  const timerLeft = timerSecondsLeft(view.timer, now);
  const jokerHere = sectionId !== null && view.jokers.includes(sectionId);
  // The question on screen first, then earlier ones (newest first). Inserting the new question
  // above keeps the card being edited in the same DOM node, so typing is not interrupted.
  const others = view.answerable.filter((q) => q.id !== current).sort((a, b) => b.id - a.id);
  const currentAnswerable = currentQ && view.answerable.some((q) => q.id === currentQ.id);

  return (
    <div
      className="board flex flex-col"
      style={{ minHeight: "var(--vvh, 100dvh)", ...(section ? { ["--section" as string]: sectionStyle(section.name).color } : {}) }}
    >
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-bottle-deep/95 px-[max(1rem,calc((100%-42rem)/2))] py-2.5 backdrop-blur" style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}>
        <div className="min-w-0">
          <p className="m-0 truncate font-sign text-2xl font-black leading-none">{view.team.name}</p>
          <p className="m-0 mt-1 flex min-w-0 items-center gap-1.5 truncate text-sm text-chalk-dim">
            {section ? <SectionChip name={section.name} className="text-sm" /> : view.editionTitle}
            {section?.letter && <span>slovo <b className="text-brass">{section.letter}</b></span>}
            {jokerHere && <span className="flex items-center gap-0.5 text-brass"><Sparkles className="h-3.5 w-3.5" aria-hidden /> <b>džoker</b></span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {timerLeft !== null && (
            <span className={`rounded-lg px-2 py-1 font-sign text-2xl font-black tabular-nums ${timerLeft <= 10 ? "animate-pulse bg-mat" : "bg-walnut text-brass"}`} aria-label={`Preostalo vreme ${timerLeft} sekundi`}>
              {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, "0")}
            </span>
          )}
          {connected ? <Wifi className="h-5 w-5 text-moss" aria-label="Povezano" /> : <WifiOff className="h-5 w-5 text-mat" aria-label="Veza prekinuta" />}
        </div>
      </header>

      {toast !== null && (
        <button
          className="pop-in fixed top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-brass px-4 py-2 font-bold text-bottle-deep shadow-lg"
          onClick={() => {
            setToast(null);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <ArrowUp className="h-4 w-4" aria-hidden /> Stiglo je novo pitanje
        </button>
      )}

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pt-3" style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}>
        {!connected && <p className="m-0 rounded-lg bg-mat/90 px-3 py-2 text-sm">Veza je prekinuta. Poslati odgovori su sačuvani; povezujem ponovo…</p>}
        <Status view={view} locked={!!win?.locked} sectionName={section?.name ?? null} mediaUrl={mediaUrl} />
        {section?.jokerAllowed && win && !win.locked && <JokerCard view={view} sectionId={section.id} />}
        {sectionId !== null && win?.locked && <SectionResult view={view} sectionId={sectionId} />}
        <Examples examples={(view.examples ?? []).filter((e) => e.id !== currentQ?.id)} mediaUrl={mediaUrl} />

        {currentQ && !currentAnswerable && (
          <section data-q={currentQ.id} className="pop-in rounded-2xl bg-felt p-4" style={{ boxShadow: "inset 0 0 0 2px var(--section, var(--color-brass))" }} key={`info-${currentQ.id}`}>
            <QuestionText q={currentQ} current />
            <QuestionMedia q={currentQ} mediaUrl={mediaUrl} />
          </section>
        )}
        {currentQ && currentAnswerable && (
          <AnswerCard
            key={currentQ.id}
            q={view.answerable.find((q) => q.id === currentQ.id)!}
            current
            existing={view.answers[currentQ.id]}
            open={!!win?.open && !win?.locked}
            score={view.scores[currentQ.id]}
            joker={jokerHere}
            rules={view.rules}
            mediaUrl={mediaUrl}
            onSent={() => setToast(null)}
          />
        )}
        {others.length > 0 && <h2 className="m-0 mt-1 text-sm font-bold text-chalk-dim">{win?.locked ? "Vaši odgovori u ovoj oblasti" : "Ranija pitanja — odgovore možete menjati dok je predaja otvorena"}</h2>}
        {others.map((q) => (
          <AnswerCard
            key={q.id}
            q={q}
            current={false}
            existing={view.answers[q.id]}
            open={!!view.windows[q.sectionId]?.open && !view.windows[q.sectionId]?.locked}
            score={view.scores[q.id]}
            joker={view.jokers.includes(q.sectionId)}
            rules={view.rules}
            mediaUrl={mediaUrl}
          />
        ))}
        {v.type === "scores" && view.scoreboard && <MyRank view={view} />}
      </main>
    </div>
  );
}

function Status({
  view,
  locked,
  sectionName,
  mediaUrl,
}: {
  view: TeamView;
  locked: boolean;
  sectionName: string | null;
  mediaUrl: (id: number) => string;
}) {
  const v = view.view;
  if (v.type === "answers" && sectionName) {
    const st = sectionStyle(sectionName);
    return (
      <div className="pop-in rounded-2xl p-4" style={{ background: tint(st.color, 0.16), boxShadow: `inset 0 0 0 2px ${tint(st.color, 0.5)}` }}>
        <p className="m-0 text-sm text-chalk-dim">Rešenja</p>
        <p className="m-0 flex items-center gap-2 font-sign text-3xl font-black" style={{ color: st.color }}>
          <st.Icon className="h-7 w-7" aria-hidden /> {sectionName}
        </p>
        <p className="m-0 mt-1 text-sm text-chalk-dim">Rešenja i vaši bodovi stižu jedno po jedno.</p>
      </div>
    );
  }
  if (locked && v.type !== "reveal") {
    const when = view.rules.revealMode === "end" ? "Rešenja stižu na kraju kviza." : view.rules.revealMode === "round" ? "Rešenja stižu posle poluvremena." : "Rešenja stižu jedno po jedno.";
    return (
      <p className="m-0 flex items-center gap-2 rounded-xl bg-walnut px-3 py-2.5">
        <Lock className="h-4 w-4 shrink-0 text-mat" aria-hidden /> Predaja za ovu oblast je zaključana. {when}
      </p>
    );
  }
  if (v.type === "lobby") {
    const others = view.teams.filter((t) => t.id !== view.team.id);
    return (
      <div className="pop-in rounded-2xl bg-walnut/80 p-4">
        <p className="m-0 font-sign text-3xl font-black">Spremni ste!</p>
        <p className="m-0 mt-1 text-chalk-dim">Kviz počinje kad voditelj krene. Pitanja će stizati ovde i na TV.</p>
        <p className="m-0 mt-3 text-sm text-chalk-dim">
          {others.length ? <>Protivnici u sobi: <b className="text-chalk">{others.map((t) => t.name).join(", ")}</b></> : "Još niko drugi nije ušao."}
        </p>
      </div>
    );
  }
  let text: string | null = null;
  if (v.type === "round") text = `${view.rounds.find((r) => r.id === v.roundId)?.title ?? ""} uskoro počinje.`;
  else if (v.type === "section" && sectionName) {
    const st = sectionStyle(sectionName);
    return (
      <div className="pop-in rounded-2xl p-4" style={{ background: tint(st.color, 0.16), boxShadow: `inset 0 0 0 2px ${tint(st.color, 0.5)}` }}>
        <p className="m-0 text-sm text-chalk-dim">Nova oblast</p>
        <p className="m-0 flex items-center gap-2 font-sign text-3xl font-black" style={{ color: st.color }}>
          <st.Icon className="h-7 w-7" aria-hidden /> {sectionName}
        </p>
        {view.sectionIntro && (
          <div className="mx-auto mt-3 overflow-hidden rounded-xl" style={slideFit(view.sectionIntro.aspect)}>
            <SlideView layout={view.sectionIntro} mediaUrl={mediaUrl} />
          </div>
        )}
        <p className="m-0 mt-2 text-sm text-chalk-dim">Prvo pitanje stiže za koji trenutak.</p>
      </div>
    );
  }
  else if (v.type === "blank") text = "Kratka pauza. Pratite voditelja.";
  return text ? <p className="pop-in m-0 text-lg text-chalk-dim">{text}</p> : null;
}

function JokerCard({ view, sectionId }: { view: TeamView; sectionId: number }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const on = view.jokers.includes(sectionId);
  // One limit for the whole game: jokers played in either half count.
  const elsewhere = view.jokers.filter((id) => id !== sectionId);
  const usedUp = elsewhere.length >= view.rules.jokersPerGame;
  const usedNames = elsewhere.map((id) => view.sections.find((s) => s.id === id)?.name).filter(Boolean).join(", ");
  const mult = view.rules.jokerMultiplier;

  const set = async (want: boolean) => {
    setBusy(true);
    const res = await emit("team:joker", { sectionId, on: want });
    setBusy(false);
    setConfirming(false);
    setErr(res.ok ? null : res.error);
    if (res.ok && want) navigator.vibrate?.([30, 40, 30]);
  };

  if (on) {
    return (
      <div className="pop-in flex items-center gap-3 rounded-2xl bg-brass px-4 py-3 text-bottle-deep">
        <p className="m-0 flex items-center gap-2 font-bold">
          <Sparkles className="h-5 w-5 shrink-0" aria-hidden /> Džoker je na ovoj oblasti — poeni ×{mult}
        </p>
      </div>
    );
  }
  if (usedUp) {
    return <p className="m-0 text-sm text-chalk-dim">Džoker ste već iskoristili u ovoj partiji{usedNames ? ` (${usedNames})` : ""}.</p>;
  }
  return (
    <div className="rounded-2xl border-2 border-dashed border-brass/70 px-4 py-3">
      {!confirming ? (
        <div className="flex items-center justify-between gap-3">
          <p className="m-0 text-sm text-chalk-dim">
            {view.rules.jokersPerGame === 1 ? "Imate jedan džoker za celu partiju" : `Džokera za celu partiju: ${view.rules.jokersPerGame - elsewhere.length}`} — duplira poene ove oblasti.
          </p>
          <button className="btn btn-ghost shrink-0 text-brass" onClick={() => setConfirming(true)}>
            <Sparkles className="h-4 w-4" aria-hidden /> Igraj džoker
          </button>
        </div>
      ) : (
        <div className="pop-in">
          <p className="m-0 font-bold">Igrate džoker na ovoj oblasti?</p>
          <p className="m-0 text-sm text-chalk-dim">
            Odluka je konačna — odigran džoker se ne može povući. Za celu partiju imate {view.rules.jokersPerGame === 1 ? "samo jedan" : view.rules.jokersPerGame}.
          </p>
          <div className="mt-2 flex gap-2">
            <button className="btn btn-brass flex-1" disabled={busy} onClick={() => void set(true)}>
              Da, igraj džoker
            </button>
            <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
              Odustani
            </button>
          </div>
        </div>
      )}
      {err && <p className="m-0 mt-1 text-sm text-mat">{err}</p>}
    </div>
  );
}

function sectionTotal(base: number, bonus: number, joker: boolean, rules: GameRules): number {
  const mult = joker ? rules.jokerMultiplier : 1;
  return base * mult + bonus * (joker && rules.bonusDoubledByJoker ? mult : 1);
}

/** Running result of the locked section, from the answers revealed so far. */
function SectionResult({ view, sectionId }: { view: TeamView; sectionId: number }) {
  const qs = view.answerable.filter((q) => q.sectionId === sectionId && view.scores[q.id]);
  if (!qs.length) return null;
  let base = 0;
  let bonus = 0;
  for (const q of qs) {
    base += view.scores[q.id]?.base ?? 0;
    bonus += view.scores[q.id]?.bonus ?? 0;
  }
  const joker = view.jokers.includes(sectionId);
  return (
    <p className="m-0 rounded-xl bg-bottle-deep/70 px-3 py-2 text-sm">
      Do sada u ovoj oblasti: <b className="text-brass">{fmtPoints(sectionTotal(base, bonus, joker, view.rules))}</b> {joker && <>(sa džokerom ×{view.rules.jokerMultiplier})</>}
    </p>
  );
}

function QuestionText({ q, current }: { q: PublicQuestion; current: boolean }) {
  const lines = useMemo(() => displayLines(stripNumber(q.text)), [q.text]);
  // A slide question (rebus, emoji) is shown as the slide itself; repeating its text adds noise.
  const slideCarriesText = current && q.displayMode === "slide" && q.layouts.length > 0;
  if (slideCarriesText) {
    return (
      <div className="flex items-center gap-3">
        <Coaster size="3.25rem">{q.number ?? "•"}</Coaster>
        <p className="m-0 text-chalk-dim">Pitanje je na slici ispod{q.maxPoints > 1 ? ` · vredi ${fmtPoints(q.maxPoints)} poena` : ""}.</p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3">
      <Coaster size={current ? "3.25rem" : "2.5rem"}>{q.number ?? "•"}</Coaster>
      <div className={`min-w-0 ${current ? "text-lg font-semibold" : "text-base text-chalk-dim"} leading-snug`}>
        {lines.map((l, i) => (
          <p key={i} className="m-0">
            {l}
          </p>
        ))}
        {q.maxPoints > 1 && <p className="m-0 mt-1 text-sm text-brass">Vredi {fmtPoints(q.maxPoints)} poena</p>}
      </div>
    </div>
  );
}

/** Same visuals as the TV (pictures, rebus and emoji slides) plus the clips, playable on the phone. */
function visualsOf(q: PublicQuestion): SlideLayout[] {
  return q.displayMode === "slide" ? q.layouts : q.layouts.slice(1).filter((l) => l.elements.some((e) => e.kind === "image" || e.kind === "missing"));
}

function QuestionMedia({ q, mediaUrl }: { q: PublicQuestion; mediaUrl: (id: number) => string }) {
  const visuals = visualsOf(q);
  const [zoom, setZoom] = useState<number | null>(null);
  if (!visuals.length && !q.playable.length) return null;
  return (
    <div className="mt-3 flex flex-col gap-2">
      {visuals.map((l, i) => (
        <button
          key={i}
          type="button"
          className="relative mx-auto block w-full overflow-hidden rounded-lg text-left"
          style={slideFit(l.aspect)}
          onClick={() => setZoom(i)}
          aria-label="Uvećaj sliku"
        >
          <SlideView layout={l} mediaUrl={mediaUrl} />
          <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-xs text-chalk">
            <Expand className="h-3.5 w-3.5" aria-hidden /> Uvećaj
          </span>
        </button>
      ))}
      {q.playable.map((p) =>
        p.supported ? (
          <div key={p.mediaId} className="rounded-lg bg-bottle-deep/70 p-2">
            <p className="m-0 mb-1 flex items-center gap-1.5 text-sm text-chalk-dim">
              {p.kind === "video" ? <Film className="h-4 w-4" aria-hidden /> : <Music className="h-4 w-4" aria-hidden />}
              {p.kind === "video" ? "Snimak" : "Zvuk"} — pustite ga ovde ako ne vidite TV
            </p>
            {p.kind === "video" ? (
              <video src={mediaUrl(p.mediaId)} controls playsInline preload="metadata" className="w-full rounded-md bg-black" />
            ) : (
              <audio src={mediaUrl(p.mediaId)} controls preload="none" className="w-full" />
            )}
          </div>
        ) : (
          <p key={p.mediaId} className="m-0 text-sm text-chalk-dim">
            <Film className="mr-1 inline h-4 w-4" aria-hidden /> Snimak ovog pitanja se ne može pustiti u pregledaču — pratite voditelja.
          </p>
        ),
      )}
      {zoom !== null && visuals[zoom] && <Lightbox layout={visuals[zoom]} mediaUrl={mediaUrl} onClose={() => setZoom(null)} />}
    </div>
  );
}

/** Slide width that keeps its height within about half the screen on any device. */
function slideFit(aspect: number): React.CSSProperties {
  return { maxWidth: `min(100%, calc(50vh * ${aspect}))` };
}

function Lightbox({ layout, mediaUrl, onClose }: { layout: SlideLayout; mediaUrl: (id: number) => string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  // Portal to <body>: the card's entrance animation (transform) would otherwise trap position:fixed.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Uvećana slika" className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2" onClick={onClose}>
      <button className="btn btn-ghost absolute top-3 right-3 z-10" style={{ top: "max(0.75rem, env(safe-area-inset-top))" }} aria-label="Zatvori" onClick={onClose}>
        <X className="h-5 w-5" aria-hidden />
      </button>
      <div style={{ width: `min(calc(100vw - 1rem), calc((100dvh - 5rem) * ${layout.aspect}))` }} onClick={(e) => e.stopPropagation()}>
        <SlideView layout={layout} mediaUrl={mediaUrl} />
      </div>
      <p className="absolute bottom-3 left-0 w-full text-center text-sm text-chalk-dim">Okrenite telefon za veću sliku · dodir van slike zatvara</p>
    </div>,
    document.body,
  );
}

function resultOf(score: Score | undefined, max: number): { text: string; cls: string } {
  if (!score || score.base === null) return { text: "Čeka voditelja", cls: "bg-chalk/15 text-chalk" };
  if (score.base >= max) return { text: "Tačno", cls: "bg-moss text-bottle-deep" };
  if (score.base > 0) return { text: "Delimično", cls: "bg-brass text-bottle-deep" };
  return { text: "Netačno", cls: "bg-mat text-chalk" };
}

function AnswerCard({
  q,
  current,
  existing,
  open,
  score,
  joker,
  rules,
  mediaUrl,
  onSent,
}: {
  q: PublicQuestion;
  current: boolean;
  existing: TeamAnswer | undefined;
  open: boolean;
  score: Score | undefined;
  joker: boolean;
  rules: GameRules;
  mediaUrl: (id: number) => string;
  onSent?: () => void;
}) {
  const [text, setText] = useState(existing?.text ?? "");
  const [bonus, setBonus] = useState(existing?.bonusText ?? "");
  const [save, setSave] = useState<SaveState>({ status: existing ? "saved" : "idle" });
  const [showMedia, setShowMedia] = useState(false);
  const dirty = text !== (existing?.text ?? "") || bonus !== (existing?.bonusText ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(0);
  const focused = useRef(false);
  const latest = useRef({ text, bonus });
  latest.current = { text, bonus };

  // Adopt the server copy (e.g. after reconnecting) only when nothing local is pending:
  // not while typing, not while a save waits or is in flight. This keeps typed letters safe.
  useEffect(() => {
    if (!existing || focused.current || timer.current || inflight.current) return;
    setText(existing.text);
    setBonus(existing.bonusText);
  }, [existing?.revision, existing?.text, existing?.bonusText]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useCallback(
    async (t: string, b: string) => {
      inflight.current++;
      setSave({ status: "saving" });
      const res: AckResult<{ answer: TeamAnswer }> = await emit("team:answer", { questionId: q.id, text: t, bonusText: b });
      inflight.current--;
      setSave(res.ok ? { status: "saved" } : { status: "error", error: res.error });
    },
    [q.id],
  );
  // The card remounts when the next question pushes it to the "earlier" list: send what was typed.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(
    () => () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      void sendRef.current(latest.current.text, latest.current.bonus);
    },
    [],
  );
  const flush = () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    void send(latest.current.text, latest.current.bonus);
  };
  const schedule = (t: string, b: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void send(t, b);
    }, 900);
  };

  const revealed = q.answer !== undefined;
  const result = revealed ? resultOf(score, q.maxPoints) : null;
  const hasMedia = visualsOf(q).length > 0 || q.playable.length > 0;
  const inputProps = {
    autoComplete: "off",
    autoCorrect: "off",
    autoCapitalize: "off",
    spellCheck: false,
    enterKeyHint: "send" as const,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      focused.current = true;
      const el = e.target;
      setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
    },
    onBlur: () => {
      focused.current = false;
      flush();
    },
  };

  return (
    <section
      data-q={q.id}
      className={`rounded-2xl p-4 ${current ? "pop-in bg-felt" : "bg-walnut/70"}`}
      style={current ? { boxShadow: "inset 0 0 0 2px var(--section, var(--color-brass))" } : undefined}
      aria-label={`Pitanje ${q.number ?? ""}`}
    >
      <QuestionText q={q} current={current} />
      {current ? (
        <QuestionMedia q={q} mediaUrl={mediaUrl} />
      ) : (
        hasMedia && (
          <>
            <button type="button" className="mt-2 text-sm text-brass underline" onClick={() => setShowMedia((x) => !x)}>
              {showMedia ? "Sakrij sliku i snimak" : "Prikaži sliku i snimak"}
            </button>
            {showMedia && <QuestionMedia q={q} mediaUrl={mediaUrl} />}
          </>
        )
      )}

      <form
        className="mt-3 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!existing && !text.trim() && !bonus.trim()) return;
          if (timer.current) clearTimeout(timer.current);
          timer.current = null;
          void send(text, bonus);
          onSent?.();
          // Close the keyboard so the confirmation is visible.
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        {q.bonusText && <p className="m-0 text-sm text-chalk-dim">Glavni odgovor</p>}
        <div className="flex gap-2">
          <label className="sr-only" htmlFor={`a-${q.id}`}>Odgovor</label>
          <input
            id={`a-${q.id}`}
            className="field min-w-0 flex-1 text-lg"
            placeholder={open ? "Vaš odgovor" : "Bez odgovora"}
            value={text}
            disabled={!open}
            {...inputProps}
            onChange={(e) => {
              setText(e.target.value);
              schedule(e.target.value, bonus);
            }}
          />
          {open && !q.bonusText && (
            <button className="btn btn-brass shrink-0" disabled={save.status === "saving" || (!existing && !text.trim())}>
              {existing ? "Izmeni" : "Pošalji"}
            </button>
          )}
        </div>
        {q.bonusText && (
          <>
            <label className="text-sm text-chalk-dim" htmlFor={`b-${q.id}`}>
              <b className="text-brass">Bonus ({fmtPoints(rules.bonusValue)}):</b> {q.bonusText}
            </label>
            <input
              id={`b-${q.id}`}
              className="field"
              placeholder={open ? "Odgovor na bonus" : "—"}
              value={bonus}
              disabled={!open}
              {...inputProps}
              onChange={(e) => {
                setBonus(e.target.value);
                schedule(text, e.target.value);
              }}
            />
            {open && (
              <button className="btn btn-brass" disabled={save.status === "saving"}>
                {existing ? "Izmeni" : "Pošalji"}
              </button>
            )}
          </>
        )}
        <div className="min-h-6">
          <SaveBadge save={save} dirty={dirty} existing={existing} open={open} />
        </div>
      </form>

      {revealed && (
        <div className="pop-in relative mt-2 rounded-xl border-2 border-brass px-3 py-2">
          <p className="m-0 text-sm text-chalk-dim">Rešenje</p>
          <p className="m-0 pr-24 font-sign text-2xl font-black leading-tight text-brass">{q.answer}</p>
          {q.bonusAnswer && <p className="m-0">Bonus: {q.bonusAnswer}</p>}
          {result && (
            <span className={`stamp absolute top-2 right-2 rounded-lg px-2 py-1 text-sm font-black uppercase ${result.cls}`}>{result.text}</span>
          )}
          {score && score.base !== null && (
            <p className="m-0 mt-1">
              Vaši bodovi: <b>{fmtPoints(score.base)}</b>
              {q.bonusText && <> + bonus <b>{fmtPoints(score.bonus)}</b></>}
              {joker && score.base > 0 && <span className="text-brass"> · džoker ×{rules.jokerMultiplier}</span>}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function SaveBadge({ save, dirty, existing, open }: { save: SaveState; dirty: boolean; existing: TeamAnswer | undefined; open: boolean }) {
  if (save.status === "saving") return <span className="flex items-center gap-1 text-sm text-chalk-dim"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Šaljem…</span>;
  if (save.status === "error") return <span role="alert" className="flex items-center gap-1 text-sm text-mat"><CircleAlert className="h-4 w-4" aria-hidden /> {save.error}</span>;
  if (dirty && open) return <span className="text-sm text-chalk-dim">Čuva se automatski…</span>;
  if (existing)
    return (
      <span className="flex items-center gap-1 text-sm text-moss" aria-live="polite">
        <Check className="h-4 w-4" aria-hidden /> Primljeno u {fmtTime(existing.updatedAt)}
        {existing.revision > 1 && <> · izmena {existing.revision - 1}</>}
      </span>
    );
  return <span className="text-sm text-chalk-dim">{open ? "Još niste odgovorili" : ""}</span>;
}

/** Example slides of the section (e.g. how an "indirekt" works), collapsed so the question stays in focus. */
function Examples({ examples, mediaUrl }: { examples: PublicQuestion[]; mediaUrl: (id: number) => string }) {
  if (!examples.length) return null;
  const indirekt = examples.some((e) => /INDIREKT/i.test(e.text));
  return (
    <details className="rounded-2xl bg-walnut/70 p-3">
      <summary className="cursor-pointer font-bold text-brass">
        {indirekt ? "Kako se rešava indirekt? (primer)" : "Primer za ovu oblast"}
      </summary>
      {indirekt && (
        <p className="m-0 mt-2 text-sm text-chalk-dim">
          Opis krije nekoliko reči; brojevi kažu koliko slova ima svaka reč (npr. „fraza 3-4“). Pogodite reči i spojite ih – dobijate rešenje sa zadatim brojem slova (npr. „rešenje 7“).
          Pratite i napomenu uz pitanje (npr. da frazu treba pročitati unazad).
        </p>
      )}
      {examples.map((e) => (
        <div key={e.id} className="mt-3">
          <QuestionText q={e} current={false} />
          <QuestionMedia q={e} mediaUrl={mediaUrl} />
        </div>
      ))}
    </details>
  );
}

function MyRank({ view }: { view: TeamView }) {
  const sb = view.scoreboard!;
  const final = isFinalBoard(sb);
  const mine = sb.rows.find((r) => r.teamId === view.team.id);
  const won = final && mine?.rank === 1;
  const above = mine ? sb.rows.filter((r) => r.rank < mine.rank).at(-1) : undefined;
  const behind = mine?.rank === 1 ? sb.rows.find((r) => r.rank > 1) : undefined;
  const gap = mine && above ? above.total - mine.total : 0;
  const lead = mine && behind ? mine.total - behind.total : 0;
  const m = mine ? medal(mine.rank) : null;
  const headline = !mine ? "" : won ? "Pobedili ste!" : mine.rank === 1 ? "Vodite!" : final ? `${mine.rank}. mesto` : `Trenutno ste ${mine.rank}.`;
  return (
    <section className="panel pop-in relative overflow-hidden p-4">
      {won && <Confetti pieces={28} fall="46rem" />}
      <h2 className="relative m-0 font-sign text-3xl font-black">{sb.label}</h2>
      {mine && m && (
        <div className={`relative mt-3 flex flex-col items-center rounded-2xl px-4 py-5 text-center ring-1 ${mine.rank === 1 ? "bg-brass/15 ring-brass/50" : "bg-bottle-deep/70 ring-chalk/10"}`}>
          <span className="stamp grid h-20 w-20 place-items-center rounded-full font-sign text-5xl font-black shadow-lg" style={{ background: m.bg, color: m.fg }}>
            {mine.rank === 1 ? <Trophy className="h-10 w-10" aria-label="1." /> : mine.rank}
          </span>
          <p className={`m-0 mt-3 font-sign text-4xl leading-none font-black ${mine.rank === 1 ? "text-brass" : ""}`}>{headline}</p>
          <p className="m-0 mt-1 text-lg">
            <b className="font-sign text-2xl text-chalk">{fmtPoints(mine.total)}</b> <span className="text-chalk-dim">{pointsWord(mine.total)}</span>
          </p>
          {above && gap > 0 && (
            <p className="m-0 mt-2 rounded-full bg-bottle-deep/60 px-3 py-1 text-sm text-chalk-dim">
              {final ? `Do ${above.rank}. mesta falilo je ${fmtPoints(gap)} ${pointsWord(gap)}` : `Do ${above.rank}. mesta fali još ${fmtPoints(gap)} ${pointsWord(gap)}`}
            </p>
          )}
          {behind && lead > 0 && !won && <p className="m-0 mt-2 rounded-full bg-bottle-deep/60 px-3 py-1 text-sm text-chalk-dim">Prednost: {fmtPoints(lead)} {pointsWord(lead)}</p>}
        </div>
      )}
      <ol className="relative mt-4 flex flex-col gap-1.5 p-0">
        {sb.rows.map((r) => {
          const rm = medal(r.rank);
          const me = r.teamId === view.team.id;
          return (
            <li key={r.teamId} className={`flex list-none items-center gap-3 rounded-xl px-2.5 py-2 ${me ? "bg-brass/15 ring-2 ring-brass/60" : "bg-bottle-deep/50"}`}>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full font-sign text-lg font-black" style={{ background: rm.bg, color: rm.fg }}>
                {r.rank}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-bold ${me ? "text-brass" : ""}`}>
                  {r.name}
                  {me && <span className="ml-1.5 rounded-full bg-brass px-1.5 py-0.5 align-middle text-xs font-bold text-bottle-deep">vi</span>}
                </span>
                {r.jokers.length > 0 && (
                  <span className="block text-xs">
                    <JokerMark jokers={r.jokers} />
                  </span>
                )}
              </span>
              <span className={`shrink-0 font-sign text-2xl font-black tabular-nums ${me || r.rank === 1 ? "text-brass" : ""}`}>{fmtPoints(r.total)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
