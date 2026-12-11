import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/** Minimal .env loader so the app runs without extra dependencies. */
function loadEnvFile(file: string): void {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(path.resolve(".env"));

/** Non-internal IPv4 addresses, private ranges first, link-local (169.254.x) excluded. */
export function lanCandidates(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list ?? []) {
      if (ni.family === "IPv4" && !ni.internal && !ni.address.startsWith("169.254.")) out.push(ni.address);
    }
  }
  const rank = (a: string) =>
    a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3;
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Picks the first candidate this machine can actually connect to on the given port. */
export async function resolvePublicHost(port: number): Promise<string> {
  if (process.env.PUBLIC_HOST) return process.env.PUBLIC_HOST;
  for (const addr of lanCandidates()) {
    const ok = await new Promise<boolean>((resolve) => {
      const sock = net.connect({ host: addr, port, timeout: 700 });
      sock.once("connect", () => { sock.destroy(); resolve(true); });
      sock.once("timeout", () => { sock.destroy(); resolve(false); });
      sock.once("error", () => resolve(false));
    });
    if (ok) return addr;
  }
  return lanCandidates()[0] ?? "localhost";
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  hostPassword: process.env.HOST_PASSWORD ?? "",
  archiveDir: process.env.ARCHIVE_DIR ?? "",
  dataDir: path.resolve(process.env.DATA_DIR ?? "./data"),
  /** Public base URL when the app is reached through a tunnel or proxy (https://…); overrides host:port in links and the QR code. */
  publicUrl: (process.env.PUBLIC_URL ?? "").trim().replace(/\/+$/, ""),
  /** Replaced at startup by resolvePublicHost(). */
  publicHost: process.env.PUBLIC_HOST || lanCandidates()[0] || "localhost",
  isTest: process.env.NODE_ENV === "test",
};

export function mediaDir(): string {
  return path.join(config.dataDir, "media");
}

/** Relative media path as stored in the DB: always "/"-separated, so the data works on Windows and Linux. */
export function mediaRelPath(sha: string, ext: string): string {
  return path.posix.join(sha.slice(0, 2), `${sha}.${ext}`);
}

/** Absolute path of a stored media file; accepts rows written with Windows "\" separators. */
export function mediaFile(relPath: string): string {
  return path.join(mediaDir(), ...relPath.split(/[\\/]/));
}

/** Base address phones and the TV use: PUBLIC_URL when set, otherwise the LAN address and port. */
export function publicBase(): string {
  return config.publicUrl || `http://${config.publicHost}:${config.port}`;
}
