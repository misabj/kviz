import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Maximize, Volume2 } from "lucide-react";
import type { PublicView } from "../../shared/types";
import { timerSecondsLeft } from "../../shared/display";
import { roomMediaUrl } from "../lib/api";
import { emit, useNow, useRoomView } from "../lib/socket";
import { Stage, type StageModel } from "../components/Stage";

export function stageModelFromPublic(v: PublicView, now: number): StageModel {
  const view = v.view;
  const qid = view.type === "item" || view.type === "reveal" ? view.questionId : null;
  const question = qid !== null ? (v.questions[qid] ?? null) : null;
  const sectionId = view.type === "section" || view.type === "locked" || view.type === "answers" ? view.sectionId : (question?.sectionId ?? null);
  const section = v.sections.find((s) => s.id === sectionId) ?? null;
  const round = view.type === "round" ? v.rounds.find((r) => r.id === view.roundId) : null;
  return {
    code: v.code,
    editionTitle: v.editionTitle,
    joinUrl: v.joinUrl,
    view,
    question,
    section,
    sectionIntro: v.sectionIntro,
    roundTitle: round?.title ?? null,
    roundSections: round ? v.sections.filter((s) => s.roundId === round.id) : [],
    scoreboard: v.scoreboard,
    teamCount: v.teams.length,
    teamNames: v.teams.map((t) => t.name),
    timerLeft: timerSecondsLeft(v.timer, now),
    playingAudio: false,
    bonusValue: v.rules.bonusValue,
    presenter: v.rules.presenter ?? "marisol",
  };
}

export function ScreenApp({ code }: { code: string }) {
  const join = useCallback(() => emit("screen:join", { code }), [code]);
  const { view, connected, error, closed } = useRoomView<PublicView>(join);
  const now = useNow(view?.serverNow);
  const [armed, setArmed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [active, setActive] = useState<{ id: number; kind: "video" | "audio" } | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const pending = useRef<{ id: number; action: "play" | "pause" | "stop" } | null>(null);
  const [tick, setTick] = useState(0);

  const mediaUrl = useCallback((id: number) => roomMediaUrl(code, id), [code]);

  // Apply host media commands (play/pause/stop) to the matching element.
  const lastSeq = useRef(0);
  useEffect(() => {
    const cmd = view?.media;
    if (!cmd || cmd.seq === lastSeq.current) {
      if (!cmd && active) setActive(null);
      return;
    }
    lastSeq.current = cmd.seq;
    const playable = Object.values(view.questions).flatMap((q) => q.playable).find((p) => p.mediaId === cmd.mediaId);
    const kind = playable?.kind ?? "video";
    if (cmd.action === "stop") {
      videoRef.current?.pause();
      audioRef.current?.pause();
      setActive(null);
      setAudioPlaying(false);
      return;
    }
    // The element for a new clip mounts on the next render: the command waits for it there.
    pending.current = { id: cmd.mediaId, action: cmd.action };
    setActive((cur) => (cur?.id === cmd.mediaId && cur.kind === kind ? cur : { id: cmd.mediaId, kind }));
    setTick((n) => n + 1);
  }, [view?.media?.seq, view?.media, view?.questions, active]);

  // Runs after the clip's element is in the page.
  useEffect(() => {
    const p = pending.current;
    if (!p || !active || active.id !== p.id) return;
    const el = active.kind === "video" ? videoRef.current : audioRef.current;
    if (!el) return;
    pending.current = null;
    if (p.action === "play") {
      // Refused without a click on this page: ask for "Uključi ekran" and play right after it.
      void el.play().catch(() => {
        pending.current = p;
        setArmed(false);
      });
    } else el.pause();
  }, [active, tick, armed]);

  // A song or clip belongs to its question: moving on (or resetting) silences it.
  const shownMedia = view ? Object.values(view.questions).flatMap((q) => q.playable.map((p) => p.mediaId)) : [];
  const stale = active !== null && !shownMedia.includes(active.id);
  useEffect(() => {
    if (!stale) return;
    videoRef.current?.pause();
    audioRef.current?.pause();
    setActive(null);
    setAudioPlaying(false);
  }, [stale]);

  // The clips of the question on screen, for the TV's own keys.
  const qview = view?.view;
  const currentQid = qview && (qview.type === "item" || qview.type === "reveal") ? qview.questionId : null;
  const clips = useMemo(
    () => (currentQid !== null && view ? (view.questions[currentQid]?.playable ?? []).filter((p) => p.supported) : []),
    [currentQid, view],
  );
  const keyState = useRef({ clips, active });
  keyState.current = { clips, active };

  // Arrow keys step the flow from the TV too, when the host is signed in on this browser
  // (the server refuses otherwise). Held keys and modified presses are ignored.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const { clips: list, active: cur } = keyState.current;
      // Enter plays the question's clip, or pauses / resumes the one showing; 1–9 pick among several.
      const pick = e.key === "Enter" ? (list.find((c) => c.mediaId === cur?.id) ?? list[0]) : /^[1-9]$/.test(e.key) ? list[Number(e.key) - 1] : undefined;
      if (pick) {
        e.preventDefault();
        const el = cur?.id === pick.mediaId ? (cur.kind === "video" ? videoRef.current : audioRef.current) : null;
        void emit("screen:media", { mediaId: pick.mediaId, action: el && !el.paused ? "pause" : "play" });
        return;
      }
      if (e.key === "Backspace" && cur) {
        e.preventDefault();
        void emit("screen:media", { mediaId: cur.id, action: "stop" });
        return;
      }
      // Moving on closes a clip left on screen.
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && cur) void emit("screen:media", { mediaId: cur.id, action: "stop" });
      if (e.key === "ArrowRight") void emit("screen:step", { dir: "next" });
      if (e.key === "ArrowLeft") void emit("screen:step", { dir: "prev" });
      // Space pauses the countdown and resumes it.
      if (e.key === " ") {
        e.preventDefault();
        void emit("screen:step", { dir: "timer" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Tell the host what this TV is doing, so "Pusti na TV-u" visibly lands (or why it does not).
  const [clipPlaying, setClipPlaying] = useState(false);
  useEffect(() => setClipPlaying(false), [active?.id]);
  const hasView = view !== null;
  useEffect(() => {
    if (!hasView || !connected) return;
    // A moment after (re)joining, so the server already knows this socket is the TV.
    const t = setTimeout(() => void emit("screen:status", { armed, mediaId: active?.id ?? null, playing: active ? clipPlaying : false }), 300);
    return () => clearTimeout(t);
  }, [armed, active, clipPlaying, connected, hasView]);

  const model = useMemo(() => (view ? { ...stageModelFromPublic(view, now), playingAudio: audioPlaying } : null), [view, now, audioPlaying]);

  if (closed) return <Center>Soba je zatvorena.</Center>;
  if (error && !view) return <Center>{error}</Center>;
  if (!model) return <Center>Povezivanje sa sobom {code}…</Center>;

  return (
    <div className="fixed inset-0 bg-black">
      <div className="relative mx-auto h-full max-h-screen" style={{ aspectRatio: "16 / 9", maxWidth: "100vw" }}>
        <Stage m={model} mediaUrl={mediaUrl} qrUrl={`/api/rooms/${code}/qr.svg`} />
        {active?.kind === "video" && (
          <video
            ref={videoRef}
            key={active.id}
            src={mediaUrl(active.id)}
            className="absolute inset-0 h-full w-full bg-black object-contain"
            playsInline
            preload="auto"
            onPlay={() => setClipPlaying(true)}
            onPause={() => setClipPlaying(false)}
            onEnded={() => {
              setClipPlaying(false);
              setActive(null);
            }}
          />
        )}
        {clips.length > 0 && !active && (
          <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-black/40 px-4 py-1.5 text-sm text-chalk-dim">
            <Clapperboard className="h-4 w-4" aria-hidden />
            Enter{clips.length > 1 ? ` · 1–${clips.length}` : ""}
          </div>
        )}
        {active?.kind === "audio" && (
          <audio
            ref={audioRef}
            key={active.id}
            src={mediaUrl(active.id)}
            preload="auto"
            onPlay={() => {
              setAudioPlaying(true);
              setClipPlaying(true);
            }}
            onPause={() => {
              setAudioPlaying(false);
              setClipPlaying(false);
            }}
            onEnded={() => {
              setAudioPlaying(false);
              setClipPlaying(false);
              setActive(null);
            }}
          />
        )}
      </div>
      {!connected && <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-mat px-4 py-1 text-sm">Veza prekinuta — ponovo se povezujem…</div>}
      {!armed && (
        <button
          className="absolute inset-0 grid place-items-center bg-black/70 text-chalk"
          onClick={() => {
            setArmed(true);
            void document.documentElement.requestFullscreen?.().catch(() => {});
          }}
        >
          <span className="flex flex-col items-center gap-4 rounded-2xl bg-bottle px-10 py-8">
            <span className="flex gap-3 text-brass">
              <Volume2 className="h-10 w-10" aria-hidden />
              <Maximize className="h-10 w-10" aria-hidden />
            </span>
            <span className="font-sign text-4xl font-black">Uključi ekran</span>
            <span className="max-w-sm text-center text-chalk-dim">Klik omogućava zvuk i video i prebacuje na ceo ekran. Uradite to jednom na računaru povezanom sa TV-om.</span>
          </span>
        </button>
      )}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="board grid h-full place-items-center p-8 text-center font-sign text-4xl font-bold">{children}</div>;
}
