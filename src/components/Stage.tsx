// What the public screen shows. Also rendered (scaled) in the host panel as a live preview.
import { useLayoutEffect, useRef } from "react";
import { Lock, Music, Trophy } from "lucide-react";
import type { Presenter, PublicQuestion, PublicSection, ScoreboardSnapshot, ScreenView, SlideLayout } from "../../shared/types";
import { displayLines, fmtPoints, pointsWord, stripNumber } from "../lib/text";
import { SlideView } from "./SlideView";
import { PresenterFigure, useTypewriter, type HostMood, type PresenterId } from "./HostCharacter";
import { SectionChip, sectionStyle, tint } from "../lib/sectionStyle";

export interface StageModel {
  code: string;
  editionTitle: string;
  joinUrl: string;
  view: ScreenView;
  question: PublicQuestion | null;
  section: PublicSection | null;
  sectionIntro: SlideLayout | null;
  roundTitle: string | null;
  roundSections: PublicSection[];
  scoreboard: ScoreboardSnapshot | null;
  teamCount: number;
  teamNames: string[];
  timerLeft: number | null;
  playingAudio: boolean;
  bonusValue: number;
  presenter: Presenter;
}

export function Coaster({ children, size = "6rem" }: { children: React.ReactNode; size?: string }) {
  return (
    <div className="coaster shrink-0" style={{ width: size, height: size, fontSize: `calc(${size} * 0.5)` }}>
      {children}
    </div>
  );
}

export function Stage({ m, mediaUrl, qrUrl }: { m: StageModel; mediaUrl: (id: number) => string; qrUrl: string }) {
  return (
    <div
      className="board relative flex h-full w-full flex-col overflow-hidden"
      style={{ containerType: "size", ["--u" as string]: "min(1cqh, 0.95cqw)", ...(m.section ? { ["--section" as string]: sectionStyle(m.section.name).color } : {}) }}
    >
      <div className="synth-floor" aria-hidden />
      <TopBar m={m} />
      <div className="relative min-h-0 flex-1">
        <Body m={m} mediaUrl={mediaUrl} qrUrl={qrUrl} />
      </div>
    </div>
  );
}

function TopBar({ m }: { m: StageModel }) {
  const answered = m.view.type === "item" && m.question?.kind === "question" ? m.question.answeredCount : undefined;
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-[2cqw] px-[3cqw] pt-[calc(2*var(--u))] text-chalk-dim" style={{ fontSize: "calc(2.6*var(--u))" }}>
      <span className="flex min-w-0 items-center gap-[1cqw] truncate font-sign font-bold tracking-wide text-chalk">
        {m.section ? <SectionChip name={m.section.name} style={{ fontSize: "calc(3.2*var(--u))" }} /> : m.view.type === "lobby" ? null : (m.roundTitle ?? m.editionTitle)}
        {m.section?.subtitle && <span className="truncate font-body font-normal text-chalk-dim">{m.section.subtitle}</span>}
      </span>
      <span className="flex items-center gap-[1.5cqw]">
        {answered !== undefined && m.teamCount > 0 && (
          <span className={`rounded-full px-[1.4cqw] py-[calc(0.5*var(--u))] ${answered >= m.teamCount ? "bg-moss text-bottle-deep" : "bg-walnut text-chalk"}`}>
            Odgovorilo {answered}/{m.teamCount}
          </span>
        )}
        {m.timerLeft !== null && (
          <span
            className={`rounded-xl px-[1.6cqw] font-sign font-black tabular-nums ${m.timerLeft <= 10 ? "animate-pulse bg-mat text-chalk" : "bg-walnut text-brass"}`}
            style={{ fontSize: "calc(5.5*var(--u))" }}
            aria-live="polite"
          >
            {Math.floor(m.timerLeft / 60)}:{String(m.timerLeft % 60).padStart(2, "0")}
          </span>
        )}
      </span>
      {/* The lobby already shows the code big; elsewhere it stays in the corner for latecomers. */}
      <span className="text-right">
        {m.view.type !== "lobby" && (
          <>
            Kod sobe <b className="font-sign text-brass">{m.code}</b>
          </>
        )}
      </span>
    </div>
  );
}

/** The revealed answer, with the teams that got it: the moment the room reacts to. */
function RevealBox({ q, big }: { q: PublicQuestion; big: boolean }) {
  const correct = q.correctTeams;
  return (
    <div className="pop-in w-full rounded-2xl border-4 border-brass bg-bottle-deep/80 px-[2.5cqw] py-[calc(1.6*var(--u))]">
      <p className="m-0 font-sign font-black leading-none text-brass" style={{ fontSize: big ? "calc(9*var(--u) * var(--fit, 1))" : "calc(7*var(--u) * var(--fit, 1))" }}>
        {q.answer ?? "—"}
      </p>
      {q.bonusAnswer && (
        <p className="m-0 mt-(--u) text-chalk" style={{ fontSize: "calc(3.6*var(--u) * var(--fit, 1))" }}>
          Bonus: <b>{q.bonusAnswer}</b>
        </p>
      )}
      {correct && correct.length > 0 && (
        <p className="m-0 mt-[calc(1.2*var(--u))] text-chalk" style={{ fontSize: "calc(3*var(--u) * var(--fit, 1))" }}>
          Pogodili:{" "}
          {correct.map((c) => (
            <span key={c.name} className="mr-[0.8cqw] inline-block rounded-full bg-moss px-[1.2cqw] text-bottle-deep">
              {c.name}
              {c.points < (q.maxPoints ?? 1) ? ` ${fmtPoints(c.points)}` : ""}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function Body({ m, mediaUrl, qrUrl }: { m: StageModel; mediaUrl: (id: number) => string; qrUrl: string }) {
  const v = m.view;
  switch (v.type) {
    case "lobby":
      return <Lobby m={m} qrUrl={qrUrl} />;
    case "round":
      return (
        <div className="flex h-full flex-col justify-center px-[6cqw]">
          <h1 className="m-0 font-sign font-black leading-none" style={{ fontSize: "calc(18*var(--u))" }}>
            {m.roundTitle}
          </h1>
          <ol className="mt-[calc(5*var(--u))] flex flex-wrap gap-x-[2.5cqw] gap-y-[calc(2.5*var(--u))] p-0" style={{ fontSize: "calc(4.2*var(--u))" }}>
            {m.roundSections.map((s) => (
              <li key={s.id} className="flex list-none items-center gap-[0.8cqw]">
                <SectionChip name={s.name} />
                {s.jokerAllowed && <span className="text-brass" style={{ fontSize: "calc(2.8*var(--u))" }}>džoker</span>}
              </li>
            ))}
          </ol>
        </div>
      );
    case "section":
      return m.sectionIntro ? (
        <div className="grid h-full place-items-center px-[4cqw] pb-[calc(3*var(--u))]">
          <div style={{ width: `min(100%, calc(calc(84*var(--u)) * ${m.sectionIntro.aspect}))` }}>
            <SlideView layout={m.sectionIntro} mediaUrl={mediaUrl} />
          </div>
        </div>
      ) : (
        <div className="flex h-full flex-col justify-center px-[6cqw]">
          <h1 className="m-0 font-sign font-black leading-none" style={{ fontSize: "calc(20*var(--u))", color: sectionStyle(m.section?.name).color }}>
            {m.section?.name}
          </h1>
          {m.section?.subtitle && <p style={{ fontSize: "calc(5*var(--u))" }}>{m.section.subtitle}</p>}
        </div>
      );
    case "item":
    case "reveal":
      return m.question ? <QuestionBody q={m.question} reveal={v.type === "reveal"} mediaUrl={mediaUrl} playingAudio={m.playingAudio} bonusValue={m.bonusValue} presenter={m.presenter} /> : null;
    case "locked":
      return (
        <WithHostess who={m.presenter} mood="wow" say="Olovke dole, ekipe!">
        <div className="flex h-full flex-col items-start justify-center gap-[calc(3*var(--u))] px-[6cqw]">
          <Lock className="text-mat" style={{ width: "calc(12*var(--u))", height: "calc(12*var(--u))" }} aria-hidden />
          <h1 className="m-0 font-sign font-black leading-none" style={{ fontSize: "calc(14*var(--u))" }}>
            Predaja je zaključana
          </h1>
          <p className="m-0 text-chalk-dim" style={{ fontSize: "calc(4*var(--u))" }}>
            {m.section?.name} — odgovori su sačuvani. Sledi objava rešenja.
          </p>
        </div>
        </WithHostess>
      );
    case "answers": {
      const st = sectionStyle(m.section?.name);
      return (
        <WithHostess who={m.presenter} mood="happy" say="Da vidimo ko je bio u pravu!">
        <div className="flex h-full flex-col justify-center gap-[calc(3*var(--u))] px-[6cqw]" style={{ background: `radial-gradient(ellipse at 20% 50%, ${tint(st.color, 0.18)}, transparent 70%)` }}>
          <p className="m-0 font-sign font-bold text-chalk-dim" style={{ fontSize: "calc(6*var(--u))" }}>
            Rešenja
          </p>
          <h1 className="m-0 flex items-center gap-[3cqw] font-sign font-black leading-none" style={{ fontSize: "calc(16*var(--u))", color: st.color }}>
            <st.Icon style={{ width: "calc(14*var(--u))", height: "calc(14*var(--u))" }} aria-hidden />
            {m.section?.name}
          </h1>
        </div>
        </WithHostess>
      );
    }
    case "scores":
      return m.scoreboard ? <ScoreBody sb={m.scoreboard} /> : null;
    case "blank":
      return null;
  }
}

function QuestionBody({ q, reveal, mediaUrl, playingAudio, bonusValue, presenter }: { q: PublicQuestion; reveal: boolean; mediaUrl: (id: number) => string; playingAudio: boolean; bonusValue: number; presenter: Presenter }) {
  const visuals = q.displayMode === "slide" ? q.layouts : q.layouts.slice(1).filter((l) => l.elements.some((e) => e.kind === "image" || e.kind === "missing"));
  const lines = displayLines(stripNumber(q.text));
  const fitRef = useFitText([q.id, q.text, reveal, playingAudio]);
  if (q.displayMode === "slide" && q.layouts[0]) {
    // The original slide carries the question (emoji, rebus…): give it the whole screen.
    return (
      <div className="flex h-full gap-[2.5cqw] px-[4cqw] pt-[calc(2*var(--u))] pb-[calc(3*var(--u))]">
        <div className="flex flex-col gap-[calc(3*var(--u))]">
          {q.number && <Coaster size="calc(13*var(--u))">{q.number}</Coaster>}
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-[calc(2*var(--u))]">
          <div className="min-h-0" style={{ width: `min(100%, calc(${reveal ? 66 : 84}cqh * ${q.layouts[0].aspect}))` }}>
            <SlideView layout={q.layouts[0]} mediaUrl={mediaUrl} />
          </div>
          {reveal && <RevealBox q={q} big={false} />}
        </div>
      </div>
    );
  }
  const textSize = visuals.length ? "calc(5*var(--u))" : lines.join(" ").length > 220 ? "calc(5.4*var(--u))" : lines.join(" ").length > 120 ? "calc(6.6*var(--u))" : "calc(8*var(--u))";
  if (q.kind === "question" && visuals.length === 0 && presenter !== "none") {
    return <HostedQuestion q={q} lines={lines} reveal={reveal} playingAudio={playingAudio} bonusValue={bonusValue} who={presenter} />;
  }
  return (
    <div className={`grid h-full grid-rows-[minmax(0,1fr)] gap-[3cqw] px-[4cqw] pt-[calc(3*var(--u))] pb-[calc(4*var(--u))] ${visuals.length ? (lines.join(" ").length < 60 ? "grid-cols-[minmax(0,0.6fr)_minmax(0,1.6fr)]" : "grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]") : "grid-cols-1"}`}>
      <div ref={fitRef} className="flex min-h-0 flex-col gap-[calc(3*var(--u))] overflow-hidden">
        <div className="flex items-start gap-[2.5cqw]">
          {q.number && <Coaster size="calc(13*var(--u))">{q.number}</Coaster>}
          {q.kind === "question" && q.displayMode !== "slide" && (
            <div className="min-w-0 font-bold leading-[1.18] wrap-break-word text-chalk" style={{ fontSize: `calc(${textSize} * var(--fit, 1))` }}>
              {lines.map((l, i) => (
                <p key={i} className="m-0">
                  {l}
                </p>
              ))}
            </div>
          )}
          {q.kind === "info" && (
            <div className="font-bold leading-tight" style={{ fontSize: "calc(5*var(--u) * var(--fit, 1))" }}>
              {lines.map((l, i) => (
                <p key={i} className="m-0">
                  {l}
                </p>
              ))}
            </div>
          )}
        </div>
        {q.bonusText && (
          <p className="m-0 rounded-xl bg-walnut/80 px-[2cqw] py-[calc(1.5*var(--u))] text-chalk" style={{ fontSize: "calc(3.6*var(--u) * var(--fit, 1))" }}>
            <b className="text-brass">Bonus ({fmtPoints(bonusValue)}):</b> {q.bonusText}
          </p>
        )}
        {playingAudio && (
          <p className="m-0 flex items-center gap-3 text-brass" style={{ fontSize: "calc(4*var(--u) * var(--fit, 1))" }}>
            <Music style={{ width: "calc(5*var(--u))", height: "calc(5*var(--u))" }} aria-hidden /> Slušajte…
          </p>
        )}
        {reveal && (
          <div className="mt-auto">
            <RevealBox q={q} big />
          </div>
        )}
      </div>
      {visuals.length > 0 && (
        <div className="flex min-h-0 flex-col items-center justify-center gap-[calc(2*var(--u))]">
          {visuals.map((l, i) => (
            <div key={i} className="min-h-0" style={{ width: `min(100%, calc(${84 / visuals.length}cqh * ${l.aspect}))` }}>
              <SlideView layout={l} mediaUrl={mediaUrl} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Width of the hostess column: a third of a tall box, never more than a quarter of the width. */
const HOSTESS_W = "min(24cqw, calc(58*var(--u)))";

/**
 * A text question "read" by the hostess: the question types out in her speech bubble while she
 * talks, then she waits with a smile; on reveal she beams if someone got it, or gasps if nobody did.
 */
function HostedQuestion({ q, lines, reveal, playingAudio, bonusValue, who }: { q: PublicQuestion; lines: string[]; reveal: boolean; playingAudio: boolean; bonusValue: number; who: PresenterId }) {
  const full = lines.join("\n");
  const shown = useTypewriter(reveal ? "" : full);
  const typed = reveal ? full.length : shown;
  const fitRef = useFitText([q.id, q.text, reveal, playingAudio]);
  const mood: HostMood = reveal ? ((q.correctTeams?.length ?? 0) > 0 ? "happy" : "wow") : typed < full.length ? "talk" : "smile";
  const textSize = full.length > 220 ? "calc(5.2*var(--u))" : full.length > 120 ? "calc(6.2*var(--u))" : "calc(7.4*var(--u))";
  let offset = 0;
  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)] gap-[2cqw] pt-[calc(3*var(--u))] pl-[4cqw]" style={{ gridTemplateColumns: `minmax(0,1fr) ${HOSTESS_W}` }}>
      <div ref={fitRef} className="flex min-h-0 flex-col gap-[calc(3*var(--u))] overflow-hidden pr-[calc(4*var(--u))] pb-[calc(4*var(--u))]">
        <div className="flex items-start gap-[2cqw]">
          {q.number && <Coaster size="calc(13*var(--u))">{q.number}</Coaster>}
          <div
            className="relative min-w-0 flex-1 rounded-[calc(4*var(--u))] bg-chalk px-[calc(4*var(--u))] py-[calc(3*var(--u))] font-bold leading-[1.18] text-bottle-deep shadow-2xl shadow-black/40"
            style={{ fontSize: `calc(${textSize} * var(--fit, 1))` }}
          >
            {lines.map((l, i) => {
              const start = offset;
              offset += l.length + 1;
              const n = Math.max(0, Math.min(l.length, typed - start));
              return (
                <p key={i} className="m-0">
                  {l.slice(0, n)}
                  <span className="opacity-0">{l.slice(n)}</span>
                </p>
              );
            })}
            {/* speech-bubble tail pointing at the hostess */}
            <span
              className="absolute bg-chalk"
              style={{ right: "calc(-3.5*var(--u))", bottom: "calc(5*var(--u))", width: "calc(4*var(--u))", height: "calc(6*var(--u))", clipPath: "polygon(0 0, 100% 75%, 0 100%)" }}
              aria-hidden
            />
          </div>
        </div>
        {q.bonusText && (
          <p className="m-0 rounded-xl bg-walnut/80 px-[2cqw] py-[calc(1.5*var(--u))] text-chalk" style={{ fontSize: "calc(3.6*var(--u) * var(--fit, 1))" }}>
            <b className="text-brass">Bonus ({fmtPoints(bonusValue)}):</b> {q.bonusText}
          </p>
        )}
        {playingAudio && (
          <p className="m-0 flex items-center gap-3 text-brass" style={{ fontSize: "calc(4*var(--u) * var(--fit, 1))" }}>
            <Music style={{ width: "calc(5*var(--u))", height: "calc(5*var(--u))" }} aria-hidden /> Slušajte…
          </p>
        )}
        {reveal && (
          <div className="mt-auto">
            <RevealBox q={q} big />
          </div>
        )}
      </div>
      <PresenterFigure
        who={who}
        mood={mood}
        turn={-0.3}
        // Glance at the question right away, then again every 10 s while it is shown.
        headLook={{ yaw: -0.78, cue: reveal ? null : q.id, repeatSeconds: 10 }}
        style={{ width: "100%", height: "100%", aspectRatio: "auto" }}
      />
    </div>
  );
}

/** The hostess beside a whole screen, with a short line in a bubble above her. */
function WithHostess({ who, mood, say, children }: { who: Presenter; mood: HostMood; say: string; children: React.ReactNode }) {
  if (who === "none") return <>{children}</>;
  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)]" style={{ gridTemplateColumns: `minmax(0,1fr) ${HOSTESS_W}` }}>
      <div className="min-h-0">{children}</div>
      <div className="flex min-h-0 flex-col items-center justify-end">
        <p
          className="pop-in relative m-0 mr-[2cqw] rounded-[calc(3*var(--u))] bg-chalk px-[calc(2.5*var(--u))] py-[calc(1.5*var(--u))] text-center font-sign font-black leading-tight text-bottle-deep"
          style={{ fontSize: "calc(4.4*var(--u))" }}
        >
          {say}
        </p>
        <PresenterFigure who={who} mood={mood} turn={-0.3} style={{ width: "100%", minHeight: 0, flex: "1 1 0", aspectRatio: "auto" }} />
      </div>
    </div>
  );
}

/**
 * Shrinks the question text (via --fit, 1 = designed size) until the column holding it no longer
 * overflows: long questions, bonus lines and the revealed answer must all stay on screen, at any
 * screen size. Re-measured when the box resizes or the webfont arrives.
 */
/** Scales `--fit` so the content fills its box: shrinks to fit, and grows up to `max` when there is room. */
function useFitText(deps: unknown[], max = 1) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The box is a flex column: needed height = children's layout heights + gaps. offsetHeight
    // ignores transforms, so entry animations (pop-in on the revealed answer) never count as overflow.
    const fits = () => {
      const kids = Array.from(el.children) as HTMLElement[];
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
      const need =
        kids.reduce((sum, k) => {
          const cs = getComputedStyle(k);
          return sum + k.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
        }, 0) +
        gap * Math.max(0, kids.length - 1);
      // A long single word (e.g. a one-word answer) overflows its own paragraph sideways.
      const wide = Array.from(el.querySelectorAll("p, h1")).some((p) => p.scrollWidth > p.clientWidth + 1);
      // Headings may cap their line count (data-max-lines) so a big title never stacks word by word.
      const tooTall = Array.from(el.querySelectorAll<HTMLElement>("[data-max-lines]")).some(
        (h) => h.offsetHeight > Number(h.dataset.maxLines) * parseFloat(getComputedStyle(h).lineHeight) + 1,
      );
      return need <= el.clientHeight + 1 && !wide && !tooTall;
    };
    const measure = () => {
      el.style.setProperty("--fit", String(max));
      if (fits()) return;
      let lo = 0.25;
      let hi = max;
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2;
        el.style.setProperty("--fit", String(mid));
        if (fits()) lo = mid;
        else hi = mid;
      }
      el.style.setProperty("--fit", String(lo));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/** Joker status in score tables: the section where it was played, or "nije iskorišćen". */
export function JokerMark({ jokers }: { jokers: string[] | undefined }) {
  if (!jokers?.length) return <span className="text-chalk-dim">nije iskorišćen</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {jokers.map((name, i) => (
        <SectionChip key={i} name={name} />
      ))}
    </span>
  );
}

/** "https://host/p/ABCD" → "host/ABCD": the short form players can type (both routes work). */
const shortLink = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/p\/([A-Za-z]{4})\/?$/, "/$1");

/** Lobby: brand, join link and the teams in the room beside a big QR code; text shrinks to fit any screen shape. */
function Lobby({ m, qrUrl }: { m: StageModel; qrUrl: string }) {
  const fitRef = useFitText([m.teamCount, m.teamNames.join("|"), m.joinUrl, m.editionTitle]);
  const u = (n: number) => `calc(${n}*var(--u) * var(--fit, 1))`;
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(0,1fr)] gap-[4cqw] px-[6cqw] py-[calc(4*var(--u))] portrait-box:grid-cols-1 portrait-box:grid-rows-[auto_minmax(0,1fr)] portrait-box:gap-[3cqh]">
      <div ref={fitRef} className="flex min-h-0 flex-col justify-center overflow-hidden portrait-box:order-1 portrait-box:justify-start">
        <h1 data-max-lines="2" className="sunset-text m-0 self-start font-sign font-black leading-[0.95] text-balance" style={{ fontSize: u(16) }}>
          To je samo igra
        </h1>
        <p className="m-0 text-chalk-dim" style={{ fontSize: u(3.4), marginTop: u(2) }}>
          {m.editionTitle?.split(" · ")[0]}
        </p>
        <p className="m-0 text-chalk" style={{ fontSize: u(4.4), marginTop: u(4) }}>
          Skenirajte kod ili otvorite <b className="wrap-anywhere text-brass">{shortLink(m.joinUrl)}</b>
        </p>
        {/* The room code on its own line, big enough to read from a phone preview or across the room. */}
        <p className="m-0 flex items-baseline text-chalk-dim" style={{ fontSize: u(4.4), marginTop: u(2), gap: u(2) }}>
          Kod sobe
          <b className="font-sign leading-none font-black tracking-wider text-brass" style={{ fontSize: u(11) }}>
            {m.code}
          </b>
        </p>
        {m.teamCount === 0 ? (
          <p className="m-0 text-chalk-dim" style={{ fontSize: u(4), marginTop: u(4) }}>
            Još nijedna ekipa nije ušla.
          </p>
        ) : (
          <div style={{ marginTop: u(4) }}>
            <p className="m-0 font-bold text-chalk-dim" style={{ fontSize: u(3.6) }}>
              Ekipe u sobi ({m.teamCount})
            </p>
            <ul className="m-0 flex list-none flex-wrap p-0" style={{ marginTop: u(1.6), gap: u(1.6) }} aria-label="Ekipe u sobi">
              {m.teamNames.map((name, i) => {
                const c = sectionStyle(null, i).color;
                return (
                  <li
                    key={name}
                    className="pop-in max-w-full truncate rounded-full font-sign font-black leading-tight"
                    style={{
                      fontSize: u(m.teamCount > 12 ? 4.2 : 6),
                      padding: "0.35em 0.9em",
                      color: c,
                      background: tint(c, 0.16),
                      boxShadow: `inset 0 0 0 0.12em ${tint(c, 0.6)}`,
                    }}
                  >
                    {name}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <div className="flex min-h-0 items-center justify-center">
        <img
          src={qrUrl}
          alt={`QR kod za ulazak: ${m.joinUrl}`}
          className="aspect-square max-h-full max-w-full rounded-2xl"
          style={{ width: "min(calc(55*var(--u)), 42cqw)" }}
        />
      </div>
    </div>
  );
}

/** Medal colour for the top three places; everyone else gets a plain felt badge. */
export function medal(rank: number): { bg: string; fg: string } {
  if (rank === 1) return { bg: "var(--color-brass)", fg: "var(--color-bottle-deep)" };
  if (rank === 2) return { bg: "#c9cfd6", fg: "var(--color-bottle-deep)" };
  if (rank === 3) return { bg: "#c98a55", fg: "var(--color-bottle-deep)" };
  return { bg: "var(--color-felt)", fg: "var(--color-chalk)" };
}

export const isFinalBoard = (sb: ScoreboardSnapshot) => /konačn/i.test(sb.label);

const CONFETTI_COLORS = ["#ff4fa3", "#39e6ff", "#ffb347", "#35e0b8", "#b14bff", "#fff3f8"];

/** A short burst of falling confetti for the winners (hidden with reduced motion). */
export function Confetti({ pieces = 36, piece, fall }: { pieces?: number; piece?: string; fall?: string }) {
  return (
    <div className="confetti pointer-events-none absolute inset-0 overflow-hidden" style={{ ["--piece" as string]: piece, ["--fall" as string]: fall }} aria-hidden>
      {Array.from({ length: pieces }, (_, i) => (
        <span
          key={i}
          className="confetti-piece"
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            animationDelay: `${((i * 0.29) % 3).toFixed(2)}s`,
            animationDuration: `${3.2 + ((i * 0.53) % 2.4)}s`,
            ["--spin" as string]: `${(i % 2 ? 1 : -1) * (360 + ((i * 47) % 360))}deg`,
          }}
        />
      ))}
    </div>
  );
}

function ScoreBody({ sb }: { sb: ScoreboardSnapshot }) {
  const rows = sb.rows;
  const final = isFinalBoard(sb) && rows.length > 0;
  const winners = rows.filter((r) => r.rank === 1);
  // Few teams leave the board mostly empty: let rows grow (up to 1.9×) so names and points stay readable,
  // also in the small TV preview on the host's phone.
  const listRef = useFitText([sb.publishedAt, rows.length, final], 1.9);
  const cols = `calc(6*var(--u)*var(--fit,1)) minmax(0,1fr) ${sb.roundTitles.map(() => "calc(10*var(--u)*var(--fit,1))").join(" ")} calc(11*var(--u)*var(--fit,1))`;
  return (
    <div className="relative flex h-full min-h-0 flex-col px-[5cqw] pt-(--u) pb-[calc(4*var(--u))]">
      {final && <Confetti piece="calc(1.3*var(--u))" />}
      <h1 className="m-0 mb-[calc(2.5*var(--u))] font-sign font-black leading-none" style={{ fontSize: "calc(8*var(--u))" }}>
        {sb.label}
      </h1>
      <div className={`grid min-h-0 flex-1 gap-[3cqw] ${final ? "grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]" : "grid-cols-1"}`}>
        {final && (
          <div className="pop-in relative flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-[calc(3*var(--u))] border-[calc(0.5*var(--u))] border-brass bg-bottle-deep/80 px-[2cqw] py-[calc(3*var(--u))] text-center shadow-[0_0_calc(8*var(--u))_rgb(217_164_65/0.25)]">
            <span className="stamp grid place-items-center rounded-full bg-brass text-bottle-deep" style={{ width: "calc(17*var(--u))", height: "calc(17*var(--u))" }}>
              <Trophy style={{ width: "calc(9*var(--u))", height: "calc(9*var(--u))" }} aria-hidden />
            </span>
            <p className="m-0 mt-[calc(2*var(--u))] text-chalk-dim" style={{ fontSize: "calc(3.4*var(--u))" }}>
              {winners.length > 1 ? "Pobednici su" : "Pobednik je"}
            </p>
            {winners.map((w) => (
              <p key={w.teamId} className="m-0 max-w-full font-sign font-black leading-[0.95] wrap-break-word text-brass" style={{ fontSize: `calc(${winners.length > 1 ? 7 : 11}*var(--u))` }}>
                {w.name}
              </p>
            ))}
            <p className="m-0 mt-[calc(1.5*var(--u))] font-sign font-black text-chalk" style={{ fontSize: "calc(5*var(--u))" }}>
              {fmtPoints(winners[0]!.total)} <span className="font-body font-normal text-chalk-dim" style={{ fontSize: "0.55em" }}>{pointsWord(winners[0]!.total)}</span>
            </p>
          </div>
        )}
        <div ref={listRef} role="list" aria-label={sb.label} className="flex min-h-0 flex-col gap-(--u) overflow-hidden tabular-nums">
          <div aria-hidden className="grid items-end gap-x-[1.2cqw] px-[1.5cqw] text-chalk-dim" style={{ gridTemplateColumns: cols, fontSize: "calc(2.4*var(--u) * min(var(--fit, 1), 1.25))" }}>
            <span />
            <span>Ekipa</span>
            {sb.roundTitles.map((t) => (
              <span key={t.key} className="text-right leading-tight">
                {t.title}
              </span>
            ))}
            <span className="text-right">Ukupno</span>
          </div>
          {rows.map((r, i) => {
            const m = medal(r.rank);
            const top = r.rank === 1;
            return (
              <div
                key={r.teamId}
                role="listitem"
                className={`pop-in grid items-center gap-x-[1.2cqw] rounded-[calc(1.6*var(--u))] px-[1.5cqw] py-[calc(0.9*var(--u))] ${top ? "bg-brass/15 ring-2 ring-brass/60" : "bg-bottle-deep/55 ring-1 ring-chalk/10"}`}
                style={{ gridTemplateColumns: cols, fontSize: "calc(3.6*var(--u) * var(--fit, 1))", animationDelay: `${Math.min(i, 12) * 60}ms` }}
              >
                <span className="grid aspect-square w-[1.6em] place-items-center rounded-full font-sign font-black" style={{ background: m.bg, color: m.fg }}>
                  {r.rank}
                </span>
                <span className="min-w-0">
                  <p className={`m-0 leading-tight font-bold ${top ? "text-brass" : ""}`}>{r.name}</p>
                  {r.jokers.length > 0 && (
                    <span className="block" style={{ fontSize: "0.55em" }}>
                      <JokerMark jokers={r.jokers} />
                    </span>
                  )}
                </span>
                {sb.roundTitles.map((t) => (
                  <span key={t.key} className="text-right text-chalk-dim">
                    {fmtPoints(r.rounds[t.key])}
                  </span>
                ))}
                <span className={`text-right font-sign font-black ${top ? "text-brass" : ""}`} style={{ fontSize: "1.3em" }}>
                  {fmtPoints(r.total)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
