// Picks the file to send for a media item: the light WebP copy of a large picture when the browser
// accepts WebP (see server/import/optimize-images.ts), otherwise the original.
import fs from "node:fs";

/** Path of the WebP copy kept next to a picture: "ab/<sha>.png" → "ab/<sha>.webp". */
export function webpSibling(abs: string): string {
  return abs.replace(/\.(png|jpe?g)$/i, ".webp");
}

export function pickMediaFile(abs: string, mime: string, accept: string | undefined): { file: string; mime: string } {
  if (/^image\/(png|jpeg)$/i.test(mime) && /image\/webp/i.test(accept ?? "")) {
    const webp = webpSibling(abs);
    if (webp !== abs && fs.existsSync(webp)) return { file: webp, mime: "image/webp" };
  }
  return { file: abs, mime };
}
