// Answer matching: "exact" suggestions may be auto-scored, "likely" ones always need the host.
import { levenshtein, normKey } from "../import/text.ts";

/** Accepted spellings derived from the official answer (strict: safe for auto-scoring). */
export function buildVariants(answer: string | null): string[] {
  if (!answer) return [];
  const out = new Set<string>();
  const add = (s: string) => {
    const t = s.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/,\s*,/g, ",").trim().replace(/^[,;\s]+|[,;\s]+$/g, "");
    if (t) out.add(t);
  };
  // Arithmetic answers ("(2 + 15) * 25 - 8 / 2") are kept whole.
  if (/\d\s*[+*/-]\s*\(?\d/.test(answer)) return [answer.trim()];
  const alternatives = answer.split(/\s+ILI\s+|(?<=\p{L})\s*\/\s*(?=\p{L})/iu);
  for (const alt of alternatives) {
    add(alt.replace(/\([^)]*\)/g, " ")); // without bracketed parts: "PTI BER"
    add(alt.replace(/[()]/g, " ")); // brackets inlined: "DE RASTINJAK", "BRANKO V. RADIČEVIĆ"
  }
  return [...out];
}

/** Bracketed parts: translations, original titles or extra info. Never auto-scored. */
export function bracketParts(answer: string | null): string[] {
  if (!answer) return [];
  return [...answer.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]!.trim()).filter((s) => s.length > 1);
}

const ARTICLES = /^(THE|A|AN)\s+/;

function key(s: string): string {
  return normKey(s).replace(ARTICLES, "");
}

function commaParts(s: string): string[] {
  return s
    .split(/\s*,\s*|\s+I\s+/i)
    .map(key)
    .filter(Boolean);
}

export interface MatchResult {
  level: "exact" | "likely" | "none" | "empty";
  base: number | null;
  why: string;
}

export function matchAnswer(
  submitted: string,
  answer: string | null,
  variants: string[],
  maxPoints: number,
): MatchResult {
  const sub = key(submitted);
  if (!sub) return { level: "empty", base: null, why: "bez odgovora" };
  if (!answer) return { level: "none", base: null, why: "nema zvaničnog rešenja" };
  const strict = (variants.length ? variants : buildVariants(answer)).map(key).filter(Boolean);

  // Multi-part answers ("VIKTORIJA, VINDHUK"): all parts in any order.
  for (const v of variants.length ? variants : buildVariants(answer)) {
    const parts = commaParts(v);
    if (parts.length >= 2) {
      const got = new Set(commaParts(submitted));
      const hit = parts.filter((p) => got.has(p)).length;
      if (hit === parts.length && got.size === parts.length) return { level: "exact", base: maxPoints, why: "svi delovi tačni" };
      if (hit > 0) {
        const share = Math.round(((hit / parts.length) * maxPoints) * 2) / 2;
        return { level: "likely", base: share, why: `tačno ${hit}/${parts.length} delova` };
      }
    }
  }

  if (strict.includes(sub)) return { level: "exact", base: maxPoints, why: "isto kao zvanično rešenje" };

  for (const v of strict) {
    const dist = levenshtein(sub, v);
    const tol = Math.max(1, Math.floor(v.length * 0.15));
    if (dist <= tol) return { level: "likely", base: maxPoints, why: `slično rešenju (${dist} slova razlike)` };
  }
  for (const b of bracketParts(answer)) {
    const bk = key(b);
    if (bk && (bk === sub || levenshtein(bk, sub) <= Math.max(1, Math.floor(bk.length * 0.15))))
      return { level: "likely", base: maxPoints, why: `poklapa se sa delom u zagradi („${b}“) — prevod ili dodatak` };
  }
  for (const v of strict) {
    const words = v.split(" ");
    if (words.length >= 2) {
      const last = words[words.length - 1]!;
      if (last.length >= 3 && (sub === last || levenshtein(sub, last) <= 1))
        return { level: "likely", base: maxPoints, why: "samo poslednja reč rešenja (kod imena osoba prezime je dovoljno)" };
    }
    const subWords = sub.split(" ");
    if (subWords.length >= 2 && subWords[subWords.length - 1] === words[words.length - 1])
      return { level: "likely", base: maxPoints, why: "poslednja reč se poklapa, ostatak se razlikuje" };
    if (v.length >= 4 && sub.length >= 4 && (sub.includes(v) || v.includes(sub)))
      return { level: "likely", base: maxPoints, why: "delimično poklapanje" };
  }
  return { level: "none", base: 0, why: "ne poklapa se" };
}
