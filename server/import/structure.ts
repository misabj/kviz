// Turns raw decks into rounds → sections → items and pairs questions with answers.
import type { TextRun } from "../../shared/types.ts";
import type { RawDeck, RawSlide } from "./pptx.ts";
import { answerInitials, extractAnswer, leadingNumber, normKey, similarity, stripLeadingNumber } from "./text.ts";

export interface IssueDraft {
  kind: "pair" | "media" | "rule" | "structure" | "answer" | "letter";
  severity: "error" | "warning" | "info";
  target: string | null;
  message: string;
  source: string | null;
}

export interface ItemDraft {
  kind: "question" | "info";
  number: string | null;
  text: string;
  bonusText: string | null;
  slide: RawSlide;
  attached: { slide: RawSlide; reason: string }[];
  answerSlide: RawSlide | null;
  answer: string | null;
  bonusAnswer: string | null;
  pairConfidence: "high" | "medium" | "low";
  pairReason: string | null;
  maxPoints: number;
}

export interface SectionDraft {
  separator: RawSlide | null;
  answerSeparator: RawSlide | null;
  title: string | null;
  items: ItemDraft[];
}

export interface RoundDraft {
  kind: "first" | "second" | "tiebreak";
  title: string;
  qDeck: RawDeck | null;
  aDeck: RawDeck | null;
  preamble: RawSlide[];
  sections: SectionDraft[];
}

interface Segment {
  separator: RawSlide | null;
  title: string | null;
  slides: RawSlide[];
}

const wordCount = (s: RawSlide) => (s.text.trim() ? s.text.trim().split(/\s+/).length : 0);
const hasMedia = (s: RawSlide) => s.pictures + s.videos + s.audios > 0;

/** Numbers implied by position (a picture series without "1.", "2."…), see numberSeries. */
const impliedNumbers = new WeakMap<RawSlide, string>();
/** The question number of a slide: written ("3.", "PESMA BROJ 3") or implied by its series. */
const numOf = (s: RawSlide): string | null => impliedNumbers.get(s) ?? leadingNumber(s.text);

/**
 * A slide that only carries media for a question: no text, an unnumbered clip with a short
 * caption such as "INSERT", or a picture captioned with a word or a "?".
 */
const isMediaOnly = (s: RawSlide) =>
  !numOf(s) && hasMedia(s) && (!s.hasText || (s.videos + s.audios > 0 && wordCount(s) <= 4) || wordCount(s) <= 2);

/**
 * "PESME POMOĆU SLIKA": a heading, then unnumbered slides that each show a picture or clip with at
 * most a short caption ("1997"), up to a blank slide. The answer deck numbers them 1…n, so they are
 * questions 1…n here too.
 */
function numberSeries(slides: RawSlide[]): void {
  slides.forEach((h, i) => {
    if (numOf(h) || !h.hasText || hasMedia(h) || h.text.includes("?") || wordCount(h) > 14) return;
    const run: RawSlide[] = [];
    let j = i + 1;
    for (; j < slides.length; j++) {
      const s = slides[j]!;
      if (numOf(s) || !hasMedia(s) || !s.hasText || wordCount(s) > 4) break;
      run.push(s);
    }
    const endsSection = j >= slides.length || isBareSeparator(slides[j]!);
    if (run.length >= 3 && endsSection) run.forEach((s, k) => impliedNumbers.set(s, String(k + 1)));
  });
  // A question whose "1." was left out: right after a section break, a question (with "?") followed by "2.".
  slides.forEach((s, i) => {
    if (numOf(s) || !s.hasText || hasMedia(s) || !s.text.includes("?")) return;
    const before = slides[i - 1];
    const after = slides[i + 1];
    if ((!before || isBareSeparator(before)) && after && numOf(after) === "2") impliedNumbers.set(s, "1");
  });
}
const isBareSeparator = (s: RawSlide) => !s.hasText && !hasMedia(s);
const lastNumberIn = (slides: RawSlide[]): number | null => {
  for (let k = slides.length - 1; k >= 0; k--) {
    const n = numOf(slides[k]!);
    if (n) return Number(n);
  }
  return null;
};

/** Splits a deck into sections using title slides (background-only or short heading slides). */
export function segment(deck: RawDeck): { preamble: RawSlide[]; segments: Segment[] } {
  const segs: Segment[] = [];
  let cur: Segment | null = null;
  const slides = deck.slides;
  numberSeries(slides);
  const nextNumber = (from: number): string | null => {
    for (let k = from; k < slides.length; k++) {
      const n = numOf(slides[k]!);
      if (n) return n;
    }
    return null;
  };
  slides.forEach((s, idx) => {
    const num = numOf(s);
    const firstSlide = idx === 0 && !num && s.videos + s.audios === 0;
    // A longer heading ("FILMOVI OSVAJAČI OSKARA I NOMINOVANI…") still counts when question 1 follows right away.
    const maxWords = (slides[idx + 1] ? numOf(slides[idx + 1]!) : null) === "1" ? 14 : 8;
    const headingLike =
      !num &&
      s.hasText &&
      !s.text.includes("?") &&
      wordCount(s) <= maxWords &&
      !hasMedia(s) &&
      nextNumber(idx + 1) === "1" &&
      !!cur &&
      // After questions, or opening the first section right after the intro slides.
      (cur.slides.some((x) => numOf(x) !== null) ||
        ((slides[idx + 1] ? numOf(slides[idx + 1]!) : null) === "1" && !slides.slice(0, idx).some((x) => numOf(x) !== null)));
    // A blank slide inside a section (numbering just continues after it) is not a section break.
    const last = cur ? lastNumberIn(cur.slides) : null;
    // (or repeats it: question, blank, the same question with its answer)
    const continues = isBareSeparator(s) && last !== null && (nextNumber(idx + 1) === String(last + 1) || nextNumber(idx + 1) === String(last));
    if (continues) {
      cur!.slides.push(s);
      return;
    }
    if (isBareSeparator(s) || firstSlide || headingLike) {
      cur = { separator: s, title: s.hasText ? s.lines.join(" ") : null, slides: [] };
      segs.push(cur);
    } else {
      if (!cur) {
        cur = { separator: null, title: null, slides: [] };
        segs.push(cur);
      }
      cur.slides.push(s);
    }
  });
  // Segments without numbered slides: leading ones become the preamble, others merge backwards.
  const preamble: RawSlide[] = [];
  const out: Segment[] = [];
  for (const sg of segs) {
    const hasQuestions = sg.slides.some((x) => numOf(x) !== null);
    if (hasQuestions) out.push(sg);
    else if (!out.length) preamble.push(...(sg.separator ? [sg.separator] : []), ...sg.slides);
    else out[out.length - 1]!.slides.push(...(sg.separator ? [sg.separator] : []), ...sg.slides);
  }
  return { preamble, segments: out };
}

function splitBonusQuestion(text: string): { main: string; bonus: string | null } {
  const m = /\*?\s*BONUS\s*[–—-]\s*/i.exec(text);
  if (!m) return { main: text, bonus: null };
  return { main: text.slice(0, m.index).trim(), bonus: text.slice(m.index + m[0].length).trim() || null };
}

function splitBonusAnswer(answer: string): { main: string; bonus: string | null } {
  const re = /,?\s*\*?BONUS\s*[–—-]\s*/gi;
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(answer))) last = m;
  if (!last) return { main: answer, bonus: null };
  return {
    main: answer.slice(0, last.index).replace(/[,\s]+$/, "").trim(),
    bonus: answer.slice(last.index + last[0].length).trim() || null,
  };
}

function pointsFromText(text: string): number {
  const parts = text.match(/\(\s*1\s*\)/g);
  return parts && parts.length >= 2 ? parts.length : 1;
}

/** Builds items from section slides; media-only slides are attached to a neighbouring question. */
function buildItems(slides: RawSlide[], inlineAnswers: boolean): ItemDraft[] {
  const items: ItemDraft[] = [];
  const pendingForNext: { slide: RawSlide; reason: string }[] = [];
  const lastQuestion = () => [...items].reverse().find((i) => i.kind === "question") ?? null;

  slides.forEach((s, idx) => {
    const num = numOf(s);
    if (num) {
      const prev = items[items.length - 1];
      const sameAsPrev = !!prev && prev.kind === "question" && prev.number === num && !prev.answerSlide;
      // The same question on two slides, one of them carrying the clip or picture ("5. … + video",
      // then "5. …" again, or "REBUS BROJ 1" text, then "REBUS BROJ 1" picture): one question.
      if (sameAsPrev && hasMedia(s) && !hasMedia(prev.slide)) {
        prev.attached.push({ slide: s, reason: "isti broj, slajd sa medijem uz pitanje" });
        return;
      }
      if (sameAsPrev && !inlineAnswers && hasMedia(prev.slide) && !hasMedia(s)) {
        const { main, bonus } = splitBonusQuestion(s.text);
        prev.attached.unshift({ slide: prev.slide, reason: "isti broj, slajd sa medijem ispred pitanja" });
        prev.slide = s;
        prev.text = main;
        prev.bonusText = bonus ?? prev.bonusText;
        prev.maxPoints = Math.max(prev.maxPoints, pointsFromText(s.text));
        return;
      }
      if (inlineAnswers && sameAsPrev) {
        prev.answerSlide = s;
        prev.pairReason = "isti broj, slajd odmah posle pitanja";
        return;
      }
      // The same question twice in a row, reworded a little ("…U KOJOJ ZEMLJI…", "…U KOJOJ DRŽAVI…").
      if (sameAsPrev && !inlineAnswers && !hasMedia(s) && !hasMedia(prev.slide) && similarity(prev.slide.text, s.text) >= 0.8) {
        prev.attached.push({ slide: s, reason: "isto pitanje ponovljeno na sledećem slajdu" });
        return;
      }
      // Answers inline: after a picture or clip question, a short slide without "?" is its answer, even
      // when the source numbered it differently ("3. DANGER MOUSE" picture, then "4. DARKWING DUCK").
      if (
        inlineAnswers && prev && prev.kind === "question" && !prev.answerSlide && hasMedia(prev.slide) && slides[idx - 1] === prev.slide &&
        !hasMedia(s) && !s.text.includes("?") && wordCount(s) <= 12
      ) {
        prev.answerSlide = s;
        prev.number = num;
        prev.pairReason = "slajd sa rešenjem posle slike/snimka pitanja";
        return;
      }
      // Answers inline, the question is only a picture ("2012"), then "1. BLUE JEANS" reveals the answer.
      const picture = pendingForNext[0]?.slide;
      if (inlineAnswers && picture && slides[idx - 1] === pendingForNext[pendingForNext.length - 1]?.slide && !s.text.includes("?") && wordCount(s) <= 8) {
        pendingForNext.splice(0);
        items.push({
          kind: "question",
          number: num,
          text: picture.text,
          bonusText: null,
          slide: picture,
          attached: [],
          answerSlide: s,
          answer: null,
          bonusAnswer: null,
          pairConfidence: "high",
          pairReason: "slika pitanja, pa slajd sa rešenjem",
          maxPoints: 1,
        });
        return;
      }
      const { main, bonus } = splitBonusQuestion(s.text);
      const item: ItemDraft = {
        kind: "question",
        number: num,
        text: main,
        bonusText: bonus,
        slide: s,
        attached: [],
        answerSlide: null,
        answer: null,
        bonusAnswer: null,
        pairConfidence: "high",
        pairReason: null,
        maxPoints: pointsFromText(s.text),
      };
      item.attached.push(...pendingForNext.splice(0));
      items.push(item);
      return;
    }
    if (isMediaOnly(s)) {
      const hasAv = s.videos + s.audios > 0;
      const nextIsQuestion = slides.slice(idx + 1).find((x) => x.hasText);
      const nextNum = nextIsQuestion ? numOf(nextIsQuestion) : null;
      const prevQ = lastQuestion();
      const prevMentionsNext = prevQ ? /SLEDEĆ|SLEDEC|SLIC|SLIK/i.test(prevQ.text) : false;
      const following = slides[idx + 1];
      const answerFollows = inlineAnswers && !!following && !!numOf(following) && !following.text.includes("?") && wordCount(following) <= 8;
      if (hasAv && nextNum) {
        pendingForNext.push({ slide: s, reason: "video/zvuk ispred pitanja → sledeće pitanje" });
      } else if (answerFollows) {
        pendingForNext.push({ slide: s, reason: "slika je pitanje, sledeći slajd je rešenje" });
      } else if (prevQ && (!hasAv || !nextNum)) {
        prevQ.attached.push({
          slide: s,
          reason: prevMentionsNext ? "slika posle pitanja koje je najavljuje" : "slika posle pitanja → prethodno pitanje",
        });
      } else if (nextNum) {
        pendingForNext.push({ slide: s, reason: "nema prethodnog pitanja → sledeće pitanje" });
      }
      return;
    }
    if (s.hasText) {
      // An unnumbered title ("REBUS") over a picture slide, sitting in a gap of the numbering
      // ("1.", REBUS, picture, "3."): it is the missing question.
      const prevQ = lastQuestion();
      const after = slides[idx + 1];
      const nextNumbered = slides.slice(idx + 1).find((x) => numOf(x));
      const gap = prevQ && nextNumbered ? Number(numOf(nextNumbered)) - Number(prevQ.number) : 0;
      const titledPicture = wordCount(s) <= 3 && !!after && isMediaOnly(after) && gap === 2;
      items.push({
        kind: titledPicture ? "question" : "info",
        number: titledPicture ? String(Number(prevQ!.number) + 1) : null,
        text: s.text,
        bonusText: null,
        slide: s,
        attached: [],
        answerSlide: null,
        answer: null,
        bonusAnswer: null,
        pairConfidence: "high",
        pairReason: null,
        maxPoints: titledPicture ? 1 : 0,
      });
    }
  });
  // Answers inline and no answer slide: the answer may sit on the question slide, below the question.
  if (inlineAnswers)
    for (const it of items) {
      if (it.kind !== "question" || it.answerSlide) continue;
      const q = it.text.lastIndexOf("?");
      const rest = q >= 0 ? it.text.slice(q + 1).trim() : "";
      if (!rest) continue;
      it.answerSlide = it.slide;
      it.text = it.text.slice(0, q + 1).trim();
      it.pairReason = "rešenje na istom slajdu, ispod pitanja";
    }
  if (pendingForNext.length) {
    const q = lastQuestion();
    if (q) q.attached.push(...pendingForNext.map((p) => ({ ...p, reason: p.reason + " (nema sledećeg — vezano za poslednje)" })));
  }
  return items;
}

/**
 * Numbered answer slides of a section, with their numbers. A slide whose number was left out in the
 * source ("PREMIJER KOG GRADA…" between the separator and "2.") gets it from its neighbours, and of
 * two consecutive slides with the same number (rebus text + rebus picture) the one with more text is kept.
 */
function answerSlidesOf(slides: RawSlide[]): { slides: RawSlide[]; nums: string[] } {
  const raw = slides.map((s) => numOf(s));
  const inferred = raw.map((n, k) => {
    if (n) return n;
    const s = slides[k]!;
    // A picture slide right after "5. …" without a number of its own continues it (the association grid).
    if (hasMedia(s) && k > 0 && raw[k - 1]) return raw[k - 1];
    if (!s.hasText || isMediaOnly(s) || wordCount(s) < 3) return null;
    const prev = k > 0 ? raw[k - 1] : null;
    const next = k + 1 < raw.length ? raw[k + 1] : null;
    if (next && Number(next) >= 2 && (prev ? Number(prev) === Number(next) - 2 : k === 0 || !hasNumberBefore(raw, k))) return String(Number(next) - 1);
    if (!next && prev && k === raw.length - 1) return String(Number(prev) + 1);
    return null;
  });
  const out: { slide: RawSlide; num: string }[] = [];
  slides.forEach((s, k) => {
    const num = inferred[k];
    if (!num) return;
    const last = out[out.length - 1];
    const shortOne = Math.min(wordCount(s), wordCount(last?.slide ?? s)) <= 2; // "2. rebus", then "2. Makedonski aleksandar"
    if (last && last.num === num && (hasMedia(s) !== hasMedia(last.slide) || shortOne)) {
      // Keep the one that carries more text: the rebus answer, or the full association grid.
      if (wordCount(s) > wordCount(last.slide)) last.slide = s;
      return;
    }
    out.push({ slide: s, num });
  });
  return { slides: out.map((o) => o.slide), nums: out.map((o) => o.num) };
}

function hasNumberBefore(raw: (string | null)[], k: number): boolean {
  return raw.slice(0, k).some((n) => n !== null);
}

/** Needleman–Wunsch alignment of questions to answer slides. */
function align(qs: ItemDraft[], as: RawSlide[], aNums: string[]): (number | null)[] {
  const n = qs.length;
  const m = as.length;
  const GAP = -0.6;
  const answerNum = new Map(as.map((a, k) => [a, aNums[k]]));
  const score = (q: ItemDraft, a: RawSlide) =>
    (q.number === answerNum.get(a) ? 1 : -0.5) + 1.5 * similarity(q.text + " " + (q.bonusText ?? ""), a.text);
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) dp[i]![0] = i * GAP;
  for (let j = 1; j <= m; j++) dp[0]![j] = j * GAP;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      dp[i]![j] = Math.max(dp[i - 1]![j - 1]! + score(qs[i - 1]!, as[j - 1]!), dp[i - 1]![j]! + GAP, dp[i]![j - 1]! + GAP);
  const res: (number | null)[] = new Array(n).fill(null);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (dp[i]![j] === dp[i - 1]![j - 1]! + score(qs[i - 1]!, as[j - 1]!)) {
      res[i - 1] = j - 1;
      i--;
      j--;
    } else if (dp[i]![j] === dp[i - 1]![j]! + GAP) i--;
    else j--;
  }
  return res;
}

function sectionSimilarity(q: SectionDraft, a: Segment): number {
  const qt = q.items.filter((i) => i.kind === "question").map((i) => i.text).join(" ");
  const at = a.slides.filter((s) => numOf(s)).map((s) => s.text).join(" ");
  return similarity(qt, at);
}

/**
 * Text the answer slide sets apart from the question: bold, or in a colour other than the slide's
 * main text colour ("B)7" in blue among the white offered answers, "1215. (13. VEK)" in bold).
 */
function emphasizedText(slide: RawSlide): string {
  const NL: TextRun = { text: "\n" };
  const runs = slide.elements.flatMap((e) => (e.kind === "text" ? (e.paragraphs ?? []).flatMap((p) => [...p.runs, NL]) : []));
  const weight = new Map<string, number>();
  for (const r of runs) if (r !== NL && r.text.trim()) weight.set(r.color ?? "", (weight.get(r.color ?? "") ?? 0) + r.text.length);
  const main = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  let out = "";
  for (const r of runs) {
    if (r === NL) out += "\n";
    else if (r.bold || (r.color ?? "") !== main) out += r.text;
  }
  const lines = out
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").replace(/^\d{1,2}[.)]\s+(?=\D)/, "").trim())
    .filter((l) => l && !/^\d{1,2}[.)]$/.test(l));
  return lines.join(" / ");
}

/**
 * An association answer slide is a grid of small word boxes around a picture; the final solution is
 * the box in the middle ("LEPAK"), the column solutions sit around it.
 */
function associationSolution(slide: RawSlide): string | null {
  const boxes = slide.elements.filter((e) => e.kind === "text" && e.w < 0.3 && (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim())));
  if (boxes.length < 8) return null;
  const centre = (e: (typeof boxes)[number]) => Math.hypot(e.x + e.w / 2 - 0.5, e.y + e.h / 2 - 0.5);
  const mid = [...boxes].sort((a, b) => centre(a) - centre(b))[0]!;
  return (mid.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join(" ").trim() || null;
}

function finishAnswer(item: ItemDraft, issues: IssueDraft[], target: string): void {
  if (!item.answerSlide) return;
  const fullQuestion = item.bonusText ? `${item.text} *BONUS – ${item.bonusText}` : item.text;
  const association = /ASOCIJACIJA/i.test(item.text) ? associationSolution(item.answerSlide) : null;
  let { answer, matchedRatio } = association ? { answer: association, matchedRatio: 1 } : extractAnswer(item.answerSlide.text, fullQuestion);
  if (!answer) answer = emphasizedText(item.answerSlide);
  const split = splitBonusAnswer(answer);
  const bonus = split.bonus;
  // "BELEŽNICA(SVESKA) /" + bonus below: the separator belonged to the bonus.
  const main = bonus ? split.main.replace(/^\s*\/\s*|\s*\/\s*$/g, "") : split.main;
  item.answer = main || null;
  item.bonusAnswer = bonus;
  if (!main) {
    issues.push({
      kind: "answer",
      severity: "warning",
      target,
      message: "Rešenje nije izdvojeno iz slajda sa odgovorom — upiši ga ručno.",
      source: `${item.answerSlide.file} · slajd ${item.answerSlide.index}`,
    });
    item.pairConfidence = item.pairConfidence === "high" ? "medium" : item.pairConfidence;
  }
  if (item.bonusText && !bonus) {
    issues.push({
      kind: "answer",
      severity: "warning",
      target,
      message: "Pitanje ima bonus, ali rešenje bonusa nije pronađeno.",
      source: `${item.answerSlide.file} · slajd ${item.answerSlide.index}`,
    });
  }
  void matchedRatio;
}

/** The question part of an answer slide's text: up to the last "?", the "PESMA BROJ N" line, or just "N.". */
function questionPart(text: string): string {
  // Up to the end of the line holding the last "?": a remark after it ("… VIZANTIJOM? VLADALI SU …") is the question's.
  const q = text.lastIndexOf("?");
  if (q >= 0) {
    const eol = text.indexOf("\n", q);
    return (eol < 0 ? text : text.slice(0, eol)).trim();
  }
  const first = text.split("\n")[0]!.trim();
  if (/^(PESMA|PJESMA|REBUS)\b/i.test(first)) return first;
  const num = leadingNumber(text);
  return num && text.split("\n").length === 1 ? `${num}.` : first;
}

/** Keeps the first `budget` non-space characters of a slide's text runs and drops the rest. */
function trimRuns(elements: RawSlide["elements"], budget: number): RawSlide["elements"] {
  let left = budget;
  return elements.map((e) => {
    if (e.kind !== "text" || !e.paragraphs) return e;
    const paragraphs = e.paragraphs
      .map((p) => ({
        ...p,
        runs: p.runs.flatMap((r) => {
          if (left <= 0) return [];
          const chars = r.text.replace(/\s/g, "").length;
          if (chars <= left) {
            left -= chars;
            return [r];
          }
          let kept = 0;
          let cut = 0;
          while (cut < r.text.length && kept < left) if (!/\s/.test(r.text[cut++]!)) kept++;
          left = 0;
          return [{ ...r, text: r.text.slice(0, cut) }];
        }),
      }))
      .filter((p) => p.runs.some((r) => r.text.trim()));
    return { ...e, paragraphs };
  });
}

/** A questions deck rebuilt from an answers deck whose slides show the question above the answer. */
export function questionsFromAnswers(aDeck: RawDeck): RawDeck {
  return {
    ...aDeck,
    // The deck's own "ODGOVORI" title slide is not a section heading.
    slides: aDeck.slides.filter((s) => !/^(ODGOVORI|REŠENJA|RESENJA)$/i.test(s.text.trim())).map((s) => {
      if (!s.hasText || !numOf(s)) return s;
      const text = questionPart(s.text);
      if (text === s.text.trim()) return s;
      // "1. QUEEN – PESMA OD BOLA": the question was a clip; keep only the number.
      const shown = text.replace(/\s/g, "") === `${numOf(s)}.` ? 0 : text.replace(/\s/g, "").length;
      const elements = trimRuns(s.elements, shown || leadingNumber(s.text)!.length + 1);
      return { ...s, text, lines: text.split("\n"), elements };
    }),
  };
}

export function buildRound(
  kind: RoundDraft["kind"],
  title: string,
  qDeck: RawDeck | null,
  aDeck: RawDeck | null,
  issues: IssueDraft[],
): RoundDraft {
  if (!qDeck && aDeck && kind !== "tiebreak") {
    // The answer slides repeat each question above its answer: rebuild the questions from them.
    qDeck = questionsFromAnswers(aDeck);
    issues.push({
      kind: "structure",
      severity: "info",
      target: kind,
      message: `Nedostaje prezentacija sa pitanjima za „${title}“ — pitanja su preuzeta iz prezentacije sa odgovorima, bez filmskih i muzičkih insertova.`,
      source: aDeck.file,
    });
  }
  const round: RoundDraft = { kind, title, qDeck, aDeck, preamble: [], sections: [] };
  if (!qDeck) {
    // A whole half missing from the archive (no questions, no answers): the edition is played without it.
    const absent = !aDeck;
    issues.push({
      kind: "structure",
      severity: absent ? "info" : "error",
      target: kind,
      message: absent ? `Izdanje nema „${title}“ — igra se bez tog dela.` : `Nedostaje prezentacija sa pitanjima za „${title}“.`,
      source: null,
    });
    return round;
  }
  const inline = kind === "tiebreak" && !aDeck;
  const q = segment(qDeck);
  round.preamble = q.preamble;
  round.sections = q.segments.map((sg) => ({
    separator: sg.separator,
    answerSeparator: null,
    title: sg.title,
    items: buildItems(sg.slides, inline),
  }));

  if (inline) {
    round.sections.forEach((sec, si) =>
      sec.items.forEach((it, ii) => {
        if (it.kind !== "question") return;
        const target = `${kind}:${si}:${ii}`;
        if (!it.answerSlide) {
          it.pairConfidence = "low";
          it.pairReason = "nije pronađen slajd sa rešenjem";
          issues.push({ kind: "pair", severity: "warning", target, message: "Pitanje nema slajd sa rešenjem.", source: `${it.slide.file} · slajd ${it.slide.index}` });
        }
        finishAnswer(it, issues, target);
      }),
    );
    return round;
  }

  if (!aDeck) {
    issues.push({ kind: "structure", severity: "error", target: kind, message: `Nedostaje prezentacija sa odgovorima za „${title}“.`, source: null });
    return round;
  }
  const a = segment(aDeck);
  if (a.segments.length !== round.sections.length) {
    issues.push({
      kind: "structure",
      severity: "warning",
      target: kind,
      message: `Broj oblasti se razlikuje: pitanja ${round.sections.length}, odgovori ${a.segments.length}. Oblasti su uparene po sličnosti — proveri.`,
      source: `${qDeck.file} / ${aDeck.file}`,
    });
  }
  // Pair sections in order; if counts differ, pick the most similar remaining answer section.
  const used = new Set<number>();
  round.sections.forEach((sec, si) => {
    let best = -1;
    if (a.segments.length === round.sections.length) best = si;
    else {
      let bestSim = -1;
      a.segments.forEach((as, ai) => {
        if (used.has(ai)) return;
        const sim = sectionSimilarity(sec, as) - Math.abs(ai - si) * 0.05;
        if (sim > bestSim) {
          bestSim = sim;
          best = ai;
        }
      });
    }
    if (best < 0) return;
    used.add(best);
    const aSeg = a.segments[best]!;
    sec.answerSeparator = aSeg.separator;
    const qs = sec.items.filter((i) => i.kind === "question");
    const { slides: aSlides, nums: aNums } = answerSlidesOf(aSeg.slides);
    const map = align(qs, aSlides, aNums);
    const numCount = (list: (string | null)[], n: string | null) => list.filter((x) => x === n).length;
    const qNums = qs.map((x) => x.number);
    qs.forEach((qi, k) => {
      const idx = map[k];
      const target = `${kind}:${si}:${sec.items.indexOf(qi)}`;
      const src = `${qi.slide.file} · slajd ${qi.slide.index}`;
      if (idx === null || idx === undefined) {
        qi.pairConfidence = "low";
        qi.pairReason = "nije pronađen odgovarajući slajd sa rešenjem";
        issues.push({ kind: "pair", severity: "error", target, message: `Pitanje ${qi.number ?? "?"} nema par u odgovorima.`, source: src });
        return;
      }
      const as = aSlides[idx]!;
      qi.answerSlide = as;
      const sim = similarity(qi.text + " " + (qi.bonusText ?? ""), as.text);
      const sameNum = qi.number === aNums[idx];
      const unique = numCount(qNums, qi.number) === 1 && numCount(aNums, qi.number) === 1;
      const pairSrc = `${src} ↔ ${as.file} · slajd ${as.index}`;
      if (sameNum && sim >= 0.5) {
        qi.pairConfidence = "high";
        qi.pairReason = `broj ${qi.number} i tekst (${Math.round(sim * 100)}% sličnosti)`;
      } else if (sameNum && unique && qs.length === aSlides.length) {
        qi.pairConfidence = "high";
        qi.pairReason = `broj ${qi.number} i redosled (tekst se razlikuje, ${Math.round(sim * 100)}%)`;
      } else if (sameNum) {
        qi.pairConfidence = "medium";
        qi.pairReason = `broj ${qi.number} se ponavlja; slabo poklapanje teksta (${Math.round(sim * 100)}%)`;
        issues.push({ kind: "pair", severity: "warning", target, message: `Nejasan par za pitanje ${qi.number}: potvrdi ručno.`, source: pairSrc });
      } else {
        qi.pairConfidence = "low";
        qi.pairReason = `različiti brojevi (${qi.number} ↔ ${aNums[idx]})`;
        issues.push({ kind: "pair", severity: "error", target, message: `Pitanje ${qi.number} je upareno sa odgovorom pod drugim brojem: potvrdi ili ispravi.`, source: pairSrc });
      }
      finishAnswer(qi, issues, target);
    });
    aSlides.forEach((as, j) => {
      if (!map.includes(j)) {
        issues.push({
          kind: "pair",
          severity: "warning",
          target: `${kind}:${si}`,
          message: `Slajd sa rešenjem „${as.lines[0]?.slice(0, 60) ?? ""}“ nije uparen ni sa jednim pitanjem.`,
          source: `${as.file} · slajd ${as.index}`,
        });
      }
    });
  });
  return round;
}

/** Most common starting letter of answers (first word, or surname for names). */
export function inferLetter(answers: string[]): { letter: string | null; share: number } {
  const counts = new Map<string, number>();
  let total = 0;
  for (const raw of answers) {
    const initials = answerInitials(raw);
    if (!initials.length) continue; // numbers and symbols say nothing about the letter
    total++;
    for (const c of initials) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [k, v] of counts) if (v > bestCount) [best, bestCount] = [k, v];
  return { letter: best, share: total ? bestCount / total : 0 };
}

const KNOWN_SECTIONS = ["OPSTE ZNANJE", "GEOGRAFIJA", "KNJIZEVNOST", "MOZGALICE", "ISTORIJA", "OBLAST VECERI", "SPORT", "FILM", "MUZIKA"];
const KNOWN_DISPLAY = ["OPŠTE ZNANJE", "GEOGRAFIJA", "KNJIŽEVNOST", "MOZGALICE", "ISTORIJA", "OBLAST VEČERI", "SPORT", "FILM", "MUZIKA"];

/** The standard section name a section's own title slide names ("geografija", "Oblast večeri-mitologija"). */
export function knownSectionName(title: string | null): string | null {
  if (!title) return null;
  const k = normKey(title.toUpperCase());
  const i = KNOWN_SECTIONS.findIndex((n) => k === n || k.startsWith(n + " "));
  return i >= 0 ? KNOWN_DISPLAY[i]! : null;
}

/**
 * Section names listed on the "OBLASTI" slide. Some editions lay them out in two columns, so a line
 * reads "OPŠTE ZNANJE ISTORIJA": the left column (first half) comes first, then the right one.
 */
export function sectionNamesFromSlide(lines: string[]): string[] {
  const rows = lines.slice(1).filter((l) => l.length > 1);
  const left: string[] = [];
  const right: string[] = [];
  let twoColumns = false;
  for (const row of rows) {
    const words = row.trim().split(/\s+/);
    let split = -1;
    for (let k = 1; k < words.length && split < 0; k++) {
      const a = normKey(words.slice(0, k).join(" ").toUpperCase());
      const b = normKey(words.slice(k).join(" ").toUpperCase());
      if (KNOWN_SECTIONS.includes(a) && KNOWN_SECTIONS.includes(b)) split = k;
    }
    if (split > 0) {
      twoColumns = true;
      left.push(words.slice(0, split).join(" "));
      right.push(words.slice(split).join(" "));
    } else if (twoColumns) right.push(row.trim()); // the longer column runs on below the pairs
    else left.push(row.trim());
  }
  return twoColumns ? [...left, ...right] : rows;
}

export function namesEqual(a: string, b: string): boolean {
  return normKey(a) === normKey(b);
}

export { stripLeadingNumber };
