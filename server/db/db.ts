import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Ordered list of migrations. Append new files; never edit applied ones. */
const MIGRATIONS: { version: number; file: string }[] = [{ version: 1, file: "schema.sql" }];

let instance: DatabaseSync | null = null;

export function openDb(file = path.join(config.dataDir, "kviz.sqlite")): DatabaseSync {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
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
