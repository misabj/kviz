import fs from "node:fs";
import { stripDates } from "../../shared/display.ts";
import path from "node:path";
import { Router, type Request, type Response } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import { config, mediaFile } from "../config.ts";
import { db } from "../db/db.ts";
import { invalidateEdition, listEditions, loadEdition } from "../game/edition.ts";
import { closeRoom, createRoom, getRoom, joinUrl, listRooms, mediaAllowedForRoom, refreshRoomsForEdition } from "../game/room.ts";
import { importEdition, saveCorrection } from "../import/importer.ts";
import { normKey } from "../import/text.ts";
import { checkPassword, createSession, destroySession, isHostRequest, newSessionToken, requireHost, requireJson } from "./auth.ts";
import { pickMediaFile } from "./media.ts";

export const api = Router();
api.use(requireJson);

function bad(res: Response, err: unknown, status = 400): void {
  const message = err instanceof z.ZodError ? "Neispravan zahtev." : err instanceof Error ? err.message : String(err);
  res.status(status).json({ error: message });
}

const idParam = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n <= 0) throw new Error("Neispravan ID.");
  return n;
};

// ---------- Host session ----------

const loginAttempts = new Map<string, { n: number; until: number }>();

/**
 * Client address for the login limit. Behind a local tunnel every request comes from 127.0.0.1,
 * so there (and only there) the tunnel's client-IP header is used; direct clients cannot spoof it.
 */
function clientKey(req: import("express").Request): string {
  const ip = req.ip ?? "?";
  const loopback = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
  const fwd = req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"];
  return loopback && typeof fwd === "string" && fwd ? fwd.split(",")[0]!.trim() : ip;
}

api.post("/host/login", (req, res) => {
  const ip = clientKey(req);
  const a = loginAttempts.get(ip);
  if (a && a.until > Date.now()) return bad(res, new Error("Previše pokušaja. Sačekaj minut."), 429);
  const body = z.object({ password: z.string().max(200), client: z.literal("app").optional() }).safeParse(req.body);
  if (!body.success || !checkPassword(body.data.password)) {
    const n = (a?.n ?? 0) + 1;
    loginAttempts.set(ip, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
    return bad(res, new Error(config.hostPassword ? "Pogrešna lozinka." : "HOST_PASSWORD nije podešen u .env."), 401);
  }
  loginAttempts.delete(ip);
  // The mobile app keeps the token itself (secure storage) and sends it as a bearer token.
  if (body.data.client === "app") return void res.json({ ok: true, token: newSessionToken() });
  createSession(res, req.headers["x-forwarded-proto"] === "https");
  res.json({ ok: true });
});

api.post("/host/logout", (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

api.get("/host/me", (req, res) => res.json({ host: isHostRequest(req) }));

// ---------- Archive & import ----------

api.get("/archive", requireHost, (_req, res) => {
  if (!config.archiveDir || !fs.existsSync(config.archiveDir)) return res.json({ dir: config.archiveDir, folders: [] });
  const imported = new Map(listEditions(db()).map((e) => [e.slug, e]));
  const folders = fs
    .readdirSync(config.archiveDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const slug = normKey(d.name).toLowerCase().replace(/ /g, "-");
      const files = fs.readdirSync(path.join(config.archiveDir, d.name));
      const number = files.map((f) => /^(\d+)\.\s*kviz/i.exec(f)?.[1]).find(Boolean);
      const ed = imported.get(slug);
      return {
        name: d.name,
        label: ed?.title ?? (number ? `${stripDates(d.name)} · ${number}. kviz` : stripDates(d.name)),
        kvizNaSlovo: /^kviz na slovo/i.test(d.name),
        pptx: files.filter((f) => /\.pptx$/i.test(f)).length,
        imported: ed?.id ?? null,
      };
    })
    .sort((a, b) => Number(b.kvizNaSlovo) - Number(a.kvizNaSlovo) || a.name.localeCompare(b.name, "sr"));
  res.json({ dir: config.archiveDir, folders });
});

api.post("/editions/import", requireHost, (req, res) => {
  try {
    const { folder } = z.object({ folder: z.string().min(1).max(300) }).parse(req.body);
    // Only direct children of ARCHIVE_DIR may be imported.
    const root = path.resolve(config.archiveDir);
    const dir = path.resolve(root, folder);
    if (path.dirname(dir) !== root) throw new Error("Folder mora biti u arhivi.");
    const result = importEdition(db(), dir);
    invalidateEdition(result.editionId);
    refreshRoomsForEdition(result.editionId);
    res.json(result);
  } catch (err) {
    bad(res, err);
  }
});

api.get("/editions", requireHost, (_req, res) => res.json(listEditions(db())));

api.get("/editions/:id", requireHost, (req, res) => {
  try {
    const ed = loadEdition(db(), idParam(req));
    if (!ed) return bad(res, new Error("Izdanje ne postoji."), 404);
    res.json(ed);
  } catch (err) {
    bad(res, err);
  }
});

const correctionSchema = z.object({
  target: z.string().regex(/^[qs]\|[a-z]+:\d+(:\d+)?$/),
  field: z.enum(["text", "bonusText", "answer", "bonusAnswer", "variants", "maxPoints", "displayMode", "notes", "pairConfirm", "name", "subtitle", "letter", "jokerAllowed"]),
  value: z.unknown(),
});

function validateCorrectionValue(field: string, value: unknown): unknown {
  switch (field) {
    case "variants":
    case "notes":
      return z.array(z.string().max(300)).max(30).parse(value);
    case "maxPoints":
      return z.number().min(0).max(10).multipleOf(0.5).parse(value);
    case "displayMode":
      return z.enum(["text", "slide"]).parse(value);
    case "jokerAllowed":
      return z.boolean().parse(value);
    case "pairConfirm":
      return z.object({ aFile: z.string().nullable(), aSlide: z.number().int().nullable() }).parse(value);
    case "letter":
      return z.string().max(3).nullable().parse(value);
    default:
      return z.string().max(2000).nullable().parse(value);
  }
}

api.post("/editions/:id/corrections", requireHost, (req, res) => {
  try {
    const id = idParam(req);
    const body = correctionSchema.parse(req.body);
    const value = validateCorrectionValue(body.field, body.value);
    saveCorrection(db(), id, body.target, body.field, value);
    invalidateEdition(id);
    refreshRoomsForEdition(id);
    res.json(loadEdition(db(), id));
  } catch (err) {
    bad(res, err);
  }
});

api.post("/editions/:id/rules", requireHost, (req, res) => {
  try {
    const id = idParam(req);
    const body = z
      .object({
        key: z.enum(["bonusValue", "jokerMultiplier", "bonusDoubledByJoker", "jokersPerGame", "showLetterToTeams"]),
        value: z.union([z.number().min(0).max(10), z.boolean()]),
      })
      .parse(req.body);
    db()
      .prepare(
        `INSERT INTO rules (edition_id, key, value_json, status, source) VALUES (?,?,?,'host','Podesio voditelj')
         ON CONFLICT(edition_id, key) DO UPDATE SET value_json=excluded.value_json, status='host', source='Podesio voditelj'`,
      )
      .run(id, body.key, JSON.stringify(body.value));
    invalidateEdition(id);
    res.json(loadEdition(db(), id));
  } catch (err) {
    bad(res, err);
  }
});

// ---------- Rooms ----------

api.get("/rooms", requireHost, (_req, res) => res.json(listRooms()));

api.post("/rooms", requireHost, (req, res) => {
  try {
    const { editionId } = z.object({ editionId: z.number().int().positive() }).parse(req.body);
    res.json({ code: createRoom(editionId) });
  } catch (err) {
    bad(res, err);
  }
});

api.post("/rooms/:code/close", requireHost, (req, res) => {
  closeRoom(String(req.params.code).toUpperCase());
  res.json({ ok: true });
});

api.get("/rooms/:code/public", (req, res) => {
  const room = getRoom(String(req.params.code));
  if (!room) return bad(res, new Error("Soba ne postoji ili je zatvorena."), 404);
  const ed = loadEdition(db(), room.editionId);
  res.json({ code: room.code, editionTitle: ed?.title ?? "", joinUrl: joinUrl(room.code) });
});

api.get("/rooms/:code/qr.svg", async (req, res) => {
  const room = getRoom(String(req.params.code));
  if (!room) return bad(res, new Error("Soba ne postoji."), 404);
  const svg = await QRCode.toString(joinUrl(room.code), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#120d0a", light: "#f6ead0" } });
  res.type("image/svg+xml").send(svg);
});

// ---------- Media ----------

function sendMedia(req: Request, res: Response, mediaId: number): void {
  const row = db().prepare("SELECT rel_path, mime FROM media WHERE id=?").get(mediaId) as { rel_path: string; mime: string } | undefined;
  if (!row) {
    res.status(404).end();
    return;
  }
  const { file, mime } = pickMediaFile(mediaFile(row.rel_path), row.mime, req.headers.accept);
  // Media files are named by their content hash and never change.
  res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
  res.setHeader("Vary", "Accept");
  res.sendFile(file, { headers: { "Content-Type": mime } });
}

api.get("/media/:id", requireHost, (req, res) => {
  try {
    sendMedia(req, res, idParam(req));
  } catch (err) {
    bad(res, err);
  }
});

api.get("/rooms/:code/media/:id", (req, res) => {
  try {
    const id = idParam(req);
    const code = String(req.params.code).toUpperCase();
    if (!isHostRequest(req) && !mediaAllowedForRoom(code, id)) return bad(res, new Error("Medij još nije prikazan."), 403);
    sendMedia(req, res, id);
  } catch (err) {
    bad(res, err);
  }
});
