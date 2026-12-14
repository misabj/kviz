import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Ordered list of migrations. Append new files; never edit applied ones. */
const MIGRATIONS: { version: number; file: string }[] = [
  { version: 1, file: "schema.sql" },
  { version: 2, file: "002-retired-questions.sql" },
  { version: 3, file: "003-missing-notes-info.sql" },
];

let instance: DatabaseSync | null = null;

/**
 * A database prepared elsewhere is uploaded next to the live one as "<name>.next". On start, before
 * anything opens the database, the current file (with its -wal/-shm) is kept as a timestamped backup
 * and the new one takes its place.
 */
function adoptPreparedDb(file: string): void {
  const next = `${file}.next`;
  if (!fs.existsSync(next)) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  for (const suffix of ["", "-wal", "-shm"])
    if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, `${file}.bak-${stamp}${suffix}`);
  fs.renameSync(next, file);
  console.log(`Baza zamenjena pripremljenom verzijom (stara sačuvana kao ${path.basename(file)}.bak-${stamp}).`);
}

export function openDb(file = path.join(config.dataDir, "kviz.sqlite")): DatabaseSync {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    adoptPreparedDb(file);
  }
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  const current = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    const sql = fs.readFileSync(path.join(here, m.file), "utf8");
    tx(db, () => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
    });
  }
}

export function db(): DatabaseSync {
  if (!instance) instance = openDb();
  return instance;
}

export function setDb(d: DatabaseSync): void {
  instance = d;
}

/** Runs fn inside a transaction (nested calls join the outer one). */
let depth = 0;
export function tx<T>(d: DatabaseSync, fn: () => T): T {
  if (depth > 0) return fn();
  depth++;
  d.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    d.exec("COMMIT");
    return result;
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  } finally {
    depth--;
  }
}

export const nowIso = (): string => new Date().toISOString();

export function json<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
