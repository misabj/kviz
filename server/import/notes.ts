// Reads Napomene.docx / Napomene.txt and extracts notes and scoring rules.
import fs from "node:fs";
import { unzipSync } from "fflate";
import { DOMParser } from "@xmldom/xmldom";
import { leadingNumber, normKey } from "./text.ts";

export function readNotesLines(absFile: string): string[] {
  if (absFile.toLowerCase().endsWith(".txt")) {
    return fs
      .readFileSync(absFile, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  const zip = unzipSync(new Uint8Array(fs.readFileSync(absFile)), { filter: (f) => f.name === "word/document.xml" });
  const xmlBytes = zip["word/document.xml"];
  if (!xmlBytes) return [];
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xmlBytes), "text/xml");
  const out: string[] = [];
  const paras = doc.getElementsByTagNameNS("*", "p");
  for (let i = 0; i < paras.length; i++) {
    const p = paras.item(i)!;
    const ts = p.getElementsByTagNameNS("*", "t");
    let line = "";
    for (let k = 0; k < ts.length; k++) line += ts.item(k)!.textContent ?? "";
    line = line.replace(/\s+/g, " ").trim();
    if (line) out.push(line);
  }
  return out;
}

export interface ParsedNotes {
  general: string[];
  /** section name key → notes for the whole section */
  sectionNotes: Map<string, string[]>;
  /** section name key → question number → notes */
  questionNotes: Map<string, Map<string, string[]>>;
  unmatched: string[];
}

export interface RuleDraft {
  key: string;
  value: unknown;
  status: "confirmed" | "default";
  source: string | null;
}

/** Assigns note lines to sections (by heading) and questions (by leading number). */
export function parseNotes(lines: string[], sectionNames: string[]): ParsedNotes {
  const keys = new Map(sectionNames.map((n) => [normKey(n), n]));
  // Abbreviations seen in the archive, e.g. "OV" for "Oblast večeri".
  const aliases = new Map<string, string>([["OV", normKey("OBLAST VEČERI")]]);
  const res: ParsedNotes = { general: [], sectionNotes: new Map(), questionNotes: new Map(), unmatched: [] };
  let current: string | null = null;
  for (const line of lines) {
    const k = normKey(line);
    const heading = keys.has(k) ? k : aliases.get(k) && keys.has(aliases.get(k)!) ? aliases.get(k)! : null;
    if (heading) {
      current = heading;
      continue;
    }
    // "REBUS:" / "ISTORIJA:" style headings.
    const colon = /^([^:]{2,30}):\s*$/.exec(line);
    if (colon) {
      const ck = normKey(colon[1]!);
      if (keys.has(ck)) {
        current = ck;
        continue;
      }
    }
    const num = leadingNumber(line) ?? /^(\d{1,2})\.\s*PITANJE/i.exec(line)?.[1] ?? null;
    // "PESMA BROJ 9 …" is about the music section, whatever heading it was written under.
    const music = /^\s*(PESMA|PJESMA|ПЕСМА)\b/iu.test(line) ? [...keys.keys()].find((x) => x.includes("MUZIK")) : undefined;
    if (music && num) {
      const m = res.questionNotes.get(music) ?? new Map<string, string[]>();
      m.set(num, [...(m.get(num) ?? []), line]);
      res.questionNotes.set(music, m);
    } else if (current && num) {
      const m = res.questionNotes.get(current) ?? new Map<string, string[]>();
      m.set(num, [...(m.get(num) ?? []), line]);
      res.questionNotes.set(current, m);
    } else if (current) {
      res.sectionNotes.set(current, [...(res.sectionNotes.get(current) ?? []), line]);
    } else {
      res.general.push(line);
    }
  }
  return res;
}

/** Scoring rules that can be confirmed from notes; everything else stays a host-adjustable default. */
export function rulesFromNotes(lines: string[]): RuleDraft[] {
  const all = lines.join("\n");
  const rules: RuleDraft[] = [];
  const bonusLine = lines.find((l) => /BONUS\S*\s+(UVEK\s+)?(VREDI|NOSE)\s+\d/i.test(l));
  const bonusVal = bonusLine ? /(\d+(?:[.,]\d+)?)\s*POEN/i.exec(bonusLine)?.[1] : undefined;
  rules.push(
    bonusVal
      ? { key: "bonusValue", value: Number(bonusVal.replace(",", ".")), status: "confirmed", source: bonusLine ?? null }
      : { key: "bonusValue", value: 0.5, status: "default", source: null },
  );
  const noDouble = lines.find((l) => /NE\s+DUPLIRAJU/i.test(l) && /DŽOKER|DZOKER/i.test(l));
  rules.push(
    noDouble
      ? { key: "bonusDoubledByJoker", value: false, status: "confirmed", source: noDouble }
      : { key: "bonusDoubledByJoker", value: false, status: "default", source: null },
  );
  const doubles = lines.find((l) => /DUPLIRAN/i.test(l) && /DŽOKER|DZOKER/i.test(l));
  rules.push(
    doubles
      ? { key: "jokerMultiplier", value: 2, status: "confirmed", source: doubles }
      : { key: "jokerMultiplier", value: 2, status: "default", source: null },
  );
  // Series rule confirmed by the quiz host: one joker per team for the whole game.
  rules.push({ key: "jokersPerGame", value: 1, status: "confirmed", source: "Pravilo kviza: jedan džoker po ekipi za celu partiju (oba poluvremena)." });
  rules.push({ key: "showLetterToTeams", value: false, status: "default", source: null });
  void all;
  return rules;
}
