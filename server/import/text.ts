// Text helpers for import pairing and answer matching.
// Original text is always preserved; these functions only build comparison keys.

const CYR: Record<string, string> = {
  А: "A", Б: "B", В: "V", Г: "G", Д: "D", Ђ: "Đ", Е: "E", Ж: "Ž", З: "Z", И: "I", Ј: "J",
  К: "K", Л: "L", Љ: "LJ", М: "M", Н: "N", Њ: "NJ", О: "O", П: "P", Р: "R", С: "S", Т: "T",
  Ћ: "Ć", У: "U", Ф: "F", Х: "H", Ц: "C", Ч: "Č", Џ: "DŽ", Ш: "Š",
};

export function cyrToLat(s: string): string {
  let out = "";
  for (const ch of s.toUpperCase()) out += CYR[ch] ?? ch;
  return out;
}

/** Uppercase, Latin, no diacritics, no punctuation, single spaces. */
export function normKey(s: string): string {
  return cyrToLat(s)
    .replace(/Đ/g, "DJ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[“”„"'’‘`´«»]/g, "")
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

export function tokens(s: string): string[] {
  const k = normKey(s);
  return k ? k.split(" ") : [];
}

/** Dice coefficient over token multisets, 0..1. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const counts = new Map<string, number>();
  for (const t of ta) counts.set(t, (counts.get(t) ?? 0) + 1);
  let common = 0;
  for (const t of tb) {
    const c = counts.get(t) ?? 0;
    if (c > 0) {
      common++;
      counts.set(t, c - 1);
    }
  }
  return (2 * common) / (ta.length + tb.length);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

interface RawToken {
  key: string;
  start: number;
  end: number;
}

/** Tokens of the original string with their character offsets. */
function rawTokens(s: string): RawToken[] {
  const out: RawToken[] = [];
  const re = /[\p{L}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const key = normKey(m[0]).replace(/ /g, "");
    if (key) out.push({ key, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * Removes the question text from an answer slide and returns what remains at the end.
 * Uses a token LCS so small wording differences between the two decks are tolerated.
 */
export function extractAnswer(answerSlideText: string, questionText: string): { answer: string; matchedRatio: number } {
  const a = rawTokens(answerSlideText);
  const q = tokens(questionText);
  if (!a.length) return { answer: "", matchedRatio: 0 };
  const n = a.length;
  const m = q.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i]!.key === q[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const matched = new Array<boolean>(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i]!.key === q[j]) {
      matched[i] = true;
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  const matchedCount = matched.filter(Boolean).length;
  // The answer is the trailing run of unmatched tokens after the last matched one.
  let last = -1;
  for (let k = 0; k < n; k++) if (matched[k]) last = k;
  // Ignore a lone leading number match like "1." when nothing else matched.
  const onlyNumber = matchedCount <= 1 && last <= 0;
  const from = onlyNumber ? (/^\d+$/.test(a[0]!.key) ? 1 : 0) : last + 1;
  if (from >= n) return { answer: "", matchedRatio: m ? matchedCount / m : 0 };
  // Keep an opening bracket/quote that belongs to the answer, e.g. "(DE) RASTINJAK".
  let startChar = a[from]!.start;
  const prevEnd = from > 0 ? a[from - 1]!.end : 0;
  while (startChar > prevEnd && /[(„“"'\[]/.test(answerSlideText[startChar - 1]!)) startChar--;
  const answer = answerSlideText.slice(startChar).trim();
  return { answer, matchedRatio: m ? matchedCount / m : 0 };
}

export function leadingNumber(s: string): string | null {
  const m = /^\s*(\d{1,2})\s*[.)]\s*/.exec(s) ?? NAMED_NUMBER.exec(s);
  return m ? m[1]! : null;
}

/** Music and rebus rounds number their slides as "PESMA BROJ 3" / "REBUS BROJ 3" instead of "3.". */
const NAMED_NUMBER = /^\s*(?:PESMA|PJESMA|ПЕСМА|PITANJE|ПИТАЊЕ|REBUS|РЕБУС)\s+(?:BROJ\s+|БРОЈ\s+)?(\d{1,2})(?![\d.,])/iu;

export function stripLeadingNumber(s: string): string {
  return s.replace(/^\s*\d{1,2}\s*[.)]\s*/, "");
}

// ---------- "Kviz na slovo": every answer in a section starts with the section letter ----------

const LETTER_SKIP = new Set(["THE", "A", "AN", "DE", "VON", "VAN", "LA", "LE", "EL", "AL", "DI", "DA"]);

/** Serbian initial letter of a word; the digraphs DŽ, LJ and NJ count as one letter. */
export function initialLetter(word: string): string | null {
  const up = cyrToLat(word).toUpperCase();
  if (!/^\p{L}/u.test(up)) return null;
  for (const d of ["DŽ", "LJ", "NJ"]) if (up.startsWith(d)) return d;
  return up[0]!;
}

/** Significant words of an answer, with bracketed additions removed. */
function answerWords(part: string): string[] {
  return part
    .split(/\s+/) // a hyphenated surname (GORDON-LEVIT) counts by its first part
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, "").replace(/[^\p{L}\p{N}-]/gu, ""))
    .filter((w) => w && !LETTER_SKIP.has(w.toUpperCase()));
}

/**
 * Initial letters an answer can "count" under: the first and last significant word of every
 * alternative (comma, slash and "ILI" separated), so surnames and multi-part answers are covered.
 */
export function answerInitials(answer: string): string[] {
  const out = new Set<string>();
  const clean = cyrToLat(answer).replace(/\([^)]*\)/g, " ");
  // "ILI" as a separate word only: \b would split "ILIĆ", because Ć is not an ASCII word character.
  for (const part of clean.split(/,|\/|(?<!\p{L})ILI(?!\p{L})/iu)) {
    const words = answerWords(part);
    for (const w of [words[0], words[words.length - 1]]) {
      const l = w ? initialLetter(w) : null;
      if (l) out.add(l);
    }
  }
  return [...out];
}

/**
 * True when the answer fits the section letter. Lenient on purpose: a one-letter section letter
 * also accepts digraph starts (D accepts DŽ), and answers without letters (numbers) always fit.
 */
export function fitsLetter(answer: string, letter: string): boolean {
  const L = cyrToLat(letter).trim().toUpperCase();
  if (!L) return true;
  const initials = answerInitials(answer);
  if (!initials.length) return true;
  return initials.some((i) => i === L || (L.length === 1 && i.startsWith(L)));
}
