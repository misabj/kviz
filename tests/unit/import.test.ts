// Imports the pilot edition into an in-memory database (skipped when the archive is absent).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PILOT = process.env.PILOT_DIR ?? "C:/Users/Milos/Downloads/Kvizovi/Kviz na slovo - 5. mart 2020";
const has = fs.existsSync(PILOT);

describe.skipIf(!has)("pilot import", () => {
  it("imports structure, pairs and rules; re-import creates no duplicates", async () => {
    process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kns-"));
    const { openDb } = await import("../../server/db/db.ts");
    const { importEdition } = await import("../../server/import/importer.ts");
    const db = openDb(":memory:");
    const r1 = importEdition(db, PILOT);
    expect(r1.questions).toBe(82);
    expect(r1.reviewPairs).toBe(0);
    const sections = db.prepare("SELECT name, letter FROM sections ORDER BY id").all() as { name: string; letter: string }[];
    expect(sections.map((s) => s.name)).toEqual([
      "OPŠTE ZNANJE", "GEOGRAFIJA", "KNJIŽEVNOST", "MOZGALICE", "ISTORIJA", "OBLAST VEČERI", "SPORT", "FILM", "MUZIKA", "Produžeci",
    ]);
    expect(sections.map((s) => s.letter).join("")).toBe("PVRNSSHGDS");
    const bonus = db.prepare("SELECT answer, bonus_answer FROM questions WHERE bonus_text IS NOT NULL ORDER BY id").all() as { answer: string; bonus_answer: string }[];
    expect(bonus.map((b) => b.bonus_answer)).toEqual(["BARBRA STRAJSEND", "SLEJD", "GONZO NOVINARSTVO"]);
    const rule = (k: string) => db.prepare("SELECT value_json, status FROM rules WHERE key=?").get(k) as { value_json: string; status: string };
    expect(rule("bonusValue")).toEqual({ value_json: "0.5", status: "confirmed" });
    expect(rule("jokerMultiplier").status).toBe("confirmed");
    expect(rule("jokersPerGame")).toEqual({ value_json: "1", status: "confirmed" });
    const count = (t: string) => Number((db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n);
    const before = [count("questions"), count("media"), count("sections")];
    const r2 = importEdition(db, PILOT);
    expect(r2.created).toBe(false);
    expect([count("questions"), count("media"), count("sections")]).toEqual(before);
  }, 60_000);
});
