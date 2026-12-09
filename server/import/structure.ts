// Turns raw decks into rounds → sections → items and pairs questions with answers.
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

const isMediaOnly = (s: RawSlide) => !s.hasText && s.pictures + s.videos + s.audios > 0;
const isBareSeparator = (s: RawSlide) => !s.hasText && s.pictures + s.videos + s.audios === 0;

/** Splits a deck into sections using title slides (background-only or short heading slides). */
export function segment(deck: RawDeck): { preamble: RawSlide[]; segments: Segment[] } {
  const segs: Segment[] = [];
  let cur: Segment | null = null;
  const slides = deck.slides;
  const nextNumber = (from: number): string | null => {
    for (let k = from; k < slides.length; k++) {
      const n = leadingNumber(slides[k]!.text);
      if (n) return n;
    }
    return null;
  };
  slides.forEach((s, idx) => {
    const num = leadingNumber(s.text);
    const firstSlide = idx === 0 && !num && s.videos + s.audios === 0;
    const headingLike =
      !num &&
      s.hasText &&
      !s.text.includes("?") &&
      s.text.split(/\s+/).length <= 8 &&
      s.pictures + s.videos + s.audios === 0 &&
      nextNumber(idx + 1) === "1" &&
      !!cur &&
      cur.slides.some((x) => leadingNumber(x.text) !== null);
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
    const hasQuestions = sg.slides.some((x) => leadingNumber(x.text) !== null);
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
    const num = leadingNumber(s.text);
    if (num) {
      const prev = items[items.length - 1];
      if (inlineAnswers && prev && prev.kind === "question" && prev.number === num && !prev.answerSlide) {
        prev.answerSlide = s;
        prev.pairReason = "isti broj, slajd odmah posle pitanja";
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
      const nextNum = nextIsQuestion ? leadingNumber(nextIsQuestion.text) : null;
      const prevQ = lastQuestion();
      const prevMentionsNext = prevQ ? /SLEDEĆ|SLEDEC|SLIC|SLIK/i.test(prevQ.text) : false;
      if (hasAv && nextNum) {
        pendingForNext.push({ slide: s, reason: "video/zvuk ispred pitanja → sledeće pitanje" });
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
      items.push({
        kind: "info",
        number: null,
        text: s.text,
        bonusText: null,
        slide: s,
        attached: [],
        answerSlide: null,
        answer: null,
        bonusAnswer: null,
        pairConfidence: "high",
        pairReason: null,
        maxPoints: 0,
      });
    }
  });
  if (pendingForNext.length) {
    const q = lastQuestion();
    if (q) q.attached.push(...pendingForNext.map((p) => ({ ...p, reason: p.reason + " (nema sledećeg — vezano za poslednje)" })));
  }
  return items;
}

/** Needleman–Wunsch alignment of questions to answer slides. */
function align(qs: ItemDraft[], as: RawSlide[]): (number | null)[] {
  const n = qs.length;
  const m = as.length;
  const GAP = -0.6;
  const score = (q: ItemDraft, a: RawSlide) =>
    (q.number === leadingNumber(a.text) ? 1 : -0.5) + 1.5 * similarity(q.text + " " + (q.bonusText ?? ""), a.text);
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
  const at = a.slides.filter((s) => leadingNumber(s.text)).map((s) => s.text).join(" ");
  return similarity(qt, at);
}

function finishAnswer(item: ItemDraft, issues: IssueDraft[], target: string): void {
  if (!item.answerSlide) return;
  const fullQuestion = item.bonusText ? `${item.text} *BONUS – ${item.bonusText}` : item.text;
  const { answer, matchedRatio } = extractAnswer(item.answerSlide.text, fullQuestion);
  const { main, bonus } = splitBonusAnswer(answer);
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

export function buildRound(
  kind: RoundDraft["kind"],
  title: string,
  qDeck: RawDeck | null,
  aDeck: RawDeck | null,
  issues: IssueDraft[],
): RoundDraft {
  const round: RoundDraft = { kind, title, qDeck, aDeck, preamble: [], sections: [] };
  if (!qDeck) {
    issues.push({ kind: "structure", severity: "error", target: kind, message: `Nedostaje prezentacija sa pitanjima za „${title}“.`, source: null });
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
    const aSlides = aSeg.slides.filter((s) => leadingNumber(s.text) !== null);
    const map = align(qs, aSlides);
    const numCount = (list: (string | null)[], n: string | null) => list.filter((x) => x === n).length;
    const qNums = qs.map((x) => x.number);
    const aNums = aSlides.map((x) => leadingNumber(x.text));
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
      const sameNum = qi.number === leadingNumber(as.text);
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
        qi.pairReason = `različiti brojevi (${qi.number} ↔ ${leadingNumber(as.text)})`;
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

export function sectionNamesFromSlide(lines: string[]): string[] {
  return lines.slice(1).filter((l) => l.length > 1);
}

export function namesEqual(a: string, b: string): boolean {
  return normKey(a) === normKey(b);
}

export { stripLeadingNumber };
