// Converts imported media that browsers cannot play (.wmv, .avi, .wma, ...) to MP4/MP3 with ffmpeg.
// The archive is never touched: only the copies in DATA_DIR/media are converted. The media row keeps
// its original sha256, so a later re-import of the same file reuses the converted version.
//
// Usage: npm run convert-media            (ffmpeg on PATH)
//        FFMPEG_PATH=C:\tools\ffmpeg.exe npm run convert-media
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { mediaDir } from "../config.ts";
import { db } from "../db/db.ts";
import type { PlayableMedia } from "../../shared/types.ts";

function findFfmpeg(): string | null {
  const candidates = [process.env.FFMPEG_PATH, "ffmpeg"].filter(Boolean) as string[];
  for (const c of candidates) {
    const r = spawnSync(c, ["-version"], { stdio: "ignore" });
    if (r.status === 0) return c;
  }
  return null;
}

interface MediaRow {
  id: number;
  sha256: string;
  ext: string;
  kind: string;
  rel_path: string;
}

function main(): void {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) {
    console.error("ffmpeg nije pronađen. Preuzmite ga i pokrenite ponovo sa FFMPEG_PATH=<putanja do ffmpeg.exe> (vidi README).");
    process.exit(1);
  }
  const d = db();
  const rows = d
    .prepare("SELECT id, sha256, ext, kind, rel_path FROM media WHERE supported = 0 AND kind IN ('video','audio')")
    .all() as unknown as MediaRow[];
  if (rows.length === 0) {
    console.log("Nema medija za konverziju.");
    return;
  }
  console.log(`Konvertujem ${rows.length} fajlova…`);
  const converted = new Set<number>();
  for (const [i, m] of rows.entries()) {
    const video = m.kind === "video";
    const ext = video ? "mp4" : "mp3";
    const src = path.join(mediaDir(), m.rel_path);
    const rel = path.join(m.sha256.slice(0, 2), `${m.sha256}.${ext}`);
    const dst = path.join(mediaDir(), rel);
    if (!fs.existsSync(src)) {
      console.warn(`  [${i + 1}/${rows.length}] nedostaje izvorni fajl za medij ${m.id}, preskačem.`);
      continue;
    }
    const args = video
      ? ["-y", "-loglevel", "error", "-i", src, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", dst]
      : ["-y", "-loglevel", "error", "-i", src, "-c:a", "libmp3lame", "-b:a", "160k", dst];
    try {
      execFileSync(ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"] });
    } catch (err) {
      console.warn(`  [${i + 1}/${rows.length}] medij ${m.id} (.${m.ext}) nije konvertovan: ${(err as Error).message.split("\n")[0]}`);
      continue;
    }
    const bytes = fs.statSync(dst).size;
    d.prepare("UPDATE media SET ext=?, mime=?, supported=1, bytes=?, rel_path=? WHERE id=?").run(ext, video ? "video/mp4" : "audio/mpeg", bytes, rel, m.id);
    converted.add(m.id);
    console.log(`  [${i + 1}/${rows.length}] medij ${m.id}: .${m.ext} → .${ext}`);
  }

  // Mark the converted media as playable in the questions that use them.
  let questions = 0;
  for (const q of d.prepare("SELECT id, attachments_json FROM questions WHERE attachments_json LIKE '%\"supported\":false%'").all() as {
    id: number;
    attachments_json: string;
  }[]) {
    const att = JSON.parse(q.attachments_json) as { playable?: PlayableMedia[] };
    let changed = false;
    for (const p of att.playable ?? [])
      if (!p.supported && converted.has(p.mediaId)) {
        p.supported = true;
        changed = true;
      }
    if (changed) {
      d.prepare("UPDATE questions SET attachments_json=? WHERE id=?").run(JSON.stringify(att), q.id);
      questions++;
    }
  }
  console.log(`Gotovo: ${converted.size} konvertovano, ${questions} pitanja ažurirano. Restartujte aplikaciju.`);
}

main();
