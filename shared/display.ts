// Display helpers: the archive's folder and file names carry quiz dates, which are never shown in the app.

const DATE_PATTERNS = [
  /\d{1,2}\.\s*(?:januar|februar|mart|april|maj|jun|jul|avgust|septembar|oktobar|novembar|decembar)\p{L}*(?:\s+\d{4}\.?)?/giu, // 12. decembar 2019
  /(?<!\p{L})(?:januar|februar|mart|april|maj|jun|jul|avgust|septembar|oktobar|novembar|decembar)\p{L}*\s+\d{4}\.?/giu, // decembar 2019
  /(?<!\d)\d{1,2}\.\s?\d{1,2}\.(?:\s?\d{2,4}(?:\.(?!\p{L}))?)?/gu, // 8. 6. / 12.12.2019.
  /(?<!\d)(?:19|20)\d{2}(?:\.(?!\p{L}))?(?!\d)/gu, // bare year
];

/** Removes dates (and the separators they leave behind) from a title or file name. */
export function stripDates(text: string): string {
  let s = text;
  for (const re of DATE_PATTERNS) s = s.replace(re, "");
  s = s.replace(/\s*[-–·,]\s*(?=[-–·,]|\.\w+$|$)/g, ""); // dangling separators
  s = s.replace(/^\s*[-–·,]\s*/, "");
  s = s.replace(/\s+(\.\w+)$/, "$1"); // "Rešenja .pptx"
  s = s.replace(/\s{2,}/g, " ").trim();
  return s || text;
}

/**
 * Edition title without its date. Editions of the same series are told apart by the quiz
 * number when known, otherwise by their order of import.
 */
export function editionDisplayTitle(
  e: { id: number; title: string; series: string; number: string | null },
  all: { id: number; series: string }[],
): string {
  const series = stripDates(e.series || e.title);
  const siblings = all.filter((x) => x.series === e.series).sort((a, b) => a.id - b.id);
  if (siblings.length <= 1) return series;
  if (e.number) return `${series} · ${e.number}. kviz`;
  return `${series} · izdanje ${siblings.findIndex((x) => x.id === e.id) + 1}`;
}

/** Whole seconds left on a countdown, frozen while it is paused. */
export function timerSecondsLeft(t: { endsAt: number; pausedLeftMs?: number | null } | null | undefined, now: number): number | null {
  if (!t) return null;
  return Math.max(0, Math.ceil((t.pausedLeftMs ?? t.endsAt - now) / 1000));
}
