import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config.ts";
import { db, nowIso } from "../db/db.ts";

export const HOST_COOKIE = "kns_host";
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function isHostCookie(cookieHeader: string | undefined): boolean {
  const token = parseCookies(cookieHeader)[HOST_COOKIE];
  if (!token) return false;
  return !!db().prepare("SELECT 1 FROM host_sessions WHERE token_hash=?").get(sha(token));
}

export function checkPassword(given: string): boolean {
  if (!config.hostPassword) return false;
  const a = Buffer.from(sha(given));
  const b = Buffer.from(sha(config.hostPassword));
  return crypto.timingSafeEqual(a, b);
}

export function createSession(res: Response, secure = false): void {
  const token = crypto.randomBytes(32).toString("base64url");
  db().prepare("INSERT INTO host_sessions (token_hash, created_at) VALUES (?,?)").run(sha(token), nowIso());
  res.cookie(HOST_COOKIE, token, { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 1000 * 60 * 60 * 24 * 30 });
}

export function destroySession(req: Request, res: Response): void {
  const token = parseCookies(req.headers.cookie)[HOST_COOKIE];
  if (token) db().prepare("DELETE FROM host_sessions WHERE token_hash=?").run(sha(token));
  res.clearCookie(HOST_COOKIE, { path: "/" });
}

export function requireHost(req: Request, res: Response, next: NextFunction): void {
  if (!isHostCookie(req.headers.cookie)) {
    res.status(401).json({ error: "Potrebna je prijava voditelja." });
    return;
  }
  next();
}

/** CSRF guard for state-changing requests: JSON only, same-origin cookie (SameSite=Strict). */
export function requireJson(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== "GET" && !req.is("application/json")) {
    res.status(415).json({ error: "Očekuje se JSON." });
    return;
  }
  next();
}
