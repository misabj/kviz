// Loads an imported edition from the database into the shared EditionFull shape.
import type { DatabaseSync } from "node:sqlite";
import type {
  Attachment,
  EditionFull,
  EditionSummary,
  ImportIssue,
  PlayableMedia,
  QuestionFull,
  RoundFull,
  RuleValue,
  SectionFull,
  SlideLayout,
} from "../../shared/types.ts";
import { json } from "../db/db.ts";
import { editionDisplayTitle } from "../../shared/display.ts";

function seriesIndex(db: DatabaseSync): { id: number; series: string }[] {
  return (db.prepare("SELECT id, series FROM editions").all() as Row[]).map((r) => ({ id: Number(r.id), series: String(r.series) }));
}

function titleOf(r: Row, all: { id: number; series: string }[]): string {
  return editionDisplayTitle({ id: Number(r.id), title: String(r.title), series: String(r.series), number: (r.number as string | null) ?? null }, all);
}

type Row = Record<string, unknown>;

const cache = new Map<number, EditionFull>();

export function invalidateEdition(id: number): void {
  cache.delete(id);
}

export function listEditions(db: DatabaseSync): EditionSummary[] {
  const rows = db
    .prepare(
      `SELECT e.*,
        (SELECT COUNT(*) FROM questions q WHERE q.edition_id=e.id AND q.kind='question' AND q.retired=0) AS qn,
        (SELECT COUNT(*) FROM import_issues i WHERE i.edition_id=e.id AND i.severity <> 'info') AS issues,
        (SELECT COUNT(*) FROM questions q WHERE q.edition_id=e.id AND q.pair_status='review' AND q.retired=0) AS review
       FROM editions e ORDER BY e.imported_at DESC`,
    )
    .all() as Row[];
  const all = seriesIndex(db);
  return rows.map((r) => summary(r, all));
}

function summary(r: Row, all: { id: number; series: string }[]): EditionSummary {
  return {
    id: Number(r.id),
    slug: String(r.slug),
    title: titleOf(r, all),
    series: String(r.series),
    number: (r.number as string | null) ?? null,
    dateLabel: (r.date_label as string | null) ?? null,
    importedAt: String(r.imported_at),
    importCount: Number(r.import_count),
    questionCount: Number(r.qn ?? 0),
    openIssues: Number(r.issues ?? 0),
    reviewPairs: Number(r.review ?? 0),
  };
}

export function loadEdition(db: DatabaseSync, id: number): EditionFull | null {
  const cached = cache.get(id);
  if (cached) return cached;
  const e = db
    .prepare(
      `SELECT e.*,
        (SELECT COUNT(*) FROM questions q WHERE q.edition_id=e.id AND q.kind='question' AND q.retired=0) AS qn,
        (SELECT COUNT(*) FROM import_issues i WHERE i.edition_id=e.id AND i.severity <> 'info') AS issues,
        (SELECT COUNT(*) FROM questions q WHERE q.edition_id=e.id AND q.pair_status='review' AND q.retired=0) AS review
       FROM editions e WHERE e.id=?`,
    )
    .get(id) as Row | undefined;
  if (!e) return null;
  const rounds = db.prepare("SELECT * FROM rounds WHERE edition_id=? ORDER BY ord").all(id) as Row[];
  const sections = db.prepare("SELECT * FROM sections WHERE edition_id=? ORDER BY ord").all(id) as Row[];
  const questions = db.prepare("SELECT * FROM questions WHERE edition_id=? AND retired=0 ORDER BY ord").all(id) as Row[];
  const qBySection = new Map<number, QuestionFull[]>();
  for (const q of questions) {
    const att = json<{ attachments: Attachment[]; playable: PlayableMedia[] }>(q.attachments_json as string, { attachments: [], playable: [] });
    const full: QuestionFull = {
      id: Number(q.id),
      key: String(q.key),
      sectionId: Number(q.section_id),
      ord: Number(q.ord),
      kind: q.kind as QuestionFull["kind"],
      number: (q.number as string | null) ?? null,
      text: String(q.text),
      bonusText: (q.bonus_text as string | null) ?? null,
      answer: (q.answer as string | null) ?? null,
      bonusAnswer: (q.bonus_answer as string | null) ?? null,
      variants: json<string[]>(q.variants_json as string, []),
      maxPoints: Number(q.max_points),
      notes: json<string[]>(q.notes_json as string, []),
      displayMode: q.display_mode as QuestionFull["displayMode"],
      qFile: (q.q_file as string | null) ?? null,
      qSlide: (q.q_slide as number | null) ?? null,
      aFile: (q.a_file as string | null) ?? null,
      aSlide: (q.a_slide as number | null) ?? null,
      pairConfidence: q.pair_confidence as QuestionFull["pairConfidence"],
      pairStatus: q.pair_status as QuestionFull["pairStatus"],
      pairReason: (q.pair_reason as string | null) ?? null,
      layouts: json<SlideLayout[]>(q.layouts_json as string, []),
      answerLayout: json<SlideLayout | null>(q.answer_layout_json as string, null),
      attachments: att.attachments,
      playable: att.playable,
    };
    const list = qBySection.get(full.sectionId) ?? [];
    list.push(full);
    qBySection.set(full.sectionId, list);
  }
  for (const list of qBySection.values()) labelRepeatedNumbers(list);
  const secByRound = new Map<number, SectionFull[]>();
  for (const s of sections) {
    // A section left over from an older import holds only retired questions: not part of the edition.
    if (!qBySection.has(Number(s.id))) continue;
    const full: SectionFull = {
      id: Number(s.id),
      key: String(s.key),
      roundId: Number(s.round_id),
      ord: Number(s.ord),
      name: String(s.name),
      subtitle: (s.subtitle as string | null) ?? null,
      letter: (s.letter as string | null) ?? null,
      letterStatus: s.letter_status as SectionFull["letterStatus"],
      jokerAllowed: !!s.joker_allowed,
      notes: json<string[]>(s.notes_json as string, []),
      introLayout: json<SlideLayout | null>(s.intro_layout_json as string, null),
      questions: (qBySection.get(Number(s.id)) ?? []).sort((a, b) => a.ord - b.ord),
    };
    const list = secByRound.get(full.roundId) ?? [];
    list.push(full);
    secByRound.set(full.roundId, list);
  }
  const roundsFull: RoundFull[] = rounds.map((r) => ({
    id: Number(r.id),
    key: String(r.key),
    ord: Number(r.ord),
    kind: r.kind as RoundFull["kind"],
    title: String(r.title),
    qFile: (r.q_file as string | null) ?? null,
    aFile: (r.a_file as string | null) ?? null,
    intro: json<SlideLayout[]>(r.intro_json as string, []),
    sections: (secByRound.get(Number(r.id)) ?? []).sort((a, b) => a.ord - b.ord),
  }));
  const rules = (db.prepare("SELECT * FROM rules WHERE edition_id=?").all(id) as Row[]).map(
    (r): RuleValue => ({ key: String(r.key), value: json(r.value_json as string, null), status: r.status as RuleValue["status"], source: (r.source as string | null) ?? null }),
  );
  const issues = (db.prepare("SELECT * FROM import_issues WHERE edition_id=? ORDER BY CASE severity WHEN 'error' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, id").all(id) as Row[]).map(
    (r): ImportIssue => ({
      id: Number(r.id),
      kind: String(r.kind),
      severity: r.severity as ImportIssue["severity"],
      target: (r.target as string | null) ?? null,
      message: String(r.message),
      source: (r.source as string | null) ?? null,
    }),
  );
  const full: EditionFull = {
    ...summary(e, seriesIndex(db)),
    sourceDir: String(e.source_dir),
    generalNotes: json<string[]>(e.general_notes_json as string, []),
    archiveImages: json<{ name: string; mediaId: number }[]>(e.archive_images_json as string, []),
    rounds: roundsFull,
    rules,
    issues,
  };
  cache.set(id, full);
  return full;
}

export function allQuestions(ed: EditionFull): QuestionFull[] {
  return ed.rounds.flatMap((r) => r.sections.flatMap((s) => s.questions));
}

export function findSection(ed: EditionFull, id: number): { round: RoundFull; section: SectionFull } | null {
  for (const round of ed.rounds) for (const section of round.sections) if (section.id === id) return { round, section };
  return null;
}

export function findQuestion(ed: EditionFull, id: number): { round: RoundFull; section: SectionFull; question: QuestionFull } | null {
  for (const round of ed.rounds)
    for (const section of round.sections)
      for (const question of section.questions) if (question.id === id) return { round, section, question };
  return null;
}

export function ruleValue<T>(ed: EditionFull, key: string, fallback: T): T {
  const r = ed.rules.find((x) => x.key === key);
  return r ? (r.value as T) : fallback;
}

/**
 * Some sections carry two questions under one number in a row (e.g. two indirekts as "1."):
 * show them as 1a, 1b so teams can tell them apart. Non-adjacent repeats are left alone.
 */
function labelRepeatedNumbers(list: QuestionFull[]): void {
  const qs = list.filter((q) => q.kind === "question");
  for (let i = 0; i < qs.length; ) {
    let j = i + 1;
    while (j < qs.length && qs[j]!.number !== null && qs[j]!.number === qs[i]!.number) j++;
    if (j - i > 1) for (let k = i; k < j; k++) qs[k]!.number = `${qs[k]!.number}${"abcdefgh"[k - i] ?? ""}`;
    i = j;
  }
}
