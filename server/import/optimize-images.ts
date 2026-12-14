// Writes a light WebP copy next to every large imported picture (PNG/JPEG over 200 KB), scaled to at
// most 1920 px wide. The server sends the WebP copy to browsers that accept it; the original stays
// for everything else. Media rows are not changed, so a re-import keeps working as before.
//
// Usage: npm run optimize-images            (ffmpeg on PATH)
//        FFMPEG_PATH=C:\tools\ffmpeg.exe npm run optimize-images
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { mediaFile } from "../config.ts";
import { db } from "../db/db.ts";
import { webpSibling } from "../http/media.ts";

const MIN_BYTES = 200_000;

function findFfmpeg(): string | null {
  for (const c of [process.env.FFMPEG_PATH, "ffmpeg"].filter(Boolean) as string[])
    if (spawnSync(c, ["-version"], { stdio: "ignore" }).status === 0) return c;
  return null;
}

function main(): void {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) {
    console.error("ffmpeg nije pronađen. Pokrenite ponovo sa FFMPEG_PATH=<putanja do ffmpeg.exe>.");
    process.exit(1);
  }
  const rows = db()
    .prepare("SELECT id, rel_path, bytes FROM media WHERE kind='image' AND ext IN ('png','jpg','jpeg') AND bytes > ?")
    .all(MIN_BYTES) as { id: number; rel_path: string; bytes: number }[];
  let made = 0;
  let before = 0;
  let after = 0;
  for (const m of rows) {
    const src = mediaFile(m.rel_path);
    const dst = webpSibling(src);
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
    const tmp = `${dst}.tmp.webp`;
    try {
      execFileSync(
        ffmpeg,
        ["-y", "-loglevel", "error", "-i", src, "-vf", "scale='min(1920,iw)':-2", "-c:v", "libwebp", "-quality", "82", "-compression_level", "6", tmp],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
    } catch (err) {
      console.warn(`  medij ${m.id}: nije konvertovan (${(err as Error).message.split("\n")[0]})`);
      fs.rmSync(tmp, { force: true });
      continue;
    }
    const size = fs.statSync(tmp).size;
    // Keep the copy only when it is clearly lighter.
    if (size > m.bytes * 0.7) {
      fs.rmSync(tmp);
      continue;
    }
    fs.renameSync(tmp, dst);
    made++;
    before += m.bytes;
    after += size;
  }
  console.log(`WebP kopija: ${made} slika, ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB.`);
}

main();
