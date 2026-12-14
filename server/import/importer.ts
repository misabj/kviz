// Imports one edition folder into the database. Source files are only read, never modified.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { stripDates } from "../../shared/display.ts";
import type { Attachment, PlayableMedia, SlideElement, SlideLayout } from "../../shared/types.ts";
import { mediaDir, mediaRelPath } from "../config.ts";
import { json, nowIso, tx } from "../db/db.ts";
import { buildVariants } from "../game/matching.ts";
import { readNotesLines, parseNotes, rulesFromNotes, type RuleDraft } from "./notes.ts";
import { readDeck, type RawDeck, type RawMedia, type RawSlide } from "./pptx.ts";
import { buildRound, inferLetter, knownSectionName, sectionNamesFromSlide, type IssueDraft, type RoundDraft } from "./structure.ts";
import { normKey, fitsLetter } from "./text.ts";

const MIME: Record<string, { mime: string; kind: "image" | "video" | "audio"; supported: boolean }> = {
  png: { mime: "image/png", kind: "image", supported: true },
  jpg: { mime: "image/jpeg", kind: "image", supported: true },
  jpeg: { mime: "image/jpeg", kind: "image", supported: true },
  gif: { mime: "image/gif", kind: "image", supported: true },
  bmp: { mime: "image/bmp", kind: "image", supported: true },
  svg: { mime: "image/svg+xml", kind: "image", supported: true },
  webp: { mime: "image/webp", kind: "image", supported: true },
  emf: { mime: "image/emf", kind: "image", supported: false },
  wmf: { mime: "image/wmf", kind: "image", supported: false },
  tif: { mime: "image/tiff", kind: "image", supported: false },
  tiff: { mime: "image/tiff", kind: "image", supported: false },
  mp4: { mime: "video/mp4", kind: "video", supported: true },
  m4v: { mime: "video/mp4", kind: "video", supported: true },
  webm: { mime: "video/webm", kind: "video", supported: true },
  mov: { mime: "video/quicktime", kind: "video", supported: false },
  wmv: { mime: "video/x-ms-wmv", kind: "video", supported: false },
  avi: { mime: "video/x-msvideo", kind: "video", supported: false },
  mpg: { mime: "video/mpeg", kind: "video", supported: false },
  mpeg: { mime: "video/mpeg", kind: "video", supported: false },
  mp3: { mime: "audio/mpeg", kind: "audio", supported: true },
  m4a: { mime: "audio/mp4", kind: "audio", supported: true },
  wav: { mime: "audio/wav", kind: "audio", supported: true },
  ogg: { mime: "audio/ogg", kind: "audio", supported: true },
  wma: { mime: "audio/x-ms-wma", kind: "audio", supported: false },
};

export interface EditionFiles {
  dir: string;
  folderName: string;
  firstQ?: string;
  firstA?: string;
  secondQ?: string;
  secondA?: string;
  tiebreak?: string;
  notes?: string;
  archiveImages: string[];
  other: string[];
}

export function discoverFiles(dir: string): EditionFiles {
  const files: EditionFiles = { dir, folderName: path.basename(dir), archiveImages: [], other: [] };
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    const k = normKey(name);
    if (st.isDirectory()) {
      if (/TABELA/.test(k)) {
        for (const img of fs.readdirSync(abs).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
          if (/\.(png|jpe?g|gif|webp)$/i.test(img)) files.archiveImages.push(path.join(abs, img));
      }
      continue;
    }
    if (/\.pptx$/i.test(name)) {
      if (/PRVO POLUVREME PITANJA/.test(k)) files.firstQ = abs;
      else if (/PRVO POLUVREME ODGOVORI/.test(k)) files.firstA = abs;
      else if (/DRUGO POLUVREME PITANJA/.test(k)) files.secondQ = abs;
      else if (/DRUGO POLUVREME ODGOVORI/.test(k)) files.secondA = abs;
      else if (/PRODUZECI/.test(k)) files.tiebreak = abs;
      else files.other.push(abs);
    } else if (/^napomene\.(docx|txt)$/i.test(name)) files.notes = abs;
    else files.other.push(abs);
  }
  return files;
}

function sourceHash(files: EditionFiles): string {
  const h = crypto.createHash("sha256");
  const all = [files.firstQ, files.firstA, files.secondQ, files.secondA, files.tiebreak, files.notes, ...files.archiveImages];
  for (const f of all) {
    if (!f) continue;
    const st = fs.statSync(f);
    h.update(`${path.basename(f)}:${st.size}:${st.mtimeMs}\n`);
  }
  return h.digest("hex");
}

class MediaStore {
  private cache = new Map<string, number>();
  constructor(private db: DatabaseSync) {}

  put(bytes: Uint8Array, ext: string): number {
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    const cached = this.cache.get(sha);
    if (cached) return cached;
    const existing = this.db.prepare("SELECT id FROM media WHERE sha256 = ?").get(sha) as { id: number } | undefined;
    if (existing) {
      this.cache.set(sha, existing.id);
      return existing.id;
    }
    const e = ext.toLowerCase();
    const info = MIME[e] ?? { mime: "application/octet-stream", kind: "image" as const, supported: false };
    const rel = mediaRelPath(sha, e);
    const abs = path.join(mediaDir(), rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (!fs.existsSync(abs)) fs.writeFileSync(abs, bytes);
    const r = this.db
      .prepare("INSERT INTO media (sha256, ext, mime, kind, bytes, supported, rel_path) VALUES (?,?,?,?,?,?,?)")
      .run(sha, e, info.mime, info.kind, bytes.length, info.supported ? 1 : 0, rel);
    const id = Number(r.lastInsertRowid);
    this.cache.set(sha, id);
    return id;
  }

  supported(id: number): boolean {
    const r = this.db.prepare("SELECT supported FROM media WHERE id = ?").get(id) as { supported: number } | undefined;
    return !!r?.supported;
  }
}

export interface ImportResult {
  editionId: number;
  slug: string;
  title: string;
  created: boolean;
  questions: number;
  issues: number;
  reviewPairs: number;
}

interface Ctx {
  db: DatabaseSync;
  store: MediaStore;
  issues: IssueDraft[];
}

function storeRaw(ctx: Ctx, deck: RawDeck, m: RawMedia | undefined, slide: RawSlide, what: string): number | undefined {
  if (!m) return undefined;
  const src = `${deck.file} · slajd ${slide.index}`;
  if (!m.zipPath) {
    ctx.issues.push({
      kind: "media",
      severity: "error",
      target: null,
      message: m.external
        ? `${what} je spoljna veza („${m.target}“) i nije ugrađen u prezentaciju.`
        : `${what} nedostaje u prezentaciji („${m.target}“).`,
      source: src,
    });
    return undefined;
  }
  const bytes = deck.readMedia(m.zipPath);
  if (!bytes) return undefined;
  const ext = path.extname(m.zipPath).slice(1);
  const id = ctx.store.put(bytes, ext);
  if (!ctx.store.supported(id)) {
    ctx.issues.push({
      kind: "media",
      severity: "warning",
      target: null,
      message: `${what} u formatu .${ext} se ne može pustiti u pregledaču. Konvertuj ga (npr. u MP4/MP3) i ponovo uvezi.`,
      source: src,
    });
  }
  return id;
}

function toLayout(ctx: Ctx, deck: RawDeck, slide: RawSlide): SlideLayout {
  const elements: SlideElement[] = [];
  for (const e of slide.elements) {
    const base = { x: e.x, y: e.y, w: e.w, h: e.h, ...(e.rot ? { rot: e.rot } : {}) };
    if (e.kind === "text" || e.kind === "line") {
      elements.push({ kind: e.kind, ...base, ...(e.fill ? { fill: e.fill } : {}), ...(e.anchor ? { anchor: e.anchor } : {}), ...(e.paragraphs ? { paragraphs: e.paragraphs } : {}) });
      continue;
    }
    const label = e.kind === "video" ? "Video" : e.kind === "audio" ? "Zvuk" : "Slika";
    const mediaId = storeRaw(ctx, deck, e.media, slide, label);
    const posterId = e.poster ? storeRaw(ctx, deck, e.poster, slide, "Sličica videa") : undefined;
    if (mediaId === undefined) {
      elements.push({ kind: "missing", ...base, label: `${label} nedostaje` });
      continue;
    }
    elements.push({ kind: e.kind, ...base, mediaId, ...(posterId !== undefined ? { posterId } : {}) });
  }
  const bgMediaId = slide.bg ? storeRaw(ctx, deck, slide.bg, slide, "Pozadina") : undefined;
  return {
    aspect: deck.aspect,
    ...(bgMediaId !== undefined ? { bgMediaId } : {}),
    ...(slide.bgColor ? { bgColor: slide.bgColor } : {}),
    elements,
    source: { file: deck.file, slide: slide.index },
  };
}

function playableOf(layouts: SlideLayout[], supported: (id: number) => boolean): PlayableMedia[] {
  const out: PlayableMedia[] = [];
  for (const l of layouts)
    for (const e of l.elements)
      if ((e.kind === "video" || e.kind === "audio") && e.mediaId !== undefined)
        out.push({
          mediaId: e.mediaId,
          kind: e.kind,
          supported: supported(e.mediaId),
          label: `${e.kind === "video" ? "Video" : "Zvuk"} · slajd ${l.source.slide}`,
        });
  return out;
}

const ROUND_TITLES: Record<RoundDraft["kind"], string> = {
  first: "Prvo poluvreme",
  second: "Drugo poluvreme",
  tiebreak: "Produžeci",
};

export function importEdition(db: DatabaseSync, dir: string): ImportResult {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Folder ne postoji: ${dir}`);
  const files = discoverFiles(dir);
  const issues: IssueDraft[] = [];
  const ctx: Ctx = { db, store: new MediaStore(db), issues };

  const deck = (f?: string) => (f ? readDeck(f, path.basename(f)) : null);
  const firstQ = deck(files.firstQ);
  const firstA = deck(files.firstA);
  const secondQ = deck(files.secondQ);
  const secondA = deck(files.secondA);
  const tieDeck = deck(files.tiebreak);

  const rounds: RoundDraft[] = [
    buildRound("first", ROUND_TITLES.first, firstQ, firstA, issues),
    buildRound("second", ROUND_TITLES.second, secondQ, secondA, issues),
  ];
  if (tieDeck) rounds.push(buildRound("tiebreak", ROUND_TITLES.tiebreak, tieDeck, null, issues));
  else issues.push({ kind: "structure", severity: "info", target: "tiebreak", message: "Izdanje nema prezentaciju sa produžecima.", source: null });

  // Section names and joker areas from the overview slides.
  const allPreamble = rounds.flatMap((r) => r.preamble);
  const namesSlide = allPreamble.find((s) => /^OBLASTI$/i.test(s.lines[0] ?? ""));
  const jokerSlide = allPreamble.find((s) => /DŽOKER|DZOKER/i.test(s.lines[0] ?? ""));
  const names = namesSlide ? sectionNamesFromSlide(namesSlide.lines) : [];
  const jokerNames = new Set((jokerSlide ? sectionNamesFromSlide(jokerSlide.lines) : []).map(normKey));
  const regularSections = rounds
    .filter((r) => r.kind !== "tiebreak")
    .reduce((n, r) => n + r.sections.filter((sec) => !/PITANJA SA BROJEM/i.test(sec.title ?? "")).length, 0);
  if (!namesSlide) {
    issues.push({ kind: "structure", severity: "warning", target: null, message: "Nije pronađen slajd „OBLASTI“ — nazivi oblasti su privremeni, upiši ih ručno.", source: null });
  } else if (names.length !== regularSections) {
    issues.push({
      kind: "structure",
      // With a half's questions missing the count cannot match; that gap is already reported.
      severity: files.firstQ && files.secondQ ? "warning" : "info",
      target: null,
      message: `Slajd „OBLASTI“ navodi ${names.length} oblasti, a u prezentacijama je pronađeno ${regularSections}. Proveri nazive.`,
      source: `${namesSlide.file} · slajd ${namesSlide.index}`,
    });
  }
  if (!jokerSlide) {
    issues.push({ kind: "rule", severity: "warning", target: null, message: "Nije pronađen slajd sa oblastima za džoker — podesi ih ručno.", source: null });
  }

  // Notes.
  const noteLines = files.notes ? readNotesLines(files.notes) : [];
  if (!files.notes) issues.push({ kind: "rule", severity: "info", target: null, message: "Izdanje nema Napomene — pravila bodovanja su podrazumevana.", source: null });
  const notes = parseNotes(noteLines, names);
  const ruleDrafts: RuleDraft[] = rulesFromNotes(noteLines);
  ruleDrafts.push({
    key: "jokerSections",
    value: [...jokerNames],
    status: jokerSlide ? "confirmed" : "default",
    source: jokerSlide ? `${jokerSlide.file} · slajd ${jokerSlide.index}: ${jokerSlide.lines.slice(1).join(", ")}` : null,
  });
  for (const r of ruleDrafts)
    if (r.status === "default")
      issues.push({ kind: "rule", severity: "info", target: `rule:${r.key}`, message: ruleHint(r), source: null });

  // A misspelled folder ("Kviz utrokom") belongs to the same series as the others.
  const editionTitle = files.folderName.replace(/\butrokom\b/i, "utorkom");
  const [series, dateLabel] = editionTitle.split(/\s+-\s+/);
  const letterQuiz = /na slovo/i.test(series ?? editionTitle);
  // The edition number from any of its decks ("131. kviz - Drugo poluvreme - pitanja.pptx").
  const number =
    [files.firstQ, files.firstA, files.secondQ, files.secondA, files.tiebreak]
      .map((x) => (x ? /^(\d+)\.\s*kviz/i.exec(path.basename(x))?.[1] : undefined))
      .find(Boolean) ?? null;
  // The slug stays tied to the folder name, so an edition keeps its row across title fixes.
  const slug = normKey(files.folderName).toLowerCase().replace(/ /g, "-");

  let created = false;
  let editionId = 0;
  let questionCount = 0;

  tx(db, () => {
    const existing = db.prepare("SELECT id FROM editions WHERE slug = ?").get(slug) as { id: number } | undefined;
    const archive = files.archiveImages.map((f) => ({
      name: path.basename(f),
      mediaId: ctx.store.put(new Uint8Array(fs.readFileSync(f)), path.extname(f).slice(1)),
    }));
    if (existing) {
      editionId = existing.id;
      db.prepare(
        "UPDATE editions SET title=?, series=?, number=?, date_label=?, source_dir=?, imported_at=?, import_count=import_count+1, source_hash=?, archive_images_json=?, general_notes_json=? WHERE id=?",
      ).run(editionTitle, series ?? editionTitle, number, dateLabel ?? null, dir, nowIso(), sourceHash(files), JSON.stringify(archive), JSON.stringify(notes.general), editionId);
    } else {
      created = true;
      const r = db
        .prepare(
          "INSERT INTO editions (slug, title, series, number, date_label, source_dir, imported_at, source_hash, archive_images_json, general_notes_json) VALUES (?,?,?,?,?,?,?,?,?,?)",
        )
        .run(slug, editionTitle, series ?? editionTitle, number, dateLabel ?? null, dir, nowIso(), sourceHash(files), JSON.stringify(archive), JSON.stringify(notes.general));
      editionId = Number(r.lastInsertRowid);
    }

    const keepRounds: string[] = [];
    const keepSections: string[] = [];
    const keepQuestions: string[] = [];
    let nameIdx = 0;

    rounds.forEach((round, ri) => {
      const rKey = round.kind;
      keepRounds.push(rKey);
      const qDeck = round.qDeck;
      const intro = qDeck ? round.preamble.map((s) => toLayout(ctx, qDeck, s)) : [];
      db.prepare(
        `INSERT INTO rounds (edition_id, key, ord, kind, title, q_file, a_file, intro_json) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(edition_id, key) DO UPDATE SET ord=excluded.ord, kind=excluded.kind, title=excluded.title, q_file=excluded.q_file, a_file=excluded.a_file, intro_json=excluded.intro_json`,
      ).run(editionId, rKey, ri, round.kind, round.title, round.qDeck?.file ?? null, round.aDeck?.file ?? round.qDeck?.file ?? null, JSON.stringify(intro));
      const roundId = (db.prepare("SELECT id FROM rounds WHERE edition_id=? AND key=?").get(editionId, rKey) as { id: number }).id;

      round.sections.forEach((sec, si) => {
        const sKey = `${rKey}:${si}`;
        keepSections.push(sKey);
        const listed = round.kind === "tiebreak" ? undefined : names[nameIdx++];
        // A section's own title slide that names a standard section wins over the overview list.
        const name =
          round.kind === "tiebreak" ? "Produžeci" : (knownSectionName(sec.title) ?? listed ?? sec.title ?? `Oblast ${si + 1}`);
        const subtitle = round.kind !== "tiebreak" && sec.title && normKey(sec.title.toUpperCase()) !== normKey(name.toUpperCase()) ? sec.title : null;
        const answers = sec.items.filter((i) => i.kind === "question" && i.answer).map((i) => i.answer!);
        // Only "Kviz na slovo" has a section letter; other series ("Kviz nedeljom"…) have none.
        const inferred = letterQuiz ? inferLetter(answers) : { letter: null, share: 0 };
        const { letter, share } = inferred;
        // "Kviz na slovo": every answer in a section starts with the section letter. When the letter is
        // clear, an answer that does not fit it almost always means a wrongly paired answer slide.
        const letterRule = round.kind !== "tiebreak" && letter && share >= 0.7 ? letter : null;
        if (letter && share < 0.7 && round.kind !== "tiebreak")
          issues.push({
            kind: "letter",
            severity: "warning",
            target: sKey,
            message: `Slovo oblasti „${name}“ nije jednoznačno (${letter} u ${Math.round(share * 100)}% rešenja). Potvrdi.`,
            source: null,
          });
        const jokerAllowed = round.kind !== "tiebreak" && jokerNames.has(normKey(name));
        const secNotes = notes.sectionNotes.get(normKey(name)) ?? [];
        const introLayout = sec.separator && qDeck ? toLayout(ctx, qDeck, sec.separator) : null;
        db.prepare(
          `INSERT INTO sections (round_id, edition_id, key, ord, name, subtitle, letter, letter_status, joker_allowed, notes_json, q_slide, a_slide, intro_layout_json)
           VALUES (?,?,?,?,?,?,?,'inferred',?,?,?,?,?)
           ON CONFLICT(edition_id, key) DO UPDATE SET round_id=excluded.round_id, ord=excluded.ord, name=excluded.name, subtitle=excluded.subtitle,
             letter=excluded.letter, letter_status='inferred', joker_allowed=excluded.joker_allowed, notes_json=excluded.notes_json,
             q_slide=excluded.q_slide, a_slide=excluded.a_slide, intro_layout_json=excluded.intro_layout_json`,
        ).run(
          roundId, editionId, sKey, si, name, subtitle, letter, jokerAllowed ? 1 : 0, JSON.stringify(secNotes),
          sec.separator?.index ?? null, sec.answerSeparator?.index ?? null, introLayout ? JSON.stringify(introLayout) : null,
        );
        const sectionId = (db.prepare("SELECT id FROM sections WHERE edition_id=? AND key=?").get(editionId, sKey) as { id: number }).id;
        const qNotes = notes.questionNotes.get(normKey(name));

        const usedNoteNumbers = new Set<string>();
        sec.items.forEach((it, ii) => {
          const qKey = `${sKey}:${ii}`;
          keepQuestions.push(qKey);
          if (it.kind === "question") questionCount++;
          const layouts = [toLayout(ctx, qDeck!, it.slide), ...it.attached.map((a) => toLayout(ctx, qDeck!, a.slide))];
          const aDeck = round.aDeck ?? qDeck!;
          const answerLayout = it.answerSlide ? toLayout(ctx, aDeck, it.answerSlide) : null;
          const attachments: Attachment[] = it.attached.map((a) => ({ file: a.slide.file, slide: a.slide.index, reason: a.reason }));
          const playable = playableOf(layouts, (id) => ctx.store.supported(id));
          const displayMode = it.slide.pictures > 0 ? "slide" : "text";
          let itemNotes: string[] = [];
          if (it.number && qNotes?.has(it.number) && !usedNoteNumbers.has(it.number)) {
            itemNotes = qNotes.get(it.number)!;
            usedNoteNumbers.add(it.number);
          }
          const answer = it.answer?.replace(/\s*\n\s*/g, " ") ?? null;
          const bonusAnswer = it.bonusAnswer?.replace(/\s*\n\s*/g, " ") ?? null;
          const offLetter = it.kind === "question" && !!letterRule && !!answer && !fitsLetter(answer, letterRule);
          const pairStatus = it.kind === "info" ? "auto" : it.pairConfidence === "high" && answer && !offLetter ? "auto" : "review";
          const pairReason = offLetter ? `${it.pairReason ?? ""}${it.pairReason ? " · " : ""}rešenje ne počinje slovom oblasti „${letterRule}“` : it.pairReason;
          db.prepare(
            `INSERT INTO questions (section_id, edition_id, key, ord, kind, number, text, bonus_text, answer, bonus_answer, variants_json, max_points, notes_json,
               display_mode, q_file, q_slide, a_file, a_slide, pair_confidence, pair_status, pair_reason, layouts_json, answer_layout_json, attachments_json)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             ON CONFLICT(edition_id, key) DO UPDATE SET section_id=excluded.section_id, ord=excluded.ord, kind=excluded.kind, number=excluded.number,
               text=excluded.text, bonus_text=excluded.bonus_text, answer=excluded.answer, bonus_answer=excluded.bonus_answer,
               variants_json=excluded.variants_json, max_points=excluded.max_points, notes_json=excluded.notes_json, display_mode=excluded.display_mode,
               q_file=excluded.q_file, q_slide=excluded.q_slide, a_file=excluded.a_file, a_slide=excluded.a_slide,
               pair_confidence=excluded.pair_confidence, pair_status=excluded.pair_status, pair_reason=excluded.pair_reason,
               layouts_json=excluded.layouts_json, answer_layout_json=excluded.answer_layout_json, attachments_json=excluded.attachments_json, retired=0`,
          ).run(
            sectionId, editionId, qKey, ii, it.kind, it.number, it.text, it.bonusText, answer, bonusAnswer,
            JSON.stringify(buildVariants(answer)), it.maxPoints, JSON.stringify(itemNotes), displayMode,
            it.slide.file, it.slide.index, it.answerSlide?.file ?? null, it.answerSlide?.index ?? null,
            it.pairConfidence, pairStatus, pairReason, JSON.stringify(layouts),
            answerLayout ? JSON.stringify(answerLayout) : null, JSON.stringify({ attachments, playable }),
          );
        });
        if (qNotes)
          for (const [num, lines] of qNotes)
            if (!usedNoteNumbers.has(num))
              issues.push({ kind: "rule", severity: "warning", target: sKey, message: `Napomena za pitanje ${num} u oblasti „${name}“ nije povezana: ${lines.join(" ")}`, source: "Napomene" });
      });
    });

    // Remove stale rows (structure changed in the source) unless a game already used them.
    const placeholders = (n: number) => new Array(n).fill("?").join(",") || "''";
    const stale = db
      .prepare(`SELECT id, key FROM questions WHERE edition_id=? AND key NOT IN (${placeholders(keepQuestions.length)})`)
      .all(editionId, ...keepQuestions) as { id: number; key: string }[];
    for (const s of stale) {
      const used = db.prepare("SELECT 1 FROM answers WHERE question_id=? UNION SELECT 1 FROM scores WHERE question_id=? LIMIT 1").get(s.id, s.id);
      // Kept for the history of games that used it, but no longer part of the edition.
      if (used) db.prepare("UPDATE questions SET retired=1 WHERE id=?").run(s.id);
      else db.prepare("DELETE FROM questions WHERE id=?").run(s.id);
    }
    db.prepare(`DELETE FROM sections WHERE edition_id=? AND key NOT IN (${placeholders(keepSections.length)}) AND id NOT IN (SELECT section_id FROM questions)`).run(editionId, ...keepSections);
    db.prepare(`DELETE FROM rounds WHERE edition_id=? AND key NOT IN (${placeholders(keepRounds.length)}) AND id NOT IN (SELECT round_id FROM sections)`).run(editionId, ...keepRounds);

    // Rules: drop the obsolete per-half joker key, keep host decisions, refresh everything else.
    db.prepare("DELETE FROM rules WHERE edition_id=? AND key='jokersPerRound'").run(editionId);
    for (const r of ruleDrafts) {
      db.prepare(
        `INSERT INTO rules (edition_id, key, value_json, status, source) VALUES (?,?,?,?,?)
         ON CONFLICT(edition_id, key) DO UPDATE SET value_json=excluded.value_json, status=excluded.status, source=excluded.source
         WHERE rules.status <> 'host'`,
      ).run(editionId, r.key, JSON.stringify(r.value), r.status, r.source);
    }

    applyCorrections(db, editionId);

    db.prepare("DELETE FROM import_issues WHERE edition_id=?").run(editionId);
    const seen = new Set<string>();
    for (const i of issues) {
      const sig = `${i.kind}|${i.target}|${i.message}|${i.source}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      db.prepare("INSERT INTO import_issues (edition_id, kind, severity, target, message, source) VALUES (?,?,?,?,?,?)").run(
        editionId, i.kind, i.severity, i.target, i.message, i.source,
      );
    }
  });

  settleIssues(db, editionId);
  const review = db.prepare("SELECT COUNT(*) n FROM questions WHERE edition_id=? AND pair_status='review'").get(editionId) as { n: number };
  const issueCount = db.prepare("SELECT COUNT(*) n FROM import_issues WHERE edition_id=?").get(editionId) as { n: number };
  return { editionId, slug, title: stripDates(editionTitle), created, questions: questionCount, issues: Number(issueCount.n), reviewPairs: Number(review.n) };
}

function ruleHint(r: RuleDraft): string {
  switch (r.key) {
    case "jokersPerGame":
      return "Broj džokera po partiji nije naveden — podrazumevano 1, voditelj podešava.";
    case "showLetterToTeams":
      return "Da li ekipe unapred znaju slovo oblasti nije navedeno — podrazumevano se slovo ne prikazuje ekipama.";
    case "bonusValue":
      return "Vrednost bonusa nije navedena — podrazumevano 0,5.";
    case "jokerMultiplier":
      return "Množilac džokera nije potvrđen u napomenama — podrazumevano ×2.";
    case "bonusDoubledByJoker":
      return "Nije navedeno da li džoker duplira bonus — podrazumevano ne duplira.";
    case "jokerSections":
      return "Oblasti za džoker nisu navedene — podesi ručno.";
    default:
      return `Pravilo ${r.key} nije potvrđeno.`;
  }
}

// ---------- Corrections (manual review), re-applied after every import ----------

const QUESTION_FIELDS: Record<string, string> = {
  kind: "kind", // "info": a numbered example or extra slide that is not a question
  text: "text",
  bonusText: "bonus_text",
  answer: "answer",
  bonusAnswer: "bonus_answer",
  variants: "variants_json",
  maxPoints: "max_points",
  displayMode: "display_mode",
  notes: "notes_json",
};
const SECTION_FIELDS: Record<string, string> = {
  name: "name",
  subtitle: "subtitle",
  letter: "letter",
  jokerAllowed: "joker_allowed",
};

export function applyCorrections(db: DatabaseSync, editionId: number): void {
  const rows = db.prepare("SELECT target, field, value_json FROM corrections WHERE edition_id=? ORDER BY id").all(editionId) as {
    target: string;
    field: string;
    value_json: string;
  }[];
  for (const c of rows) applyOne(db, editionId, c.target, c.field, json<unknown>(c.value_json, null));
}

function applyOne(db: DatabaseSync, editionId: number, target: string, field: string, value: unknown): void {
  const [type, key] = target.split("|") as [string, string];
  if (type === "q") {
    if (field === "pairConfirm") {
      const v = value as { aFile: string | null; aSlide: number | null };
      db.prepare("UPDATE questions SET pair_status='confirmed' WHERE edition_id=? AND key=? AND a_file IS ? AND a_slide IS ?").run(
        editionId, key, v.aFile, v.aSlide,
      );
      return;
    }
    const col = QUESTION_FIELDS[field];
    if (!col) return;
    if (field === "kind") {
      if (value !== "info" && value !== "question") return;
      // An info slide is shown but not scored, so it has nothing left to review.
      db.prepare("UPDATE questions SET kind=?, pair_status=CASE WHEN ?='info' THEN 'auto' ELSE pair_status END WHERE edition_id=? AND key=?").run(value, value, editionId, key);
      return;
    }
    const v = col.endsWith("_json") ? JSON.stringify(value) : (value as string | number | null);
    db.prepare(`UPDATE questions SET ${col}=? WHERE edition_id=? AND key=?`).run(v, editionId, key);
    if (field === "answer" && !db.prepare("SELECT 1 FROM corrections WHERE edition_id=? AND target=? AND field='variants'").get(editionId, target)) {
      db.prepare("UPDATE questions SET variants_json=? WHERE edition_id=? AND key=?").run(JSON.stringify(buildVariants(value as string)), editionId, key);
    }
  } else if (type === "s") {
    const col = SECTION_FIELDS[field];
    if (!col) return;
    const v = field === "jokerAllowed" ? (value ? 1 : 0) : (value as string | null);
    db.prepare(`UPDATE sections SET ${col}=? WHERE edition_id=? AND key=?`).run(v, editionId, key);
    if (field === "letter") db.prepare("UPDATE sections SET letter_status='confirmed' WHERE edition_id=? AND key=?").run(editionId, key);
  }
}

/**
 * Pair and answer notes about a question that the host has since settled (answer present and pair no
 * longer under review, or marked as an info slide) stay listed for reference but no longer count.
 */
function settleIssues(db: DatabaseSync, editionId: number): void {
  db.prepare(
    `UPDATE import_issues SET severity='info'
     WHERE edition_id=? AND kind IN ('pair','answer') AND target IN (
       SELECT key FROM questions WHERE edition_id=? AND (kind='info' OR (answer IS NOT NULL AND answer <> '' AND pair_status <> 'review')))`,
  ).run(editionId, editionId);
  // Section names typed in by hand: the missing OBLASTI slide no longer matters.
  db.prepare(
    `UPDATE import_issues SET severity='info'
     WHERE edition_id=? AND kind='structure' AND message LIKE 'Nije pronađen slajd „OBLASTI“%'
       AND NOT EXISTS (SELECT 1 FROM sections WHERE edition_id=? AND name GLOB 'Oblast [0-9]*')`,
  ).run(editionId, editionId);
  // Answers typed in by hand for every question of a half stand in for its missing answers deck.
  db.prepare(
    `UPDATE import_issues SET severity='info'
     WHERE edition_id=? AND kind='structure' AND message LIKE 'Nedostaje prezentacija sa odgovorima%'
       AND NOT EXISTS (SELECT 1 FROM questions WHERE edition_id=? AND retired=0 AND kind='question'
                       AND key LIKE import_issues.target || ':%' AND (answer IS NULL OR answer=''))`,
  ).run(editionId, editionId);
  // Joker areas set by hand stand in for the missing joker slide.
  db.prepare(
    `UPDATE import_issues SET severity='info'
     WHERE edition_id=? AND kind='rule' AND message LIKE 'Nije pronađen slajd sa oblastima za džoker%'
       AND EXISTS (SELECT 1 FROM corrections WHERE edition_id=? AND field='jokerAllowed')`,
  ).run(editionId, editionId);
}

/** Saves a manual correction and applies it immediately (one row per target+field). */
export function saveCorrection(db: DatabaseSync, editionId: number, target: string, field: string, value: unknown): void {
  tx(db, () => {
    db.prepare(
      `INSERT INTO corrections (edition_id, target, field, value_json, created_at) VALUES (?,?,?,?,?)
       ON CONFLICT(edition_id, target, field) DO UPDATE SET value_json=excluded.value_json, created_at=excluded.created_at`,
    ).run(editionId, target, field, JSON.stringify(value), nowIso());
    applyOne(db, editionId, target, field, value);
    settleIssues(db, editionId);
  });
}
