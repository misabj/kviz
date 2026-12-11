import { useEffect, useMemo, useState } from "react";
import { Eye, Sparkles } from "lucide-react";
import type { EditionFull, HostView, QuestionFull, Suggestion } from "../../shared/types";
import { fmtPoints, fmtTime, stripNumber } from "../lib/text";
import { sectionStyle, tint } from "../lib/sectionStyle";
import type { Lookup } from "./steps";
import { SectionPicker } from "./SectionPicker";

/** The score the server's matcher points to: full points for an exact match, 0 for a clear miss, nothing otherwise. */
function suggestedBase(s: Suggestion | undefined, max: number): number | null {
  if (s?.level === "exact") return max;
  if (s?.level === "none") return 0;
  return null;
}

/** Outline on a button the matcher suggests while the host has not decided yet. */
function hintTone(p: number): string {
  return p === 0 ? "text-mat ring-2 ring-inset ring-mat/70" : "text-moss ring-2 ring-inset ring-moss/70";
}

export function Scoring({
  view,
  ed,
  L,
  defaultSectionId,
  act,
}: {
  view: HostView;
  ed: EditionFull;
  L: Lookup;
  defaultSectionId: number | null;
  act: (a: Record<string, unknown>) => Promise<boolean>;
}) {
  const sections = ed.rounds.flatMap((r) => r.sections);
  const [sectionId, setSectionId] = useState<number | null>(defaultSectionId ?? sections[0]?.id ?? null);
  useEffect(() => {
    if (defaultSectionId !== null) setSectionId(defaultSectionId);
  }, [defaultSectionId]);

  const section = sectionId !== null ? L.s.get(sectionId) : undefined;
  const st = view.state;
  const scores = useMemo(() => new Map(view.scores.map((s) => [`${s.teamId}:${s.questionId}`, s])), [view.scores]);
  const jokers = useMemo(() => new Set(view.jokers.map((j) => `${j.teamId}:${j.sectionId}`)), [view.jokers]);
  const sugg = useMemo(() => new Map(view.suggestions.map((x) => [`${x.teamId}:${x.questionId}`, x])), [view.suggestions]);

  if (!section) return <p className="text-chalk-dim">Izaberite oblast.</p>;
  const color = sectionStyle(section.name).color;
  // Newest first: the question shown last (where answers are arriving now) is on top.
  const questions = section.questions
    .filter((q) => q.kind === "question" && st.shown.includes(q.id))
    .sort((a, b) => st.shown.indexOf(b.id) - st.shown.indexOf(a.id));
  const pendingOf = (sid: number) =>
    (L.s.get(sid)?.questions ?? [])
      .filter((q) => q.kind === "question" && st.shown.includes(q.id))
      .reduce((n, q) => n + view.teams.filter((t) => scores.get(`${t.id}:${q.id}`)?.base == null).length, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SectionPicker ed={ed} state={st} value={sectionId} onChange={setSectionId} pendingOf={pendingOf} />
      </div>

      {section.jokerAllowed && view.teams.length > 0 && (
        <div className="panel flex flex-wrap items-center gap-2 px-3 py-2.5">
          <span className="mr-1 inline-flex items-center gap-1.5 text-sm text-chalk-dim">
            <Sparkles className="h-4 w-4 text-brass" aria-hidden /> Džoker na ovoj oblasti:
          </span>
          {view.teams.map((t) => {
            const on = jokers.has(`${t.id}:${section.id}`);
            return (
              <button
                key={t.id}
                className={`rounded-full px-3 py-1 text-sm font-bold transition-colors ${on ? "bg-brass text-bottle-deep" : "bg-chalk/10 hover:bg-chalk/15"}`}
                aria-pressed={on}
                onClick={() => act({ type: "joker", teamId: t.id, sectionId: section.id, on: !on })}
              >
                {on && <Sparkles className="mr-1 inline h-3 w-3" aria-hidden />}
                {t.name}
              </button>
            );
          })}
        </div>
      )}

      {questions.length === 0 && (
        <div className="panel px-4 py-6 text-center text-chalk-dim">U ovoj oblasti još nijedno pitanje nije postavljeno.</div>
      )}
      {questions.map((q) => (
        <QuestionScoreCard key={q.id} q={q} view={view} sectionId={section.id} color={color} act={act} />
      ))}
    </div>
  );
}

/** Colour of a score button once chosen: nothing, part or all of the points. */
function scoreTone(p: number, max: number): string {
  if (p === 0) return "bg-mat text-chalk";
  if (p >= max) return "bg-moss text-bottle-deep";
  return "bg-brass text-bottle-deep";
}

/** One question with every team's answer and the score buttons. Used in the scoring tab and under "Dalje". */
export function QuestionScoreCard({
  q,
  view,
  sectionId,
  act,
  title,
  color,
}: {
  q: QuestionFull;
  view: HostView;
  sectionId: number;
  act: (a: Record<string, unknown>) => Promise<boolean>;
  title?: string;
  /** Section colour for the number coaster; brass when not given. */
  color?: string;
}) {
  const st = view.state;
  const answers = useMemo(() => new Map(view.answers.map((a) => [`${a.teamId}:${a.questionId}`, a])), [view.answers]);
  // Latest answer first; teams that have not answered yet go last, in their usual order.
  const byLatestAnswer = [...view.teams].sort((x, y) => {
    const ax = answers.get(`${x.id}:${q.id}`)?.updatedAt ?? "";
    const ay = answers.get(`${y.id}:${q.id}`)?.updatedAt ?? "";
    return ay.localeCompare(ax);
  });
  const scores = useMemo(() => new Map(view.scores.map((s) => [`${s.teamId}:${s.questionId}`, s])), [view.scores]);
  const sugg = useMemo(() => new Map(view.suggestions.map((s) => [`${s.teamId}:${s.questionId}`, s])), [view.suggestions]);
  const jokers = useMemo(() => new Set(view.jokers.map((j) => `${j.teamId}:${j.sectionId}`)), [view.jokers]);
  const decided = view.teams.filter((t) => scores.get(`${t.id}:${q.id}`)?.base != null).length;
  const steps: number[] = [];
  for (let p = 0; p <= q.maxPoints; p += 0.5) steps.push(p);
  const options = q.maxPoints <= 1 ? [0, 0.5, 1].filter((p) => p <= q.maxPoints) : steps;

  return (
    <article className="panel overflow-hidden" style={color ? { ["--section" as string]: color } : undefined}>
      <header className="flex items-center gap-3 px-3 py-2.5 sm:px-4" style={color ? { background: tint(color, 0.08) } : undefined}>
        <span className="coaster h-9 w-9 shrink-0 text-base">{q.number ?? "•"}</span>
        <div className="min-w-0 flex-1">
          {title && <p className="m-0 text-xs text-chalk-dim">{title}</p>}
          <h3 className="m-0 line-clamp-2 text-sm leading-snug font-bold text-chalk" title={stripNumber(q.text)}>
            {stripNumber(q.text).replace(/\s+/g, " ")}
          </h3>
          {/* Correct answer for the host, to compare with the teams' answers below. */}
          {q.answer && (
            <p className="m-0 mt-1 text-sm leading-snug text-moss" title={q.answer}>
              <span className="font-bold">Tačno: </span>
              {q.answer.replace(/\s+/g, " ")}
            </p>
          )}
          {q.bonusText && q.bonusAnswer && (
            <p className="m-0 text-sm leading-snug text-brass" title={q.bonusAnswer}>
              <span className="font-bold">Bonus: </span>
              {q.bonusAnswer.replace(/\s+/g, " ")}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
          <span className="rounded-full bg-chalk/10 px-2 py-0.5 tabular-nums">max {fmtPoints(q.maxPoints)}</span>
          {st.revealed.includes(q.id) && (
            <span className="inline-flex items-center gap-1 text-moss">
              <Eye className="h-3.5 w-3.5" aria-hidden /> objavljeno
            </span>
          )}
          {view.teams.length > 0 && !st.revealed.includes(q.id) && (
            <span className={`tabular-nums ${decided === view.teams.length ? "text-moss" : "text-chalk-dim"}`}>
              {decided}/{view.teams.length} ocenjeno
            </span>
          )}
        </div>
      </header>

      {view.teams.length === 0 ? (
        <p className="m-0 border-t border-chalk/10 px-4 py-3 text-sm text-chalk-dim">Još nema ekipa u sobi.</p>
      ) : (
        <ul className="m-0 divide-y divide-chalk/10 border-t border-chalk/10 p-0">
          {byLatestAnswer.map((t) => {
            const k = `${t.id}:${q.id}`;
            const a = answers.get(k);
            const s = sugg.get(k);
            const sc = scores.get(k);
            const hint = sc?.base == null ? suggestedBase(s, q.maxPoints) : null;
            const bonusHint =
              sc?.bonus == null && q.bonusText
                ? s?.bonusLevel === "exact"
                  ? st.rules.bonusValue
                  : s?.bonusLevel === "none"
                    ? 0
                    : null
                : null;
            return (
              <li key={t.id} className="grid list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 sm:px-4">
                <div className="min-w-0">
                  <p className="m-0 flex items-center gap-1.5 truncate text-xs text-chalk-dim">
                    <b className="truncate text-sm text-chalk">{t.name}</b>
                    {jokers.has(`${t.id}:${sectionId}`) && <Sparkles className="h-3.5 w-3.5 shrink-0 text-brass" aria-label="džoker" />}
                    {a && (
                      <span className="shrink-0">
                        {fmtTime(a.updatedAt)}
                        {a.revision > 1 ? ` · izmena ${a.revision - 1}` : ""}
                      </span>
                    )}
                  </p>
                  <p className="m-0 truncate text-lg leading-snug">{a?.text || <span className="text-chalk-dim">—</span>}</p>
                  {q.bonusText && <p className="m-0 truncate text-sm text-chalk-dim">Bonus: {a?.bonusText || "—"}</p>}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <div className="flex overflow-hidden rounded-xl bg-bottle-deep/60 p-1 ring-1 ring-chalk/10" role="group" aria-label={`Bodovi za ${t.name}`}>
                    {options.map((p) => {
                      const on = sc?.base === p;
                      return (
                        <button
                          key={p}
                          className={`h-10 min-w-11 rounded-lg px-2 font-sign text-lg font-black tabular-nums transition-colors ${
                            on
                              ? `${scoreTone(p, q.maxPoints)} shadow`
                              : hint === p
                                ? `${hintTone(p)} hover:bg-chalk/10`
                                : "text-chalk-dim hover:bg-chalk/10 hover:text-chalk"
                          }`}
                          aria-pressed={on}
                          title={hint === p ? `Predlog: ${s?.why ?? ""}` : undefined}
                          onClick={() => act({ type: "score", teamId: t.id, questionId: q.id, base: on ? null : p })}
                        >
                          {fmtPoints(p)}
                        </button>
                      );
                    })}
                  </div>
                  {q.bonusText && (
                    <div className="flex gap-1" role="group" aria-label={`Bonus za ${t.name}`}>
                      {[0, st.rules.bonusValue].map((p) => {
                        const on = sc?.bonus === p;
                        return (
                          <button
                            key={p}
                            className={`h-8 min-w-11 rounded-lg px-2 text-sm font-bold ${
                              on
                                ? p === 0
                                  ? "bg-mat text-chalk"
                                  : "bg-moss text-bottle-deep"
                                : bonusHint === p
                                  ? `bg-chalk/10 ${hintTone(p)}`
                                  : "bg-chalk/10 text-chalk-dim hover:text-chalk"
                            }`}
                            aria-pressed={on}
                            onClick={() => act({ type: "score", teamId: t.id, questionId: q.id, bonus: on ? null : p })}
                          >
                            B {fmtPoints(p)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
