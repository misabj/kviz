// Usage: npm run import -- "<path to edition folder>" [more folders...]
//        npm run import -- --all   (every "Kviz na slovo" folder in ARCHIVE_DIR)
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.ts";
import { db } from "../db/db.ts";
import { importEdition } from "./importer.ts";

const args = process.argv.slice(2);
let dirs = args.filter((a) => !a.startsWith("--"));
if (args.includes("--all")) {
  if (!config.archiveDir) throw new Error("ARCHIVE_DIR nije podešen u .env");
  dirs = fs
    .readdirSync(config.archiveDir)
    .filter((n) => /^kviz na slovo/i.test(n))
    .map((n) => path.join(config.archiveDir, n));
}
if (!dirs.length) {
  console.error('Upotreba: npm run import -- "C:\...\Kviz na slovo - 5. mart 2020"');
  process.exit(1);
}
let failed = 0;
for (const dir of dirs) {
  try {
    const r = importEdition(db(), path.resolve(dir));
    console.log(
      `${r.created ? "Uvezeno" : "Ažurirano"}: ${r.title} — ${r.questions} pitanja, ${r.reviewPairs} parova za proveru, ${r.issues} napomena u pregledu uvoza.`,
    );
  } catch (err) {
    failed++;
    console.error(`Greška pri uvozu ${dir}: ${(err as Error).message}`);
  }
}
process.exit(failed ? 1 : 0);
