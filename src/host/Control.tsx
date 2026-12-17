import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  DoorClosed,
  Ellipsis,
  ExternalLink,
  Copy,
  EyeOff,
  QrCode,
  Share2,
  Headphones,
  ListOrdered,
  Lock,
  MonitorPlay,
  Pause,
  Play,
  RotateCcw,
  Square,
  Timer,
  Trophy,
  Tv,
  Unlock,
  Users,
} from "lucide-react";
import type { EditionFull, HostView, Presenter, PublicQuestion, QuestionFull, ScoreboardSnapshot, Step, TvStatus } from "../../shared/types";
import { timerSecondsLeft } from "../../shared/display";
import { savePresenter, savedPresenter } from "../lib/presenter";
import { api, roomMediaUrl } from "../lib/api";
import { emit, useNow, useRoomView } from "../lib/socket";
import { fmtPoints } from "../lib/text";
import { JokerMark, medal, Stage, type StageModel } from "../components/Stage";
import { HostHeader } from "./HostApp";
import { askConfirm, askText } from "../components/Dialog";
import { buildLookup, stepLabel, type Lookup } from "./steps";
import { sectionStyle, tint } from "../lib/sectionStyle";
import { QuestionScoreCard, Scoring } from "./Scoring";

type Panel = "score" | "teams" | "table" | "rules";
/** Below xl only one pane is shown at a time, picked in the bottom tab bar. */
type MobileTab = "live" | "flow" | "score" | "teams" | "more";

export function Control({ code, navigate }: { code: string; navigate: (to: string) => void }) {
  const join = useCallback(() => emit("host:join", { code }), [code]);
  const { view, connected, error, closed } = useRoomView<HostView>(join);
  const [ed, setEd] = useState<EditionFull | null>(null);
  const [panel, setPanel] = useState<Panel>("score");
  const [flash, setFlash] = useState<string | null>(null);
  const [jump, setJump] = useState<number | null>(null);
  const [tab, setTab] = useState<MobileTab>("live");
  const [preview, setPreview] = useState(false);
  const now = useNow(view?.serverNow);

  useEffect(() => {
    if (view?.editionId && (!ed || ed.id !== view.editionId)) api<EditionFull>(`/editions/${view.editionId}`).then(setEd, () => {});
  }, [view?.editionId, ed]);

  const act = useCallback(async (a: Record<string, unknown>) => {
    const r = await emit("host:action", a);
    if (!r.ok) setFlash(r.error);
    else setFlash(null);
    return r.ok;
  }, []);

  const L = useMemo(() => (ed ? buildLookup(ed) : null), [ed]);

  // The presenter picked on the home page goes to this room once, when it is first opened.
  const roomRules = view?.state.rules;
  // The latest pick (home page or "Pravila", both saved on this device) always wins: entering a
  // room brings the presenter the host chose. One attempt per room and choice, so a refusal cannot loop.
  const presenterTried = useRef("");
  useEffect(() => {
    if (!roomRules) return;
    const p = savedPresenter();
    const key = `${code}:${p}`;
    if ((roomRules.presenter ?? "marisol") === p || presenterTried.current === key) return;
    presenterTried.current = key;
    void act({ type: "rules", rules: { presenter: p } });
  }, [roomRules, code, act]);

  // Arrow keys move through the flow when focus is not in a text field.
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Only bare, single presses: a held key, Alt+← (browser back) or a key meant for a
      // control (text field, list, menu) must never move the game.
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [role=listbox], [contenteditable=true]")) return;
      if (e.key === "ArrowRight") void actRef.current({ type: "next" });
      if (e.key === "ArrowLeft") void actRef.current({ type: "prev" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (closed) return <Msg>Soba {code} je zatvorena.</Msg>;
  if (error && !view) return <Msg>{error}</Msg>;
  if (!view || !ed || !L) return <Msg>Povezivanje sa sobom {code}…</Msg>;

  const st = view.state;
  const cur = view.steps[st.stepIndex];
  const jumpStep = jump !== null && jump !== st.stepIndex ? view.steps[jump] : undefined;
  const next = jumpStep ?? view.steps[st.stepIndex + 1];
  const curSectionId = sectionOf(cur, L);
  const win = curSectionId !== null ? st.windows[curSectionId] : undefined;
  const curQ = st.view.type === "item" || st.view.type === "reveal" ? L.q.get(st.view.questionId)?.q : undefined;
  const model = stageFromHost(view, ed, L, now);
  const reached = furthestStep(view.steps, st);
  const behind = reached > st.stepIndex + 1;
  const lockedQuestion = cur?.type === "item" && curQ?.kind === "question" && win?.locked;
  const nextSectionId = next ? sectionOf(next, L) : null;
  const nextSection = nextSectionId !== null ? L.s.get(nextSectionId) : undefined;
  const nextStyle = nextSection ? sectionStyle(nextSection.name) : { color: "#ff4fa3", Icon: Timer };

  return (
    <div className="board flex min-h-full flex-col">
      <HostHeader title={`Soba ${code}`} navigate={navigate}>
        <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm ${connected ? "bg-felt" : "bg-mat"}`} role="status">
          <span className={`h-2 w-2 rounded-full ${connected ? "bg-moss" : "bg-chalk"}`} aria-hidden />
          <span className={connected ? "sr-only sm:not-sr-only" : ""}>{connected ? "Povezano" : "Veza prekinuta"}</span>
        </span>
        <button
          className="btn btn-ghost px-3"
          onClick={() => void confirmNewGame(act)}
          aria-label="Resetuj kviz"
          title="Briše sve odgovore, bodove i džokere i vraća kviz na početak. Ekipe ostaju u sobi."
        >
          <RotateCcw className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Resetuj kviz</span>
        </button>
        <InviteButton code={code} />
        <a className="btn btn-ghost px-3" href={`/tv/${code}`} target="_blank" rel="noreferrer" aria-label="Otvori TV ekran" title="Otvori TV ekran">
          <ExternalLink className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Otvori TV ekran</span>
        </a>
      </HostHeader>
      {flash && (
        <p role="alert" className="mx-3 mt-3 rounded-lg bg-mat px-3 py-2 sm:mx-5">
          {flash}
        </p>
      )}
      <div className="grid flex-1 gap-4 p-3 pb-24 sm:gap-5 sm:p-5 sm:pb-24 xl:grid-cols-[18rem_minmax(0,1fr)_minmax(0,1.05fr)] xl:pb-5">
        <FlowList
          className={tab === "flow" ? "" : "hidden xl:block"}
          view={view}
          steps={view.steps}
          index={st.stepIndex}
          pending={jump}
          L={L}
          onGo={(i) => {
            if (Math.abs(i - st.stepIndex) <= 1) {
              setJump(null);
              void act({ type: "goto", index: i });
            } else setJump(i);
          }}
          onCancel={() => setJump(null)}
        />

        <section className={`flex min-w-0 flex-col gap-3 sm:gap-4 ${tab === "live" ? "" : "hidden xl:flex"}`}>
          <div>
            <button
              className="btn btn-ghost w-full justify-between xl:hidden"
              onClick={() => setPreview((p) => !p)}
              aria-expanded={preview}
            >
              <span className="flex items-center gap-2">
                <MonitorPlay className="h-4 w-4" aria-hidden /> {preview ? "Sakrij pregled TV-a" : "Pregled TV-a"}
              </span>
              <ChevronDown className={`h-4 w-4 transition-transform ${preview ? "rotate-180" : ""}`} aria-hidden />
            </button>
            <p className="m-0 mb-1 hidden text-sm text-chalk-dim xl:block">Sada na TV-u</p>
            <div className={`mt-2 overflow-hidden rounded-xl ring-1 ring-chalk/15 xl:mt-0 xl:block ${preview ? "" : "hidden"}`} style={{ aspectRatio: "16 / 9" }}>
              <Stage m={model} mediaUrl={(id) => roomMediaUrl(code, id)} qrUrl={`/api/rooms/${code}/qr.svg`} />
            </div>
          </div>

          {model.view.type === "scores" && model.scoreboard && <PhoneBoard sb={model.scoreboard} />}

          {(behind || lockedQuestion) && !jumpStep && (
            <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-brass/15 p-3 ring-1 ring-brass/50">
              <p className="m-0 min-w-0 flex-1 text-sm">
                {behind ? (
                  <>
                    Vratili ste se unazad. Igra je stigla do: <b>{stepLabel(view.steps[reached]!, L)}</b>.
                  </>
                ) : null}
                {behind && lockedQuestion ? " " : null}
                {lockedQuestion ? "Predaja ove oblasti je zaključana, pa vreme ne teče i ekipe ne mogu da menjaju odgovore." : null}
              </p>
              {behind && (
                <button className="btn btn-brass" onClick={() => act({ type: "goto", index: reached })}>
                  Vrati se tamo
                </button>
              )}
            </div>
          )}

          <div className={`panel relative overflow-hidden p-3 pl-4 sm:p-4 sm:pl-5 ${jumpStep ? "ring-2 ring-brass" : ""}`}>
            <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: nextStyle.color }} aria-hidden />
            {next ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full px-2.5 py-0.5 font-bold ${jumpStep ? "bg-brass text-bottle-deep" : "bg-brass/15 text-brass"}`}>
                    {jumpStep ? "Skok preko više koraka — potvrdite" : "Sledeći klik"}
                  </span>
                  {nextSection && (
                    <span className="inline-flex items-center gap-1 font-sign text-sm font-bold" style={{ color: nextStyle.color }}>
                      <nextStyle.Icon className="h-3.5 w-3.5" aria-hidden /> {nextSection.name}
                    </span>
                  )}
                </div>
                <p className="m-0 mt-1.5 line-clamp-2 font-sign text-xl leading-tight font-black sm:line-clamp-none sm:text-2xl">{stepLabel(next, L)}</p>
                {next.type === "reveal" && (() => {
                  const undecided = view.teams.filter((t) => view.scores.find((x) => x.teamId === t.id && x.questionId === next.questionId)?.base == null);
                  return undecided.length > 0 ? (
                    <p className="m-0 mt-2 rounded-lg bg-brass/15 px-2 py-1 text-sm text-brass">
                      Bez bodova: {undecided.map((t) => t.name).join(", ")}. Dodelite ih pre objave.
                    </p>
                  ) : null;
                })()}
              </>
            ) : (
              <p className="m-0">Kraj toka. Po potrebi aktivirajte produžetke u kartici „Tabela“.</p>
            )}
            {jumpStep ? (
              <div className="mt-3 flex gap-2">
                <button className="btn btn-ghost" onClick={() => setJump(null)}>Otkaži</button>
                <button
                  className="btn btn-brass flex-1 text-lg"
                  onClick={async () => {
                    const target = jump!;
                    setJump(null);
                    await act({ type: "goto", index: target });
                  }}
                >
                  Pređi na ovaj korak
                </button>
              </div>
            ) : (
            <div className="mt-3 flex gap-2 sm:justify-end">
              <button className="btn btn-ghost" onClick={() => act({ type: "prev" })} disabled={st.stepIndex === 0} aria-label="Prethodni korak">
                <ChevronLeft className="h-5 w-5" aria-hidden /> Nazad
              </button>
              <button className="btn btn-brass flex-1 justify-center text-lg sm:min-w-44 sm:flex-none" onClick={() => act({ type: "next" })} disabled={!next}>
                Dalje <ChevronRight className="h-5 w-5" aria-hidden />
              </button>
            </div>
            )}
          </div>

          <div className="panel flex flex-col gap-3 p-3 sm:p-4">
            <TimerControl view={view} now={now} act={act} />
            <div className="grid grid-cols-2 gap-2 border-t border-chalk/10 pt-3 sm:flex sm:flex-wrap">
            {curSectionId !== null &&
              (win?.locked ? (
                <button className="btn btn-ghost flex-1 whitespace-nowrap px-3 text-sm sm:flex-none sm:text-base" onClick={() => act({ type: "unlock", sectionId: curSectionId })}>
                  <Unlock className="h-4 w-4" aria-hidden /> Otvori predaju
                </button>
              ) : (
                <button className="btn btn-mat flex-1 whitespace-nowrap px-3 text-sm sm:flex-none sm:text-base" onClick={() => act({ type: "lock", sectionId: curSectionId })}>
                  <Lock className="h-4 w-4" aria-hidden /> Zaključaj predaju
                </button>
              ))}
            <button className="btn btn-ghost flex-1 whitespace-nowrap px-3 text-sm sm:flex-none sm:text-base" onClick={() => act({ type: "blank" })}>
              <EyeOff className="h-4 w-4" aria-hidden /> Prazan ekran
            </button>
            </div>
          </div>

          {curQ && curQ.kind === "question" && (
            <div className="panel relative overflow-hidden border-brass/40 p-3 pl-4 sm:p-4 sm:pl-5">
              <span className="absolute inset-y-0 left-0 w-1.5 bg-brass" aria-hidden />
              <p className="m-0 text-sm text-chalk-dim">
                Rešenje <span className="hidden sm:inline">(vidi samo voditelj dok ga ne objavite)</span>
              </p>
              <p className="m-0 font-sign text-2xl font-black text-brass sm:text-3xl">{curQ.answer ?? "—"}</p>
              {curQ.bonusAnswer && <p className="m-0">Bonus: {curQ.bonusAnswer}</p>}
              {curQ.notes.length > 0 && <p className="m-0 mt-1 text-sm">Napomena: {curQ.notes.join(" ")}</p>}
              {curQ.playable.length > 0 && (
                <div className="mt-3 flex flex-col gap-2">
                  {curQ.playable.map((p) => (
                    <MediaControls key={p.mediaId} code={code} item={p} act={act} tv={view.tv} />
                  ))}
                </div>
              )}
            </div>
          )}

          {curQ && curQ.kind === "question" && view.teams.length > 0 && (() => {
            const missing = view.teams.filter((t) => !view.answers.some((a) => a.teamId === t.id && a.questionId === curQ.id && a.text.trim()));
            return (
              <div className="flex flex-col gap-2">
                {st.view.type === "item" && (
                  <p className={`m-0 rounded-xl px-3 py-2 text-sm ring-1 ${missing.length ? "bg-bottle-deep/40 ring-chalk/10" : "bg-moss/15 text-moss ring-moss/30"}`}>
                    {missing.length
                      ? `Odgovorilo ${view.teams.length - missing.length}/${view.teams.length} — čekamo: ${missing.map((t) => t.name).join(", ")}`
                      : `Sve ekipe su odgovorile (${view.teams.length}/${view.teams.length}).`}
                  </p>
                )}
                <QuestionScoreCard q={curQ} view={view} sectionId={curQ.sectionId} act={act} title="Odgovori ekipa" color={sectionStyle(L.s.get(curQ.sectionId)?.name).color} />
              </div>
            );
          })()}

          {cur?.type === "scores" && cur.final && <EndGame code={code} act={act} navigate={navigate} />}
        </section>

        <section className={`min-w-0 ${tab === "score" || tab === "teams" || tab === "more" ? "" : "hidden xl:block"}`}>
          <nav className={`${tab === "more" ? "flex" : "hidden"} flex-wrap gap-2 xl:flex`} aria-label="Paneli">
            {(
              [
                ["score", "Bodovanje"],
                ["teams", `Ekipe (${view.teams.length})`],
                ["table", "Tabela i produžeci"],
                ["rules", "Pravila"],
              ] as [Panel, string][]
            ).map(([k, l]) => (
              <button
                key={k}
                className={`btn ${panel === k ? "btn-brass" : "btn-ghost"} ${k === "score" || k === "teams" ? "hidden xl:inline-flex" : ""}`}
                onClick={() => {
                  setPanel(k);
                  setTab(k === "score" || k === "teams" ? k : "more");
                }}
                aria-pressed={panel === k}
              >
                {l}
              </button>
            ))}
          </nav>
          <div className={tab === "more" ? "mt-4" : "xl:mt-4"}>
            {panel === "score" && <Scoring view={view} ed={ed} L={L} defaultSectionId={curSectionId} act={act} />}
            {panel === "teams" && <Teams view={view} code={code} act={act} />}
            {panel === "table" && (
              <>
                <Table view={view} ed={ed} act={act} />
                <EndGame code={code} act={act} navigate={navigate} />
              </>
            )}
            {panel === "rules" && <Rules view={view} act={act} />}
          </div>
        </section>
      </div>

      {/* Phones: a pending long jump picked in the flow list is confirmed right there. */}
      {jumpStep && tab === "flow" && (
        <div className="fixed inset-x-3 z-30 rounded-xl bg-felt p-3 shadow-2xl ring-2 ring-brass xl:hidden" style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}>
          <p className="m-0 text-sm text-chalk-dim">Skok na</p>
          <p className="m-0 line-clamp-2 font-sign text-lg font-black">{stepLabel(jumpStep, L)}</p>
          <div className="mt-2 flex gap-2">
            <button className="btn btn-ghost" onClick={() => setJump(null)}>Otkaži</button>
            <button
              className="btn btn-brass flex-1"
              onClick={async () => {
                const target = jump!;
                setJump(null);
                setTab("live");
                await act({ type: "goto", index: target });
              }}
            >
              Pređi ovde
            </button>
          </div>
        </div>
      )}

      <MobileTabs
        tab={tab}
        teams={view.teams.length}
        timerLeft={timerSecondsLeft(st.timer, now)}
        onTab={(t) => {
          setTab(t);
          if (t === "score" || t === "teams") setPanel(t);
          if (t === "more" && panel !== "table" && panel !== "rules") setPanel("table");
          window.scrollTo({ top: 0 });
          if (t === "flow")
            requestAnimationFrame(() => document.querySelector('[aria-label="Tok kviza"] [aria-current="step"]')?.scrollIntoView({ block: "center" }));
        }}
      />
    </div>
  );
}

function MobileTabs({
  tab,
  teams,
  timerLeft,
  onTab,
}: {
  tab: MobileTab;
  teams: number;
  timerLeft: number | null;
  onTab: (t: MobileTab) => void;
}) {
  const items: [MobileTab, string, typeof Users][] = [
    ["live", timerLeft !== null ? `${Math.floor(timerLeft / 60)}:${String(timerLeft % 60).padStart(2, "0")}` : "Uživo", timerLeft !== null ? Timer : Play],
    ["flow", "Tok", ListOrdered],
    ["score", "Bodovi", ClipboardCheck],
    ["teams", `Ekipe${teams ? ` ${teams}` : ""}`, Users],
    ["more", "Više", Ellipsis],
  ];
  return (
    <nav
      aria-label="Delovi kontrole"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-chalk/10 bg-bottle-deep/95 backdrop-blur xl:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {items.map(([k, label, Icon]) => (
        <button
          key={k}
          className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${tab === k ? "text-brass" : "text-chalk-dim"}`}
          onClick={() => onTab(k)}
          aria-current={tab === k ? "page" : undefined}
        >
          {tab === k && <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-brass" aria-hidden />}
          <Icon className="h-5 w-5" aria-hidden />
          <span className={k === "live" && timerLeft !== null ? "tabular-nums" : ""}>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function Msg({ children }: { children: React.ReactNode }) {
  return <div className="board grid h-full place-items-center p-8 text-center text-xl">{children}</div>;
}

function sectionOf(step: Step | undefined, L: Lookup): number | null {
  if (!step) return null;
  if (step.type === "section" || step.type === "lock") return step.sectionId;
  if (step.type === "item" || step.type === "reveal") return L.q.get(step.questionId)?.s.id ?? null;
  return null;
}

function stageFromHost(view: HostView, ed: EditionFull, L: Lookup, now: number): StageModel {
  const st = view.state;
  const v = st.view;
  const qid = v.type === "item" || v.type === "reveal" ? v.questionId : null;
  const x = qid !== null ? L.q.get(qid) : undefined;
  const revealed = qid !== null && st.revealed.includes(qid);
  const question: PublicQuestion | null = x
    ? {
        id: x.q.id,
        sectionId: x.s.id,
        kind: x.q.kind,
        number: x.q.number,
        text: x.q.text,
        bonusText: x.q.bonusText,
        maxPoints: x.q.maxPoints,
        displayMode: x.q.displayMode,
        layouts: x.q.layouts,
        playable: x.q.playable,
        ...(revealed ? { answer: x.q.answer, bonusAnswer: x.q.bonusAnswer } : {}),
      }
    : null;
  const sectionId = v.type === "section" || v.type === "locked" || v.type === "answers" ? v.sectionId : (x?.s.id ?? null);
  const s = sectionId !== null ? L.s.get(sectionId) : undefined;
  const round = v.type === "round" ? ed.rounds.find((r) => r.id === v.roundId) : undefined;
  return {
    code: view.code,
    editionTitle: ed.title,
    joinUrl: view.joinUrl,
    view: v,
    question,
    section: s ? { id: s.id, roundId: s.roundId, name: s.name, subtitle: s.subtitle, letter: s.letter, jokerAllowed: s.jokerAllowed } : null,
    sectionIntro: v.type === "section" ? (s?.introLayout ?? null) : null,
    roundTitle: round?.title ?? null,
    roundSections: round ? round.sections.map((x2) => ({ id: x2.id, roundId: round.id, name: x2.name, subtitle: x2.subtitle, letter: x2.letter, jokerAllowed: x2.jokerAllowed })) : [],
    scoreboard: st.scoreboard,
    teamCount: view.teams.length,
    teamNames: view.teams.map((t) => t.name),
    timerLeft: timerSecondsLeft(st.timer, now),
    playingAudio: false,
    bonusValue: st.rules.bonusValue,
    presenter: st.rules.presenter ?? "marisol",
  };
}

type FlowGroup =
  | { kind: "single"; index: number }
  | { kind: "section" | "answers"; sectionId: number; start: number; items: number[] };

/** Steps grouped per section (questions) and per answers block, so the flow reads at a glance. */
function groupSteps(steps: Step[]): FlowGroup[] {
  const groups: FlowGroup[] = [];
  let open: Extract<FlowGroup, { items: number[] }> | null = null;
  steps.forEach((s, i) => {
    if (s.type === "section" || s.type === "answers") {
      open = { kind: s.type, sectionId: s.sectionId, start: i, items: [] };
      groups.push(open);
    } else if (open && (s.type === "item" || s.type === "lock" || s.type === "reveal")) {
      open.items.push(i);
    } else {
      open = null;
      groups.push({ kind: "single", index: i });
    }
  });
  return groups;
}

function FlowList({
  className,
  steps,
  index,
  pending,
  L,
  view,
  onGo,
  onCancel,
}: {
  className?: string;
  steps: Step[];
  index: number;
  pending: number | null;
  L: Lookup;
  view: HostView;
  onGo: (i: number) => void;
  onCancel: () => void;
}) {
  const currentRef = useRef<HTMLLIElement>(null);
  const groups = useMemo(() => groupSteps(steps), [steps]);
  const [manual, setManual] = useState<Record<number, boolean>>({});
  const navRef = useRef<HTMLElement>(null);
  // Keep the current step visible inside the list only: scrollIntoView would also scroll the
  // whole page, which jumped the host screen on every (automatic) step.
  useEffect(() => {
    const nav = navRef.current;
    const el = currentRef.current;
    if (!nav || !el) return;
    const n = nav.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < n.top) nav.scrollTop -= n.top - r.top + 8;
    else if (r.bottom > n.bottom) nav.scrollTop += r.bottom - n.bottom + 8;
  }, [index]);
  const st = view.state;

  const row = (i: number, inner: boolean) => {
    const s = steps[i]!;
    const label =
      s.type === "lock" ? "Zaključaj predaju" : s.type === "reveal" ? stepLabel(s, L).replace(/^Rešenje /, "") : stepLabel(s, L);
    return (
      <li key={i} ref={i === index ? currentRef : undefined} className="list-none">
        <button
          className={`flex w-full items-start gap-1.5 rounded-md px-2 py-1 text-left text-sm ${
            i === index ? "bg-brass font-bold text-bottle-deep" : i === pending ? "ring-2 ring-brass" : i < index ? "text-chalk-dim" : "text-chalk"
          } ${inner ? "" : "font-sign text-base font-bold"} hover:bg-chalk/10`}
          aria-current={i === index ? "step" : undefined}
          aria-label={stepLabel(s, L)}
          onClick={() => onGo(i)}
        >
          {s.type === "lock" && <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}
          {s.type === "reveal" && <span className="shrink-0 opacity-70">✓</span>}
          <span className="min-w-0">
            {label}
            {s.type === "reveal" && <RevealAnswer q={L.q.get(s.questionId)?.q} current={i === index} />}
          </span>
        </button>
      </li>
    );
  };

  return (
    <nav ref={navRef} aria-label="Tok kviza" className={`rounded-xl bg-bottle-deep/60 p-2 xl:sticky xl:top-20 xl:max-h-[calc(100vh-8rem)] xl:overflow-y-auto ${className ?? ""}`}>
      <ol className="m-0 flex flex-col gap-1.5 p-0">
        {groups.map((g, gi) => {
          if (g.kind === "single") {
            const s = steps[g.index]!;
            const big = s.type === "round" || s.type === "scores";
            return (
              <li key={`g${gi}`} className={`list-none ${big ? "mt-2" : ""}`}>
                <ol className="m-0 p-0">{row(g.index, false)}</ol>
              </li>
            );
          }
          const sec = L.s.get(g.sectionId);
          const style = sectionStyle(sec?.name);
          const all = [g.start, ...g.items];
          const containsCurrent = all.includes(index) || (pending !== null && all.includes(pending));
          const expanded = manual[gi] ?? containsCurrent;
          const w = st.windows[g.sectionId];
          const qCount = sec?.questions.filter((q) => q.kind === "question").length ?? 0;
          const revealedCount = sec?.questions.filter((q) => st.revealed.includes(q.id)).length ?? 0;
          const status =
            g.kind === "answers"
              ? `${revealedCount}/${qCount} objavljeno`
              : w?.locked
                ? "zaključano"
                : w?.open
                  ? "predaja otvorena"
                  : `${qCount} pitanja`;
          // The answers block starts with its own heading, apart from the second half's sections.
          const answersStart = g.kind === "answers" && groups[gi - 1]?.kind !== "answers";
          return (
            <Fragment key={`g${gi}`}>
            {answersStart && (
              <li className="mt-3 flex list-none items-center gap-2 border-t border-chalk/15 px-2 pt-3" aria-hidden>
                <ClipboardCheck className="h-4 w-4 text-brass" />
                <span className="font-sign text-lg font-bold text-chalk">Rešenja</span>
                <span className="ml-auto text-xs text-chalk-dim">objava po oblastima</span>
              </li>
            )}
            <li
              className="list-none rounded-lg"
              style={{ background: tint(style.color, containsCurrent ? 0.16 : 0.07), boxShadow: `inset 3px 0 0 ${style.color}` }}
            >
              <div className="flex items-center gap-1 pr-1">
                <button
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left ${g.start === index ? "bg-brass text-bottle-deep" : ""}`}
                  ref={g.start === index ? (currentRef as unknown as React.Ref<HTMLButtonElement>) : undefined}
                  onClick={() => {
                    // Accordion: the name of an open section folds it (and drops a pending jump to it);
                    // a folded one opens and goes to its title slide.
                    if (expanded) {
                      setManual((m) => ({ ...m, [gi]: false }));
                      if (pending === g.start) onCancel();
                    } else {
                      setManual((m) => ({ ...m, [gi]: true }));
                      onGo(g.start);
                    }
                  }}
                  aria-expanded={expanded}
                  aria-current={g.start === index ? "step" : undefined}
                  aria-label={stepLabel(steps[g.start]!, L)}
                  title={g.kind === "answers" ? "Najava rešenja ove oblasti" : "Naslovni slajd oblasti (otvara predaju)"}
                >
                  <style.Icon className="h-4 w-4 shrink-0" style={{ color: g.start === index ? undefined : style.color }} aria-hidden />
                  <span className="min-w-0 truncate font-sign text-base font-bold" style={{ color: g.start === index ? undefined : style.color }}>
                    {sec?.name}
                  </span>
                  <span className={`ml-auto shrink-0 text-xs ${g.start === index ? "" : "text-chalk-dim"}`}>{status}</span>
                </button>
                <button
                  className="rounded-md px-1.5 py-1 text-chalk-dim hover:bg-chalk/10"
                  aria-expanded={expanded}
                  aria-label={expanded ? "Sakrij korake" : "Prikaži korake"}
                  onClick={() => setManual((m) => ({ ...m, [gi]: !expanded }))}
                >
                  <ChevronRight className={`h-4 w-4 transition-transform ${expanded ? "rotate-90" : ""}`} aria-hidden />
                </button>
              </div>
              {expanded && <ol className="m-0 flex flex-col p-0 pb-1 pl-3">{g.items.map((i) => row(i, true))}</ol>}
            </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

function TimerControl({ view, now, act }: { view: HostView; now: number; act: (a: Record<string, unknown>) => Promise<boolean> }) {
  const [autoLock, setAutoLock] = useState(true);
  const t = view.state.timer;
  if (t) {
    const left = timerSecondsLeft(t, now) ?? 0;
    const share = Math.min(1, left / Math.max(1, t.seconds, left));
    const paused = t.pausedLeftMs != null;
    const urgent = left <= 10 && !paused;
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 sm:gap-3">
          <Timer className={`h-5 w-5 shrink-0 ${urgent ? "text-mat" : "text-brass"}`} aria-hidden />
          <span className={`font-sign text-4xl leading-none font-black tabular-nums ${urgent ? "animate-pulse text-mat" : "text-chalk"}`}>
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </span>
          {paused && <span className="rounded-full bg-chalk/10 px-2.5 py-1 text-xs font-bold text-brass">pauza</span>}
          <span className="ml-auto flex gap-1.5">
            <button
              className="btn btn-ghost min-h-10 rounded-full px-3 text-sm"
              onClick={() => act({ type: "timerToggle" })}
              aria-label={paused ? "Nastavi vreme" : "Pauziraj vreme"}
              title={paused ? "Nastavi vreme (Space na TV-u)" : "Pauziraj vreme (Space na TV-u)"}
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
              <span className="hidden sm:inline">{paused ? "Nastavi" : "Pauza"}</span>
            </button>
            <button className="btn btn-ghost min-h-10 rounded-full px-3 text-sm" onClick={() => act({ type: "timerAdd", seconds: 15 })} aria-label="Produži vreme 15 sekundi">
              +15 s
            </button>
            <button className="btn btn-ghost min-h-10 rounded-full px-3 text-sm" onClick={() => act({ type: "timerAdd", seconds: 30 })} aria-label="Produži vreme 30 sekundi">
              +30 s
            </button>
            <button className="btn btn-ghost min-h-10 rounded-full px-3 text-sm" onClick={() => act({ type: "timerStop" })} aria-label="Zaustavi vreme" title="Zaustavi vreme">
              <Square className="h-3 w-3 fill-current" aria-hidden /> <span className="sm:hidden">Stop</span>
              <span className="hidden sm:inline">Zaustavi vreme</span>
            </button>
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-chalk/10" aria-hidden>
          <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${urgent ? "bg-mat" : "bg-brass"}`} style={{ width: `${share * 100}%` }} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1.5 text-sm text-chalk-dim">
        <Timer className="h-4 w-4 text-brass" aria-hidden /> Vreme:
      </span>
      {[30, 60, 120, 300].map((s) => (
        <button key={s} className="btn btn-ghost min-h-10 rounded-full px-3.5 text-sm" onClick={() => act({ type: "timerStart", seconds: s, autoLock })}>
          {s < 60 ? `${s} s` : `${s / 60} min`}
        </button>
      ))}
      <label className="flex items-center gap-1.5 text-xs text-chalk-dim">
        <input type="checkbox" checked={autoLock} onChange={(e) => setAutoLock(e.target.checked)} /> zaključaj na isteku
      </label>
    </div>
  );
}

function Teams({ view, code, act }: { view: HostView; code: string; act: (a: Record<string, unknown>) => Promise<boolean> }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="panel flex flex-wrap items-center gap-4 p-4">
        <img src={`/api/rooms/${code}/qr.svg`} alt="QR kod za ulazak ekipa" className="h-36 w-36 rounded-lg" />
        <div className="min-w-0">
          <p className="m-0 text-sm text-chalk-dim">Ekipe otvaraju na telefonu</p>
          <p className="m-0 font-bold break-all text-brass">{view.joinUrl}</p>
          <p className="m-0 mt-2 text-sm text-chalk-dim">TV ekran<span className="hidden sm:inline"> (otvorite na računaru povezanom sa TV-om)</span></p>
          <p className="m-0 font-bold break-all">{view.screenUrl}</p>
        </div>
      </div>
      {view.teams.length === 0 && <p className="text-chalk-dim">Još nema ekipa. Prikažite QR kod na TV-u (korak „Ulazak ekipa“).</p>}
      <ul className="flex flex-col gap-2 p-0">
        {view.teams.map((t) => (
          <li key={t.id} className="panel flex list-none flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${t.connected ? "bg-moss" : "bg-mat"}`} aria-label={t.connected ? "povezana" : "nije povezana"} />
              <b>{t.name}</b>
            </span>
            <span className="flex gap-2">
              <button
                className="btn btn-ghost"
                onClick={async () => {
                  const name = await askText({ title: "Preimenuj ekipu", label: "Novi naziv ekipe", initial: t.name, maxLength: 60 });
                  if (name && name !== t.name) void act({ type: "renameTeam", teamId: t.id, name });
                }}
              >
                Preimenuj
              </button>
              <button
                className="btn btn-ghost"
                onClick={async () => {
                  const ok = await askConfirm({
                    title: `Ukloniti ekipu „${t.name}“?`,
                    body: "Brišu se i svi njeni odgovori i bodovi. Ovo ne može da se vrati.",
                    confirmLabel: "Ukloni ekipu",
                    tone: "danger",
                  });
                  if (ok) void act({ type: "removeTeam", teamId: t.id });
                }}
              >
                Ukloni
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Wipes answers, scores and jokers and returns the room to the lobby; teams stay joined. */
async function confirmNewGame(act: (a: Record<string, unknown>) => Promise<boolean>): Promise<void> {
  const ok = await askConfirm({
    title: "Resetovati kviz?",
    body: "Svi odgovori, bodovi i džokeri biće obrisani i kviz kreće od početka. Ekipe ostaju u sobi i ne moraju ponovo da se prijavljuju.",
    confirmLabel: "Resetuj kviz",
    tone: "danger",
  });
  if (ok) void act({ type: "newGame" });
}

/** End of the night: start the same room over, or close it so nobody can walk back into the finished game. */

function EndGame({ code, act, navigate }: { code: string; act: (a: Record<string, unknown>) => Promise<boolean>; navigate: (to: string) => void }) {
  return (
    <div className="panel mt-4 p-4">
      <p className="m-0 font-sign text-2xl font-black">Kraj igre</p>
      <p className="m-0 mt-1 text-sm text-chalk-dim">
        „Nova igra“ briše sve odgovore, bodove i džokere i vraća kviz na početak — ekipe ostaju u sobi. „Zatvori sobu“ završava igru za sve (telefoni i TV dobijaju poruku da je soba zatvorena).
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className="btn btn-brass"
          onClick={() => void confirmNewGame(act)}
        >
          <RotateCcw className="h-4 w-4" aria-hidden /> Nova igra od početka
        </button>
        <button
          className="btn btn-mat"
          onClick={async () => {
            const ok = await askConfirm({
              title: `Zatvoriti sobu ${code}?`,
              body: "Igra se završava za sve: telefoni i TV dobijaju poruku da je soba zatvorena.",
              confirmLabel: "Zatvori sobu",
              tone: "danger",
            });
            if (!ok) return;
            await api(`/rooms/${code}/close`, {});
            navigate("/host");
          }}
        >
          <DoorClosed className="h-4 w-4" aria-hidden /> Zatvori sobu
        </button>
      </div>
    </div>
  );
}

function Table({ view, ed, act }: { view: HostView; ed: EditionFull; act: (a: Record<string, unknown>) => Promise<boolean> }) {
  const [label, setLabel] = useState("Trenutni rezultati");
  const sb = view.standings;
  const st = view.state;
  const hasTiebreak = ed.rounds.some((r) => r.kind === "tiebreak");
  const [picked, setPicked] = useState<number[]>(st.tiebreakTeams);
  const ties = sb.rows.filter((r) => sb.rows.some((o) => o !== r && o.total === r.total));
  return (
    <div className="flex flex-col gap-4">
      <div className="panel p-4">
        <p className="m-0 text-sm text-chalk-dim">Uživo — ekipe ovo ne vide dok ne objavite</p>
        <div className="-mx-1 overflow-x-auto px-1">
        <table className="mt-2 w-full min-w-max border-collapse text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead className="text-chalk-dim">
            <tr>
              <th className="text-left font-normal">#</th>
              <th className="text-left font-normal">Ekipa</th>
              {sb.roundTitles.map((r) => (
                <th key={r.key} className="hidden text-right font-normal sm:table-cell">{r.title}</th>
              ))}
              <th className="text-right font-normal">Ukupno</th>
              {st.tiebreakActive && <th className="text-right font-normal">Produžeci</th>}
              <th className="pl-3 text-left font-normal">Džoker</th>
            </tr>
          </thead>
          <tbody>
            {sb.rows.map((r) => (
              <tr key={r.teamId} className="border-t border-chalk/10">
                <td className="py-1">{r.rank}.</td>
                <td className="py-1 font-bold">{r.name}</td>
                {sb.roundTitles.map((t) => (
                  <td key={t.key} className="hidden py-1 text-right sm:table-cell">{fmtPoints(r.rounds[t.key])}</td>
                ))}
                <td className="py-1 text-right font-bold text-brass">{fmtPoints(r.total)}</td>
                {st.tiebreakActive && <td className="py-1 text-right">{fmtPoints(r.tiebreak)}</td>}
                <td className="py-1 pl-3 text-xs"><JokerMark jokers={r.jokers} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className="field max-w-60" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Naslov tabele" />
          <button className="btn btn-brass" onClick={() => act({ type: "showScores", label })}>
            <Trophy className="h-4 w-4" aria-hidden /> Objavi tabelu na TV-u
          </button>
          {st.scoreboard && (
            <button className="btn btn-ghost" onClick={() => act({ type: "hideScores" })}>
              Skloni objavljenu tabelu
            </button>
          )}
        </div>
        <p className="m-0 mt-2 text-xs text-chalk-dim">Objava je snimak u trenutku klika. Posle ispravke bodova objavite ponovo da bi ekipe videle novu tabelu.</p>
      </div>

      {hasTiebreak && (
        <div className="panel p-4">
          <h3 className="m-0 font-sign text-2xl font-black">Produžeci</h3>
          <p className="m-0 mt-1 text-sm text-chalk-dim">
            Izvor ne navodi kako se boduju produžeci. Bodovi iz produžetaka se ne sabiraju u ukupno — služe samo da razdvoje izjednačene ekipe.
            {ties.length > 0 ? ` Trenutno izjednačene: ${ties.map((t) => t.name).join(", ")}.` : " Trenutno nema izjednačenih ekipa."}
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            {view.teams.map((t) => (
              <label key={t.id} className="flex items-center gap-1">
                <input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))} /> {t.name}
              </label>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn btn-brass" onClick={() => act({ type: "tiebreak", on: true, teamIds: picked })}>
              {st.tiebreakActive ? "Sačuvaj izbor ekipa" : "Aktiviraj produžetke"}
            </button>
            {st.tiebreakActive && (
              <button className="btn btn-ghost" onClick={() => act({ type: "tiebreak", on: false, teamIds: [] })}>
                Isključi produžetke
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Rules({ view, act }: { view: HostView; act: (a: Record<string, unknown>) => Promise<boolean> }) {
  const r = view.state.rules;
  const num = (k: keyof typeof r, label: string, step = 0.5) => (
    <label className="flex items-center justify-between gap-3 rounded-xl bg-chalk/5 px-3 py-2 ring-1 ring-chalk/10">
      {label}
      <input type="number" step={step} min={0} className="field w-24" defaultValue={Number(r[k])} onBlur={(e) => act({ type: "rules", rules: { [k]: Number(e.target.value) } })} />
    </label>
  );
  const bool = (k: keyof typeof r, label: string) => (
    <label className="flex items-center justify-between gap-3 rounded-xl bg-chalk/5 px-3 py-2 ring-1 ring-chalk/10">
      {label}
      <input type="checkbox" className="h-5 w-5" checked={Boolean(r[k])} onChange={(e) => act({ type: "rules", rules: { [k]: e.target.checked } })} />
    </label>
  );
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-sm text-chalk-dim">Pravila ove sobe (preuzeta iz izdanja). Promena odmah preračunava tabelu.</p>
      <label className="flex flex-col gap-1 rounded-xl bg-chalk/5 px-3 py-2 ring-1 ring-chalk/10">
        <span className="font-bold">Voditelj na TV-u</span>
        <select
          className="field"
          value={r.presenter ?? "marisol"}
          onChange={(e) => {
            const p = e.target.value as Presenter;
            savePresenter(p);
            void act({ type: "rules", rules: { presenter: p } });
          }}
        >
          <option value="marisol">Gotičarka (voditeljka)</option>
          <option value="rik">Bajker (voditelj)</option>
          <option value="none">Bez voditelja</option>
        </select>
      </label>
      {num("bonusValue", "Vrednost bonusa")}
      {num("jokerMultiplier", "Džoker množi osnovne poene ×")}
      {bool("bonusDoubledByJoker", "Džoker duplira i bonus")}
      <label className="flex flex-col gap-1 rounded-xl bg-chalk/5 px-3 py-2 ring-1 ring-chalk/10">
        <span className="font-bold">Kada idu rešenja</span>
        <select className="field" value={r.revealMode} onChange={(e) => act({ type: "rules", rules: { revealMode: e.target.value } })}>
          <option value="end">Na kraju kviza (prvo sva pitanja, pa sva rešenja)</option>
          <option value="round">Posle svakog poluvremena</option>
          <option value="section">Posle svake oblasti</option>
        </select>
        <span className="text-xs text-chalk-dim">Menja redosled koraka; trenutni korak ostaje isti.</span>
      </label>
      {num("jokersPerGame", "Džokera po partiji", 1)}
      {num("questionSeconds", "Vreme po pitanju u sekundama (0 = isključeno)", 5)}
      {bool("autoAdvance", "Po isteku vremena automatski prikaži sledeće pitanje")}
      {bool("showLetterToTeams", "Prikaži slovo oblasti ekipama")}
    </div>
  );
}

/**
 * The furthest step the game has already reached, read from the room state (questions shown,
 * sections opened or locked, answers revealed, tables shown). Used to offer a way back after
 * the host stepped backwards.
 */
function furthestStep(steps: Step[], st: HostView["state"]): number {
  let best = 0;
  steps.forEach((s, i) => {
    const w = s.type === "section" ? st.windows[s.sectionId] : undefined;
    const reachedHere =
      (s.type === "item" && st.shown.includes(s.questionId)) ||
      (s.type === "reveal" && st.revealed.includes(s.questionId)) ||
      // Lock steps do not count: "Zaključaj predaju sada" mid-section locks without moving on.
      (s.type === "section" && (w?.open || w?.locked)) ||
      (s.type === "answers" && steps.slice(i + 1).some((x) => x.type === "reveal" && st.revealed.includes(x.questionId)));
    if (reachedHere) best = i;
  });
  return Math.max(best, st.stepIndex);
}

/**
 * Media for the current question. "Pusti" plays it on the TV screen (the room's sound system);
 * "Ovde" plays it on the host's own device, for when no TV page is open.
 */
function MediaControls({ code, item, act, tv }: { code: string; item: PublicQuestion["playable"][number]; act: (a: Record<string, unknown>) => unknown; tv?: TvStatus }) {
  const [local, setLocal] = useState(false);
  const label = item.kind === "audio" ? "Pesma" : "Snimak";
  if (!item.supported) {
    return (
      <div className="rounded-xl bg-bottle-deep/50 px-3 py-2 text-sm ring-1 ring-chalk/10">
        {item.label} — <span className="text-mat">format se ne može pustiti u pregledaču</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-bottle-deep/50 p-2 ring-1 ring-chalk/10">
      <div className="flex flex-wrap items-center gap-1">
        <button className="btn btn-brass" onClick={() => act({ type: "media", mediaId: item.mediaId, action: "play" })}>
          <Tv className="h-4 w-4" aria-hidden /> Pusti na TV-u
        </button>
        <button className="btn btn-ghost" onClick={() => act({ type: "media", mediaId: item.mediaId, action: "pause" })} aria-label="Pauza na TV-u">
          <Pause className="h-4 w-4" aria-hidden />
        </button>
        <button className="btn btn-ghost" onClick={() => act({ type: "media", mediaId: item.mediaId, action: "stop" })} aria-label="Zaustavi na TV-u">
          <Square className="h-4 w-4" aria-hidden />
        </button>
        <button className={`btn ${local ? "btn-brass" : "btn-ghost"} ml-auto`} onClick={() => setLocal((v) => !v)} aria-pressed={local}>
          <Headphones className="h-4 w-4" aria-hidden /> {local ? "Sakrij" : "Pusti ovde"}
        </button>
      </div>
      <TvMediaStatus tv={tv} mediaId={item.mediaId} label={label} />
      {local &&
        (item.kind === "audio" ? (
          <audio src={roomMediaUrl(code, item.mediaId)} controls autoPlay className="w-full" />
        ) : (
          <video src={roomMediaUrl(code, item.mediaId)} controls autoPlay playsInline className="max-h-64 w-full rounded-lg bg-black" />
        ))}
    </div>
  );
}

/** Whether a "Pusti na TV-u" lands: a TV page is open, was clicked, and what it plays now. */
function TvMediaStatus({ tv, mediaId, label }: { tv?: TvStatus; mediaId: number; label: string }) {
  const [text, tone] = !tv
    ? [`${label} se čuje na TV ekranu — otvorite ga i kliknite „Uključi ekran“. Bez TV-a pustite je ovde.`, "text-chalk-dim"]
    : tv.open === 0
      ? ["TV ekran nije otvoren — kliknite „Otvori TV ekran“ gore desno, ili pustite ovde.", "text-mat"]
      : !tv.armed
        ? ["TV ekran je otvoren, ali nije uključen — na njemu kliknite „Uključi ekran“.", "text-mat"]
        : tv.media?.mediaId === mediaId
          ? tv.media.playing
            ? [`▶ ${label} svira na TV-u.`, "text-brass"]
            : [`❚❚ ${label} je ${label === "Pesma" ? "pauzirana" : "pauziran"} na TV-u.`, "text-chalk"]
          : ["TV je spreman.", "text-chalk-dim"];
  return (
    <p className={`m-0 px-1 text-xs font-semibold ${tone}`} role="status">
      {text}
    </p>
  );
}

/** Everything players need to join: a big QR code, the short link and one-tap copy / share. */
function InviteButton({ code }: { code: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/${code}`;
  const canShare = typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Kopirajte link:", link);
    }
  };
  return (
    <>
      <button className="btn btn-brass px-3" onClick={() => ref.current?.showModal()} aria-label="Pozovi igrače" title="Pozovi igrače">
        <QrCode className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Pozovi igrače</span>
      </button>
      <dialog
        ref={ref}
        className="app-dialog m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-chalk/10 bg-bottle p-0 text-chalk shadow-2xl"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        aria-labelledby="invite-title"
      >
        <div className="flex flex-col items-center gap-4 p-5 text-center sm:p-6">
          <h2 id="invite-title" className="m-0 font-sign text-3xl font-black">
            Pozovi igrače
          </h2>
          <p className="m-0 text-chalk-dim">Neka skeniraju kod telefonom ili otvore link.</p>
          <img src={`/api/rooms/${code}/qr.svg`} alt={`QR kod za ulazak u sobu ${code}`} className="aspect-square w-full max-w-64 rounded-xl" />
          <div className="w-full rounded-xl bg-bottle-deep/60 px-3 py-2 ring-1 ring-chalk/10">
            <p className="m-0 text-xs text-chalk-dim">Kod sobe</p>
            <p className="m-0 font-sign text-4xl font-black tracking-[0.3em] text-brass">{code}</p>
            <p className="m-0 mt-1 text-sm break-all text-chalk-dim">{link}</p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2">
            <button className="btn btn-brass justify-center" onClick={() => void copy()}>
              <Copy className="h-4 w-4" aria-hidden /> {copied ? "Kopirano!" : "Kopiraj link"}
            </button>
            {canShare ? (
              <button className="btn btn-ghost justify-center" onClick={() => void navigator.share({ title: "To je samo igra", text: `Uđi u kviz — kod sobe ${code}`, url: link }).catch(() => {})}>
                <Share2 className="h-4 w-4" aria-hidden /> Podeli
              </button>
            ) : (
              <button className="btn btn-ghost justify-center" onClick={() => ref.current?.close()}>
                Zatvori
              </button>
            )}
          </div>
          {canShare && (
            <button className="btn btn-ghost w-full justify-center" onClick={() => ref.current?.close()}>
              Zatvori
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}

/** Under a reveal step in the flow list (its label already names the answer): bonus answer and host notes. */
function RevealAnswer({ q, current }: { q: QuestionFull | undefined; current: boolean }) {
  if (!q || q.kind !== "question" || (!q.bonusAnswer && q.notes.length === 0)) return null;
  return (
    <span className={`mt-0.5 block text-xs font-normal ${current ? "text-bottle-deep" : "text-brass"}`}>
      {q.bonusAnswer && <span className="block">Bonus: {q.bonusAnswer}</span>}
      {q.notes.length > 0 && <span className="block opacity-80">{q.notes.join(" ")}</span>}
    </span>
  );
}

/** Phone-sized copy of the scoreboard now on TV: the TV preview is too small to read on a phone. */
function PhoneBoard({ sb }: { sb: ScoreboardSnapshot }) {
  return (
    <section className="panel p-3 sm:p-4 xl:hidden" aria-label={sb.label}>
      <h2 className="m-0 font-sign text-2xl leading-tight font-black">{sb.label}</h2>
      <ol className="m-0 mt-3 flex flex-col gap-1.5 p-0">
        {sb.rows.map((r) => {
          const m = medal(r.rank);
          const top = r.rank === 1;
          return (
            <li key={r.teamId} className={`flex list-none items-center gap-3 rounded-xl px-2.5 py-2 ${top ? "bg-brass/15 ring-2 ring-brass/60" : "bg-bottle-deep/50 ring-1 ring-chalk/10"}`}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full font-sign text-xl font-black" style={{ background: m.bg, color: m.fg }}>
                {r.rank}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-lg leading-tight font-bold wrap-break-word ${top ? "text-brass" : ""}`}>{r.name}</span>
                {sb.roundTitles.length > 1 && (
                  <span className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-chalk-dim tabular-nums">
                    {sb.roundTitles.map((t) => (
                      <span key={t.key} className="whitespace-nowrap">
                        {t.title}: <b className="text-chalk">{fmtPoints(r.rounds[t.key])}</b>
                      </span>
                    ))}
                  </span>
                )}
                {r.jokers.length > 0 && (
                  <span className="block text-xs">
                    <JokerMark jokers={r.jokers} />
                  </span>
                )}
              </span>
              <span className={`shrink-0 font-sign text-3xl font-black tabular-nums ${top ? "text-brass" : ""}`}>{fmtPoints(r.total)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
