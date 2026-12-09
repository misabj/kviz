/** Imported text keeps the slide's line breaks; long lines are reflowed, short lists keep their lines. */
export function displayLines(text: string): string[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) return lines;
  const allShort = lines.every((l) => l.length <= 48);
  return allShort ? lines : [lines.join(" ")];
}

export function stripNumber(text: string): string {
  return text.replace(/^\s*\d{1,2}\s*[.)]\s*/, "");
}

export const fmtPoints = (n: number | null | undefined) =>
  n === null || n === undefined ? "–" : Number.isInteger(n) ? String(n) : n.toLocaleString("sr-Latn", { maximumFractionDigits: 2 });

/** "poen" after 1, 21, 31…; "poena" otherwise (2–4, 5+, 11–14, fractions). */
export const pointsWord = (n: number) => (Number.isInteger(n) && n % 10 === 1 && n % 100 !== 11 ? "poen" : "poena");

export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("sr-Latn", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
