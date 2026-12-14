import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Images,
  Info,
  ListChecks,
  Loader2,
  OctagonAlert,
  ScrollText,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { EditionFull, ImportIssue, QuestionFull, RuleValue, SectionFull } from "../../shared/types";
import { api, hostMediaUrl } from "../lib/api";
import { fmtPoints } from "../lib/text";
import { stripDates } from "../../shared/display";
import { sectionStyle, tint } from "../lib/sectionStyle";
import { SlideView } from "../components/SlideView";
import { HostHeader } from "./HostApp";

type Tab = "check" | "questions" | "rules" | "archive";
type Correct = (target: string, field: string, value: unknown) => Promise<void>;

export function Review({ id, navigate }: { id: number; navigate: (to: string) => void }) {
  const [ed, setEd] = useState<EditionFull | null>(null);
  const [tab, setTab] = useState<Tab>("check");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<EditionFull>(`/editions/${id}`).then(setEd, (e: Error) => setError(e.message));
  }, [id]);

  const correct = useCallback(
    async (target: string, field: string, value: unknown) => {
      try {
        setEd(await api<EditionFull>(`/editions/${id}/corrections`, { target, field, value }));
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [id],
  );
  const setRule = useCallback(
    async (key: string, value: number | boolean) => {
      try {
        setEd(await api<EditionFull>(`/editions/${id}/rules`, { key, value }));
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [id],
  );

  if (!ed) return <div className="board grid h-full place-items-center">{error ?? <Loader2 className="animate-spin" aria-label="Učitavanje" />}</div>;

  const all = ed.rounds.flatMap((r) => r.sections.flatMap((s) => s.questions));
  const questions = all.filter((q) => q.kind === "question");
  const review = all.filter((q) => q.pairStatus === "review");
  const problems = ed.issues.filter((i) => i.severity !== "info");
  const toCheck = review.length + problems.length;
  const sections = ed.rounds.reduce((n, r) => n + r.sections.length, 0);
  const [series, part] = ed.title.split(" · ");

  const tabs: { k: Tab; label: string; short?: string; count?: number; Icon: typeof Info; alert?: boolean }[] = [
    { k: "check", label: "Za proveru", count: toCheck, Icon: ListChecks, alert: toCheck > 0 },
    { k: "questions", label: "Pitanja", count: questions.length, Icon: ScrollText },
    { k: "rules", label: "Pravila", Icon: SlidersHorizontal },
    { k: "archive", label: "Arhivske tabele", short: "Tabele", count: ed.archiveImages.length, Icon: Images },
  ];

  return (
    <div className="board min-h-full">
      <HostHeader title={ed.title} hideTitle navigate={navigate}>
        <button className="btn btn-ghost px-3 text-sm" onClick={() => navigate("/host")}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> Sva izdanja
        </button>
      </HostHeader>

      <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-5">
        {part && <p className="m-0 text-sm text-chalk-dim">{series}</p>}
        <h1 className="m-0 font-sign text-4xl leading-tight font-black first-letter:uppercase sm:text-5xl">{part ?? series}</h1>
        <ul className="m-0 mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 p-0 text-sm text-chalk-dim">
          <li className="list-none">{questions.length} pitanja</li>
          <li className="list-none">
            {ed.rounds.length} {plural(ed.rounds.length, "deo", "dela", "delova")} · {sections} {plural(sections, "oblast", "oblasti", "oblasti")}
          </li>
          <li className="list-none">
            {toCheck > 0 ? (
              <span className="inline-flex items-center gap-1 text-brass">
                <AlertTriangle className="h-4 w-4" aria-hidden /> {toCheck} za proveru
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-moss">
                <CircleCheck className="h-4 w-4" aria-hidden /> spremno za igru
              </span>
            )}
          </li>
        </ul>
      </div>

      <div className="mx-auto mt-4 max-w-6xl px-4 sm:px-5">
        <div role="tablist" aria-label="Delovi pregleda" className="-mb-px flex gap-1 overflow-x-auto border-b border-chalk/10 [scrollbar-width:none]">
          {tabs.map(({ k, label, short, count, Icon, alert }) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2.5 sm:gap-2 sm:px-3 text-sm font-bold whitespace-nowrap transition-colors ${
                tab === k ? "border-brass text-chalk" : "border-transparent text-chalk-dim hover:text-chalk"
              }`}
            >
              <Icon className={`h-4 w-4 ${tab === k ? "text-brass" : ""}`} aria-hidden />
              {short ? (
                <>
                  <span className="sm:hidden">{short}</span>
                  <span className="hidden sm:inline">{label}</span>
                </>
              ) : (
                label
              )}
              {count !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
                    alert ? "bg-brass text-bottle-deep" : tab === k ? "bg-chalk/15" : "bg-chalk/10"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mx-auto mt-3 max-w-6xl rounded-lg bg-mat px-3 py-2">{error}</p>}
      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-5">
        {tab === "check" && <CheckTab ed={ed} review={review} problems={problems} questionCount={questions.length} correct={correct} goQuestions={() => setTab("questions")} />}
        {tab === "questions" && <QuestionsTab ed={ed} correct={correct} />}
        {tab === "rules" && <RulesTab ed={ed} setRule={setRule} />}
        {tab === "archive" && <ArchiveTab ed={ed} />}
      </main>
    </div>
  );
}

/* ---------------------------------------------------------------- helpers */

/** Serbian count forms: 1 (21…), 2–4 (22–24…), everything else (incl. 11–14). */
function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const t = n % 100;
  if (d === 1 && t !== 11) return one;
  if (d >= 2 && d <= 4 && (t < 12 || t > 14)) return few;
  return many;
}

/** Notes in the archive are often typed in capitals; read them as normal sentences. */
function readable(text: string): string {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 8 || letters !== letters.toUpperCase()) return text;
  return text.toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

function Panel({ title, aside, children, className = "" }: { title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-chalk/10 bg-felt/40 ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-3 border-b border-chalk/10 bg-bottle-deep/40 px-4 py-2.5">
          <h2 className="m-0 min-w-0 text-base font-bold">{title}</h2>
          {aside && <span className="shrink-0 text-sm text-chalk-dim">{aside}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

/* ---------------------------------------------------------------- Za proveru */

const sevIcon = (s: ImportIssue["severity"]) =>
  s === "error" ? (
    <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0 text-mat" aria-label="Greška" />
  ) : s === "warning" ? (
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-label="Upozorenje" />
  ) : (
    <Info className="mt-0.5 h-4 w-4 shrink-0 text-chalk-dim" aria-label="Informacija" />
  );

const KIND_LABEL: Record<string, string> = {
  pair: "Sporni parovi",
  media: "Mediji",
  rule: "Pravila za ručnu proveru",
  structure: "Struktura izdanja",
  answer: "Rešenja",
  letter: "Slova oblasti",
};

function CheckTab({
  ed,
  review,
  problems,
  questionCount,
  correct,
  goQuestions,
}: {
  ed: EditionFull;
  review: QuestionFull[];
  problems: ImportIssue[];
  questionCount: number;
  correct: Correct;
  goQuestions: () => void;
}) {
  const groups = useMemo(() => {
    const m = new Map<string, ImportIssue[]>();
    for (const i of ed.issues) m.set(i.kind, [...(m.get(i.kind) ?? []), i]);
    return [...m.entries()];
  }, [ed.issues]);
  const total = review.length + problems.length;
  const sectionById = (q: QuestionFull) => sectionOf(ed, q);

  return (
    <div className="flex flex-col gap-5">
      {total === 0 ? (
        <div className="flex items-center gap-4 rounded-2xl border border-moss/30 bg-moss/10 p-4 sm:p-5">
          <CircleCheck className="h-10 w-10 shrink-0 text-moss" aria-hidden />
          <div>
            <p className="m-0 font-sign text-2xl font-black">Sve je spremno za igru</p>
            <p className="m-0 text-sm text-chalk-dim">
              Svih {questionCount} pitanja je upareno sa rešenjima.{" "}
              <button className="font-bold text-brass underline-offset-2 hover:underline" onClick={goQuestions}>
                Pogledaj pitanja
              </button>
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-4 rounded-2xl border border-brass/40 bg-brass/10 p-4 sm:p-5">
          <AlertTriangle className="h-10 w-10 shrink-0 text-brass" aria-hidden />
          <div>
            <p className="m-0 font-sign text-2xl font-black">
              {total} {plural(total, "stavka", "stavke", "stavki")} za proveru
            </p>
            <p className="m-0 text-sm text-chalk-dim">
              {review.length > 0 && `${review.length} ${plural(review.length, "par", "para", "parova")} pitanje–rešenje treba potvrditi. `}
              Ostalo je {questionCount - review.length} pitanja upareno automatski.
            </p>
          </div>
        </div>
      )}

      {review.length > 0 && (
        <Panel title="Parovi pitanje–rešenje za potvrdu" aside={review.length}>
          <ul className="m-0 divide-y divide-chalk/10 p-0">
            {review.map((q) => (
              <QuestionRow key={q.id} q={q} section={sectionById(q)} correct={correct} defaultOpen />
            ))}
          </ul>
        </Panel>
      )}

      {groups.map(([kind, items]) => (
        <Panel key={kind} title={KIND_LABEL[kind] ?? kind} aside={items.length}>
          <ul className="m-0 divide-y divide-chalk/10 p-0">
            {items.map((i) => (
              <li key={i.id} className="flex list-none gap-3 px-4 py-3">
                {sevIcon(i.severity)}
                <span className="min-w-0 text-sm">
                  {readable(stripDates(i.message))}
                  {i.source && <span className="mt-0.5 line-clamp-2 block text-xs text-chalk-dim">Izvor: {readable(stripDates(i.source))}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ))}

      {ed.generalNotes.length > 0 && (
        <Panel title="Napomene izdanja" aside={ed.generalNotes.length}>
          <ul className="m-0 divide-y divide-chalk/10 p-0">
            {ed.generalNotes.map((n, i) => (
              <li key={i} className="flex list-none gap-3 px-4 py-3 text-sm">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-chalk-dim" aria-hidden />
                {readable(n)}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function sectionOf(ed: EditionFull, q: QuestionFull): SectionFull {
  for (const r of ed.rounds) for (const s of r.sections) if (s.id === q.sectionId) return s;
  throw new Error("section");
}

/* ---------------------------------------------------------------- Pitanja */

function QuestionsTab({ ed, correct }: { ed: EditionFull; correct: Correct }) {
  const [query, setQuery] = useState("");
  const [onlyReview, setOnlyReview] = useState(false);
  const q = fold(query.trim());
  const match = (x: QuestionFull) =>
    (!onlyReview || x.pairStatus === "review") &&
    (!q || fold(`${x.number ?? ""} ${x.text} ${x.answer ?? ""} ${x.variants.join(" ")}`).includes(q));
  const filtering = !!q || onlyReview;
  const shown = ed.rounds.flatMap((r) => r.sections.flatMap((s) => s.questions)).filter((x) => x.kind === "question" && match(x)).length;

  const jump = (id: number) => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <label className="relative block">
          <span className="sr-only">Pretraga pitanja</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-chalk-dim" aria-hidden />
          <input className="field w-full pl-9 text-sm" placeholder="Traži pitanje ili rešenje" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="mt-2 flex items-center gap-2 text-sm text-chalk-dim">
          <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} /> Samo nepotvrđeni parovi
        </label>
        <nav aria-label="Oblasti" className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] lg:flex-col lg:gap-0.5 lg:overflow-visible">
          {ed.rounds.map((r) => (
            <div key={r.id} className="contents lg:block">
              <p className="m-0 hidden px-2 pt-3 pb-1 text-xs font-bold text-chalk-dim lg:block">{r.title}</p>
              {r.sections.map((s, i) => {
                const st = sectionStyle(s.name, i);
                const pending = s.questions.filter((x) => x.pairStatus === "review").length;
                return (
                  <button
                    key={s.id}
                    onClick={() => jump(s.id)}
                    className="flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm whitespace-nowrap ring-1 ring-chalk/10 hover:bg-chalk/5 lg:ring-0"
                  >
                    <st.Icon className="h-4 w-4 shrink-0" style={{ color: st.color }} aria-hidden />
                    <span className="truncate font-sign font-bold" style={{ color: st.color }}>
                      {s.name}
                    </span>
                    <span className="ml-auto pl-2 text-xs text-chalk-dim tabular-nums">
                      {pending > 0 ? <span className="text-brass">{pending}!</span> : s.questions.filter((x) => x.kind === "question").length}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col gap-8">
        {filtering && (
          <p className="m-0 text-sm text-chalk-dim">
            Prikazano {shown} {plural(shown, "pitanje", "pitanja", "pitanja")}.{" "}
            <button
              className="font-bold text-brass hover:underline"
              onClick={() => {
                setQuery("");
                setOnlyReview(false);
              }}
            >
              Prikaži sva
            </button>
          </p>
        )}
        {ed.rounds.map((r) => (
          <section key={r.id} className="flex flex-col gap-4">
            <h2 className="m-0 font-sign text-3xl font-black">{r.title}</h2>
            {r.sections.map((s, i) => {
              const list = s.questions.filter((x) => (x.kind === "info" ? !filtering : match(x)));
              if (filtering && list.length === 0) return null;
              return <SectionBlock key={s.id} s={s} index={i} questions={list} correct={correct} />;
            })}
          </section>
        ))}
      </div>
    </div>
  );
}

function SectionBlock({ s, index, questions, correct }: { s: SectionFull; index: number; questions: QuestionFull[]; correct: Correct }) {
  const st = sectionStyle(s.name, index);
  const t = `s|${s.key}`;
  return (
    <section id={`sec-${s.id}`} className="scroll-mt-24 overflow-hidden rounded-2xl border border-chalk/10 bg-felt/40" style={{ ["--section" as string]: st.color }}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-chalk/10 px-3 py-2.5 sm:px-4" style={{ background: tint(st.color, 0.1) }}>
        <st.Icon className="h-5 w-5 shrink-0" style={{ color: st.color }} aria-hidden />
        <input
          aria-label="Naziv oblasti"
          className="min-w-0 flex-1 basis-44 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 font-sign text-2xl font-black hover:border-chalk/20 focus:border-brass focus:bg-bottle-deep/60 focus:outline-none"
          style={{ color: st.color }}
          defaultValue={s.name}
          onBlur={(e) => e.target.value !== s.name && void correct(t, "name", e.target.value)}
        />
        <div className="flex items-center gap-2 text-sm">
          <label className="flex items-center gap-1.5 text-chalk-dim">
            Slovo
            <input
              className="w-11 rounded-md border border-chalk/20 bg-bottle-deep/60 py-1 text-center font-sign text-lg font-black text-chalk focus:border-brass focus:outline-none"
              defaultValue={s.letter ?? ""}
              maxLength={3}
              onBlur={(e) => e.target.value !== (s.letter ?? "") && void correct(t, "letter", e.target.value || null)}
            />
          </label>
          {s.letterStatus === "inferred" && s.letter ? (
            <button className="btn btn-ghost min-h-0 px-2 py-1 text-xs" onClick={() => void correct(t, "letter", s.letter)} title="Slovo je izvedeno iz rešenja">
              <Check className="h-3.5 w-3.5" aria-hidden /> Potvrdi
            </button>
          ) : s.letter ? (
            <span className="inline-flex items-center gap-1 text-xs text-moss">
              <Check className="h-3.5 w-3.5" aria-hidden /> potvrđeno
            </span>
          ) : null}
          <label className="ml-1 flex items-center gap-1.5 text-chalk-dim">
            <input type="checkbox" checked={s.jokerAllowed} onChange={(e) => void correct(t, "jokerAllowed", e.target.checked)} /> Džoker
          </label>
        </div>
        {(s.subtitle || s.notes.length > 0) && (
          <p className="m-0 w-full text-sm text-chalk-dim">
            {s.subtitle}
            {s.notes.length > 0 && <span className="text-brass"> {readable(s.notes.join(" "))}</span>}
          </p>
        )}
      </header>
      <ul className="m-0 divide-y divide-chalk/10 p-0">
        {questions.map((q) => (
          <QuestionRow key={q.id} q={q} section={s} correct={correct} defaultOpen={q.pairStatus === "review"} />
        ))}
      </ul>
    </section>
  );
}

/** A question folded to one line (number, text, answer, points, status); opens into the editor. */
function QuestionRow({ q, section, correct, defaultOpen = false }: { q: QuestionFull; section: SectionFull; correct: Correct; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  if (q.kind === "info") {
    return (
      <li className="flex list-none items-center gap-3 px-3 py-2 text-sm text-chalk-dim sm:px-4">
        <Info className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">Info slajd: {q.text.split("\n")[0]}</span>
      </li>
    );
  }
  const st = sectionStyle(section.name);
  return (
    <li className={`list-none ${q.pairStatus === "review" ? "bg-mat/10" : ""}`}>
      <button
        className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-chalk/5 sm:px-4"
        onClick={() => setOpen((x) => !x)}
        aria-expanded={open}
      >
        <span className="coaster mt-0.5 h-8 w-8 shrink-0 text-sm" style={{ ["--section" as string]: st.color }}>
          {q.number ?? "•"}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`text-sm ${open ? "block" : "line-clamp-2"}`}>{q.text}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
            <b className="text-brass">{q.answer ?? "—"}</b>
            {q.bonusText && <span className="text-xs text-chalk-dim">+ bonus</span>}
            {q.playable.length > 0 && <span className="text-xs text-chalk-dim">{q.playable.length} medij</span>}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-xs">
          <span className="rounded-full bg-chalk/10 px-2 py-0.5 tabular-nums">{fmtPoints(q.maxPoints)} b</span>
          {q.pairStatus === "review" ? (
            <span className="inline-flex items-center gap-1 text-mat">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> proveri
            </span>
          ) : q.pairStatus === "confirmed" ? (
            <span className="inline-flex items-center gap-1 text-moss">
              <Check className="h-3.5 w-3.5" aria-hidden /> potvrđeno
            </span>
          ) : null}
        </span>
        <ChevronDown className={`mt-1.5 h-4 w-4 shrink-0 text-chalk-dim transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && <QuestionEditor q={q} correct={correct} />}
    </li>
  );
}

function QuestionEditor({ q, correct }: { q: QuestionFull; correct: Correct }) {
  const [slides, setSlides] = useState(q.pairStatus === "review");
  const t = `q|${q.key}`;
  return (
    <div className="border-t border-chalk/10 bg-bottle-deep/30 px-3 py-3 sm:px-4 sm:pl-15">
      {(q.bonusText || q.notes.length > 0 || q.attachments.length > 0) && (
        <div className="mb-3 flex flex-col gap-1 text-sm">
          {q.bonusText && <p className="m-0 text-brass">Bonus: {q.bonusText}</p>}
          {q.notes.length > 0 && <p className="m-0 text-brass">Napomena: {readable(q.notes.join(" "))}</p>}
          {q.attachments.length > 0 && (
            <p className="m-0 text-chalk-dim">Priloženi slajdovi: {q.attachments.map((a) => `${a.slide} (${a.reason})`).join("; ")}</p>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_6rem_10rem]">
        <label className="flex flex-col gap-1 text-xs text-chalk-dim">
          Rešenje
          <input className="field text-sm" defaultValue={q.answer ?? ""} onBlur={(e) => e.target.value !== (q.answer ?? "") && void correct(t, "answer", e.target.value || null)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-chalk-dim">
          Prihvatljive varijante (jedna po redu)
          <textarea
            className="field min-h-11 text-sm"
            rows={Math.max(1, q.variants.length)}
            defaultValue={q.variants.join("\n")}
            onBlur={(e) => {
              const v = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean);
              if (v.join("\n") !== q.variants.join("\n")) void correct(t, "variants", v);
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-chalk-dim">
          Poena
          <select className="field text-sm" value={q.maxPoints} onChange={(e) => void correct(t, "maxPoints", Number(e.target.value))}>
            {[0.5, 1, 1.5, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{fmtPoints(n)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-chalk-dim">
          Prikaz na TV-u
          <select className="field text-sm" value={q.displayMode} onChange={(e) => void correct(t, "displayMode", e.target.value)}>
            <option value="text">Tekst + slike</option>
            <option value="slide">Originalni slajd</option>
          </select>
        </label>
        {q.bonusText && (
          <label className="flex flex-col gap-1 text-xs text-chalk-dim sm:col-span-2">
            Rešenje bonusa
            <input className="field text-sm" defaultValue={q.bonusAnswer ?? ""} onBlur={(e) => e.target.value !== (q.bonusAnswer ?? "") && void correct(t, "bonusAnswer", e.target.value || null)} />
          </label>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost px-3 text-sm" onClick={() => setSlides((x) => !x)} aria-expanded={slides}>
          <ChevronDown className={`h-4 w-4 transition-transform ${slides ? "rotate-180" : ""}`} aria-hidden /> {slides ? "Sakrij slajdove" : "Prikaži slajdove"}
        </button>
        {q.pairStatus !== "confirmed" && (
          <button className="btn btn-brass px-3 text-sm" onClick={() => void correct(t, "pairConfirm", { aFile: q.aFile, aSlide: q.aSlide })} disabled={!q.aSlide && !q.answer}>
            <Check className="h-4 w-4" aria-hidden /> {q.aSlide ? "Potvrdi par" : "Potvrdi rešenje"}
          </button>
        )}
        {q.playable.map((p) => (
          <span key={p.mediaId} className={`rounded-full px-2.5 py-1 text-xs ${p.supported ? "bg-chalk/10" : "bg-mat/30 text-chalk"}`}>
            {p.label}
            {!p.supported && " — format se ne može pustiti"}
          </span>
        ))}
        <span className="ml-auto text-xs text-chalk-dim" title={q.pairReason ?? undefined}>
          {q.pairStatus === "review" ? "Treba potvrditi" : q.pairStatus === "confirmed" ? "Ručno potvrđeno" : "Automatski upareno"}
          {q.pairReason ? ` · ${q.pairReason}` : ""}
        </span>
      </div>
      {slides && (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            <p className="m-0 mb-1 text-xs text-chalk-dim">
              Pitanje · {stripDates(q.qFile ?? "")} slajd {q.qSlide}
            </p>
            <div className="flex flex-col gap-2">
              {q.layouts.map((l, i) => (
                <SlideView key={i} layout={l} mediaUrl={hostMediaUrl} />
              ))}
            </div>
          </div>
          <div>
            <p className="m-0 mb-1 text-xs text-chalk-dim">
              Rešenje · {q.aFile ? stripDates(q.aFile) : "—"} slajd {q.aSlide ?? "—"}
            </p>
            {q.answerLayout ? <SlideView layout={q.answerLayout} mediaUrl={hostMediaUrl} /> : <p className="text-mat">Nema uparenog slajda.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Pravila */

const RULE_TEXT: Record<string, { label: string; kind: "number" | "bool" | "list" }> = {
  bonusValue: { label: "Vrednost bonusa", kind: "number" },
  jokerMultiplier: { label: "Džoker množi osnovne poene ×", kind: "number" },
  bonusDoubledByJoker: { label: "Džoker duplira i bonus", kind: "bool" },
  jokersPerGame: { label: "Broj džokera po partiji (oba poluvremena)", kind: "number" },
  showLetterToTeams: { label: "Ekipe vide slovo oblasti", kind: "bool" },
  jokerSections: { label: "Oblasti sa džokerom", kind: "list" },
};

function RulesTab({ ed, setRule }: { ed: EditionFull; setRule: (k: string, v: number | boolean) => Promise<void> }) {
  const unchecked = ed.rules.filter((r) => r.status === "default").length;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 max-w-3xl text-sm text-chalk-dim">
        {unchecked > 0
          ? `${unchecked} ${plural(unchecked, "pravilo izvor ne navodi", "pravila izvor ne navodi", "pravila izvor ne navodi")}, pa važi podrazumevana vrednost — proverite ih pre igre.`
          : "Sva pravila su pročitana iz izvora ili ih je podesio voditelj."}{" "}
        U sobi ih možete menjati i tokom igre.
      </p>
      <Panel>
        <ul className="m-0 divide-y divide-chalk/10 p-0">
          {ed.rules.map((r) => (
            <RuleRow key={r.key} r={r} setRule={setRule} />
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function RuleRow({ r, setRule }: { r: RuleValue; setRule: (k: string, v: number | boolean) => Promise<void> }) {
  const meta = RULE_TEXT[r.key] ?? { label: r.key, kind: "list" as const };
  const badge =
    r.status === "confirmed"
      ? { text: "Iz izvora", cls: "bg-moss/15 text-moss ring-moss/30" }
      : r.status === "host"
        ? { text: "Podesio voditelj", cls: "bg-chalk/10 text-chalk ring-chalk/20" }
        : { text: "Podrazumevano — proveri", cls: "bg-brass/15 text-brass ring-brass/40" };
  return (
    <li className="flex list-none flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="m-0 font-bold">{meta.label}</p>
        {meta.kind === "list" && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(r.value as string[]).length === 0 && <span className="text-sm text-chalk-dim">—</span>}
            {(r.value as string[]).map((name) => {
              const st = sectionStyle(name);
              return (
                <span key={name} className="rounded-full px-2.5 py-0.5 font-sign text-sm font-bold" style={{ color: st.color, background: tint(st.color, 0.12) }}>
                  {name}
                </span>
              );
            })}
          </div>
        )}
        {r.source && (
          <p className="m-0 mt-1 line-clamp-2 text-xs text-chalk-dim" title={r.source}>
            Izvor: {readable(stripDates(r.source))}
          </p>
        )}
      </div>
      <div className="flex items-center gap-3">
        {meta.kind === "number" && (
          <input
            type="number"
            step={0.5}
            min={0}
            aria-label={meta.label}
            className="field w-20 text-center"
            defaultValue={Number(r.value)}
            onBlur={(e) => Number(e.target.value) !== Number(r.value) && void setRule(r.key, Number(e.target.value))}
          />
        )}
        {meta.kind === "bool" && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={!!r.value} onChange={(e) => void setRule(r.key, e.target.checked)} />
            {r.value ? "Da" : "Ne"}
          </label>
        )}
        <span className={`rounded-full px-2.5 py-1 text-xs whitespace-nowrap ring-1 ${badge.cls}`}>{badge.text}</span>
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- Arhivske tabele */

function ArchiveTab({ ed }: { ed: EditionFull }) {
  const [open, setOpen] = useState<number | null>(null);
  const img = open !== null ? ed.archiveImages[open] : undefined;

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : Math.min(ed.archiveImages.length - 1, i + 1)));
      if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : Math.max(0, i - 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, ed.archiveImages.length]);

  if (ed.archiveImages.length === 0) return <p className="text-chalk-dim">Izdanje nema arhivske tabele.</p>;
  return (
    <>
      <p className="m-0 mb-3 text-sm text-chalk-dim">Rezultati sa originalnih večeri. Kliknite na tabelu da je uvećate.</p>
      <ul className="m-0 grid grid-cols-2 gap-3 p-0 md:grid-cols-3">
        {ed.archiveImages.map((a, i) => (
          <li key={a.mediaId} className="list-none">
            <button
              className="group block w-full overflow-hidden rounded-xl border border-chalk/10 bg-bottle-deep/60 text-left transition-colors hover:border-brass/50"
              onClick={() => setOpen(i)}
              aria-label={`Uvećaj tabelu ${a.name}`}
            >
              <img src={hostMediaUrl(a.mediaId)} alt="" loading="lazy" className="aspect-4/3 w-full object-cover transition-transform group-hover:scale-[1.02]" />
              <span className="block px-3 py-2 text-xs text-chalk-dim">Tabela {i + 1}</span>
            </button>
          </li>
        ))}
      </ul>
      {img && (
        <div role="dialog" aria-modal="true" aria-label={`Tabela ${open! + 1}`} className="fixed inset-0 z-50 flex flex-col bg-bottle-deep p-3 sm:p-6" onClick={() => setOpen(null)}>
          <div className="flex items-center justify-between gap-3 pb-3">
            <span className="text-sm text-chalk-dim">
              Tabela {open! + 1} od {ed.archiveImages.length}
            </span>
            <button className="btn btn-ghost px-2.5" aria-label="Zatvori" onClick={() => setOpen(null)}>
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <img src={hostMediaUrl(img.mediaId)} alt={`Arhivska tabela ${open! + 1}`} className="min-h-0 flex-1 object-contain" onClick={(e) => e.stopPropagation()} />
          <div className="flex justify-center gap-3 pt-3" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-ghost" disabled={open === 0} onClick={() => setOpen((i) => Math.max(0, (i ?? 0) - 1))}>
              <ChevronLeft className="h-5 w-5" aria-hidden /> Prethodna
            </button>
            <button className="btn btn-ghost" disabled={open === ed.archiveImages.length - 1} onClick={() => setOpen((i) => Math.min(ed.archiveImages.length - 1, (i ?? 0) + 1))}>
              Sledeća <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
