// Reads a .pptx (read-only) and reconstructs each slide as positioned elements.
import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { DOMParser } from "@xmldom/xmldom";
import type { Paragraph, TextRun } from "../../shared/types.ts";

type El = Element;

export interface RawMedia {
  /** Path inside the zip, e.g. ppt/media/image3.png. null when the target is missing/external. */
  zipPath: string | null;
  target: string;
  external: boolean;
}

export interface RawElement {
  kind: "image" | "video" | "audio" | "text" | "line";
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  media?: RawMedia;
  poster?: RawMedia;
  fill?: string;
  anchor?: "t" | "ctr" | "b";
  paragraphs?: Paragraph[];
}

export interface RawSlide {
  index: number;
  file: string;
  /** Lines of text in reading order (paragraphs and line breaks). */
  lines: string[];
  text: string;
  bg?: RawMedia;
  bgColor?: string;
  elements: RawElement[];
  /** True when every element is decorative: no text, no media beyond the background. */
  hasText: boolean;
  pictures: number;
  videos: number;
  audios: number;
}

export interface RawDeck {
  file: string;
  aspect: number;
  slides: RawSlide[];
  readMedia(zipPath: string): Uint8Array | null;
}

const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const decoder = new TextDecoder("utf-8");

function kids(el: El | null | undefined, name?: string): El[] {
  const out: El[] = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (!name || (n as El).localName === name)) out.push(n as El);
  }
  return out;
}

function kid(el: El | null | undefined, name: string): El | null {
  return kids(el, name)[0] ?? null;
}

function path1(el: El | null | undefined, ...names: string[]): El | null {
  let cur: El | null | undefined = el;
  for (const n of names) {
    cur = kid(cur, n);
    if (!cur) return null;
  }
  return cur ?? null;
}

function descendants(el: El | null | undefined, name: string): El[] {
  if (!el) return [];
  return Array.from(el.getElementsByTagNameNS("*", name) as unknown as ArrayLike<El>);
}

function rid(el: El | null, attr: string): string | null {
  if (!el) return null;
  return el.getAttributeNS(NS_R, attr) || el.getAttribute(`r:${attr}`) || null;
}

interface Xfrm {
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
}

function readXfrm(el: El | null): Xfrm | null {
  if (!el) return null;
  const off = kid(el, "off");
  const ext = kid(el, "ext");
  if (!off || !ext) return null;
  const rot = Number(el.getAttribute("rot") ?? 0) / 60000;
  return {
    x: Number(off.getAttribute("x")),
    y: Number(off.getAttribute("y")),
    w: Number(ext.getAttribute("cx")),
    h: Number(ext.getAttribute("cy")),
    ...(rot ? { rot } : {}),
  };
}

type Transform = (x: Xfrm) => Xfrm;
const identity: Transform = (x) => x;

function resolveTarget(baseDir: string, target: string): string {
  return path.posix.normalize(path.posix.join(baseDir, target)).replace(/^\/+/, "");
}

interface Part {
  path: string;
  doc: Document;
  rels: Map<string, { target: string; type: string; external: boolean }>;
}

/**
 * Some decks put the same logo or frame pictures on every slide. Those are decoration, not content:
 * they stay in the reconstructed layout but no longer count as the slide's pictures, so heading and
 * media-only slides are still recognised.
 */
function discountDecorations(slides: RawSlide[]): void {
  const perSlide = slides.map(
    (s) => new Set(s.elements.filter((e) => e.kind === "image" && e.media?.zipPath).map((e) => e.media!.zipPath!)),
  );
  const seen = new Map<string, number>();
  for (const set of perSlide) for (const p of set) seen.set(p, (seen.get(p) ?? 0) + 1);
  const threshold = Math.max(4, slides.length * 0.5);
  const decor = new Set([...seen].filter(([, n]) => n >= threshold).map(([p]) => p));
  if (!decor.size) return;
  slides.forEach((s) => {
    const n = s.elements.filter((e) => e.kind === "image" && e.media?.zipPath && decor.has(e.media.zipPath)).length;
    s.pictures = Math.max(0, s.pictures - n);
  });
}

export function readDeck(absFile: string, displayName: string): RawDeck {
  const zip = unzipSync(new Uint8Array(fs.readFileSync(absFile)), {
    // Media are read lazily from this map; keep everything.
  });
  const parser = new DOMParser();
  const parts = new Map<string, Part>();

  function xml(p: string): Document | null {
    const data = zip[p];
    if (!data) return null;
    return parser.parseFromString(decoder.decode(data), "text/xml") as unknown as Document;
  }

  function part(p: string): Part | null {
    const cached = parts.get(p);
    if (cached) return cached;
    const doc = xml(p);
    if (!doc) return null;
    const relsPath = path.posix.join(path.posix.dirname(p), "_rels", path.posix.basename(p) + ".rels");
    const rels = new Map<string, { target: string; type: string; external: boolean }>();
    const relDoc = xml(relsPath);
    if (relDoc) {
      for (const r of descendants(relDoc.documentElement as unknown as El, "Relationship")) {
        const external = r.getAttribute("TargetMode") === "External";
        const target = r.getAttribute("Target") ?? "";
        rels.set(r.getAttribute("Id") ?? "", {
          target: external ? target : resolveTarget(path.posix.dirname(p), target),
          type: (r.getAttribute("Type") ?? "").split("/").pop() ?? "",
          external,
        });
      }
    }
    const created = { path: p, doc, rels };
    parts.set(p, created);
    return created;
  }

  function mediaRef(pt: Part, id: string | null): RawMedia | undefined {
    if (!id) return undefined;
    const rel = pt.rels.get(id);
    if (!rel) return { zipPath: null, target: id, external: false };
    if (rel.external) return { zipPath: null, target: rel.target, external: true };
    return { zipPath: zip[rel.target] ? rel.target : null, target: rel.target, external: false };
  }

  const pres = part("ppt/presentation.xml");
  if (!pres) throw new Error(`Nije validan PPTX: ${displayName}`);
  const root = pres.doc.documentElement as unknown as El;
  const sz = kid(root, "sldSz");
  const slideW = Number(sz?.getAttribute("cx") ?? 12192000);
  const slideH = Number(sz?.getAttribute("cy") ?? 6858000);

  // Theme colours and colour map of the master currently being rendered.
  let theme = new Map<string, string>();
  let schemeAlias: Record<string, string> = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
  const themeCache = new Map<string, { theme: Map<string, string>; alias: Record<string, string> }>();
  function useMaster(master: Part | null): void {
    const key = master?.path ?? "";
    let cached = themeCache.get(key);
    if (!cached) {
      const t = new Map<string, string>();
      const alias: Record<string, string> = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
      const themeRel = master ? [...master.rels.values()].find((r) => r.type === "theme") : undefined;
      const themeDoc = xml(themeRel?.target ?? "ppt/theme/theme1.xml");
      if (themeDoc) {
        const scheme = descendants(themeDoc.documentElement as unknown as El, "clrScheme")[0];
        for (const c of kids(scheme)) {
          const v = kid(c, "srgbClr")?.getAttribute("val") ?? kid(c, "sysClr")?.getAttribute("lastClr");
          if (v) t.set(c.localName, `#${v}`);
        }
      }
      const map = master ? descendants(master.doc.documentElement as unknown as El, "clrMap")[0] : undefined;
      if (map) for (const k of ["bg1", "tx1", "bg2", "tx2"]) alias[k] = map.getAttribute(k) ?? alias[k]!;
      cached = { theme: t, alias };
      themeCache.set(key, cached);
    }
    theme = cached.theme;
    schemeAlias = cached.alias;
  }

  function color(holder: El | null): string | undefined {
    const fill = kid(holder, "solidFill");
    if (!fill) return undefined;
    const srgb = kid(fill, "srgbClr");
    if (srgb) return `#${srgb.getAttribute("val")}`;
    const sc = kid(fill, "schemeClr");
    if (sc) {
      const v = sc.getAttribute("val") ?? "";
      return theme.get(schemeAlias[v] ?? v);
    }
    const sys = kid(fill, "sysClr");
    if (sys) return `#${sys.getAttribute("lastClr")}`;
    return undefined;
  }

  // Default text style from master per placeholder family.
  function masterDefaults(master: Part | null, family: "title" | "body" | "other"): { size?: number; color?: string } {
    if (!master) return {};
    const txStyles = descendants(master.doc.documentElement as unknown as El, "txStyles")[0];
    const style = kid(txStyles ?? null, family === "title" ? "titleStyle" : family === "body" ? "bodyStyle" : "otherStyle");
    const lvl = kid(style, "lvl1pPr");
    const def = kid(lvl, "defRPr");
    const size = def?.getAttribute("sz");
    return { size: size ? Number(size) / 100 : undefined, color: color(def) };
  }

  /** lvl1 default run properties from a shape's own list style. */
  function lstDefaults(txBody: El | null): { size?: number; color?: string } {
    const def = kid(kid(kid(txBody, "lstStyle"), "lvl1pPr"), "defRPr");
    if (!def) return {};
    const size = def.getAttribute("sz");
    return { ...(size ? { size: Number(size) / 100 } : {}), ...(color(def) ? { color: color(def) } : {}) };
  }

  function placeholderKey(sp: El): { type: string; idx: string } | null {
    const nv = kid(sp, "nvSpPr") ?? kid(sp, "nvPicPr");
    const ph = path1(nv, "nvPr", "ph");
    if (!ph) return null;
    return { type: ph.getAttribute("type") ?? "body", idx: ph.getAttribute("idx") ?? "" };
  }

  function findPlaceholder(pt: Part | null, key: { type: string; idx: string }): El | null {
    if (!pt) return null;
    const tree = descendants(pt.doc.documentElement as unknown as El, "spTree")[0];
    const shapes = descendants(tree ?? null, "sp");
    const norm = (t: string) => (t === "ctrTitle" ? "title" : t === "subTitle" ? "body" : t);
    let byType: El | null = null;
    for (const s of shapes) {
      const k = placeholderKey(s);
      if (!k) continue;
      if (key.idx && k.idx === key.idx) return s;
      if (!byType && norm(k.type) === norm(key.type)) byType = s;
    }
    return byType;
  }

  function bgOf(pt: Part | null): { media?: RawMedia; color?: string } | null {
    if (!pt) return null;
    const bg = descendants(pt.doc.documentElement as unknown as El, "bg")[0];
    if (!bg) return null;
    const blip = descendants(bg, "blip")[0];
    if (blip) return { media: mediaRef(pt, rid(blip, "embed")) };
    const c = color(kid(bg, "bgPr"));
    return c ? { color: c } : null;
  }

  function paragraphsOf(txBody: El | null, defaults: { size?: number; color?: string }): { paras: Paragraph[]; lines: string[] } {
    const paras: Paragraph[] = [];
    const lines: string[] = [];
    for (const p of kids(txBody, "p")) {
      const algn = kid(p, "pPr")?.getAttribute("algn") as Paragraph["align"] | null;
      const runs: TextRun[] = [];
      let line = "";
      for (const r of kids(p)) {
        if (r.localName === "r" || r.localName === "fld") {
          const t = kid(r, "t")?.textContent ?? "";
          const rPr = kid(r, "rPr");
          const sz = rPr?.getAttribute("sz");
          runs.push({
            text: t,
            sizePt: sz ? Number(sz) / 100 : defaults.size,
            bold: rPr?.getAttribute("b") === "1" || undefined,
            italic: rPr?.getAttribute("i") === "1" || undefined,
            color: color(rPr) ?? defaults.color,
          });
          line += t;
        } else if (r.localName === "br") {
          runs.push({ text: "\n" });
          lines.push(line);
          line = "";
        }
      }
      lines.push(line);
      paras.push({ ...(algn ? { align: algn } : {}), runs });
    }
    return { paras, lines: lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean) };
  }

  const presRoot = root;
  const slideIds = kids(kid(presRoot, "sldIdLst"), "sldId");
  const slides: RawSlide[] = [];

  slideIds.forEach((sid, i) => {
    const rel = pres.rels.get(rid(sid, "id") ?? "");
    if (!rel) return;
    const sl = part(rel.target);
    if (!sl) return;
    const layoutRel = [...sl.rels.values()].find((r) => r.type === "slideLayout");
    const layout = layoutRel ? part(layoutRel.target) : null;
    const masterRel = layout ? [...layout.rels.values()].find((r) => r.type === "slideMaster") : undefined;
    const master = masterRel ? part(masterRel.target) : null;

    useMaster(master);
    const bg = bgOf(sl) ?? bgOf(layout) ?? bgOf(master);
    const elements: RawElement[] = [];
    const lines: string[] = [];
    let pictures = 0;
    let videos = 0;
    let audios = 0;

    const toFrac = (x: Xfrm) => ({
      x: x.x / slideW,
      y: x.y / slideH,
      w: x.w / slideW,
      h: x.h / slideH,
      ...(x.rot ? { rot: x.rot } : {}),
    });

    function shapeXfrm(sp: El, spPrName: string): Xfrm | null {
      const own = readXfrm(kid(kid(sp, spPrName), "xfrm"));
      if (own) return own;
      const key = placeholderKey(sp);
      if (!key) return null;
      for (const src of [layout, master]) {
        const ph = findPlaceholder(src, key);
        const x = ph ? readXfrm(kid(kid(ph, "spPr"), "xfrm")) : null;
        if (x) return x;
      }
      return null;
    }

    function walk(container: El, tf: Transform): void {
      for (const el of kids(container)) {
        switch (el.localName) {
          case "AlternateContent": {
            const choice = kid(el, "Choice");
            const fallback = kid(el, "Fallback");
            walk(choice && kids(choice).length ? choice : (fallback ?? el), tf);
            break;
          }
          case "grpSp": {
            const g = kid(kid(el, "grpSpPr"), "xfrm");
            const off = readXfrm(g);
            const chOff = kid(g, "chOff");
            const chExt = kid(g, "chExt");
            if (off && chOff && chExt) {
              const cx = Number(chOff.getAttribute("x"));
              const cy = Number(chOff.getAttribute("y"));
              const cw = Number(chExt.getAttribute("cx")) || 1;
              const ch = Number(chExt.getAttribute("cy")) || 1;
              const sx = off.w / cw;
              const sy = off.h / ch;
              walk(el, (x) =>
                tf({ ...x, x: off.x + (x.x - cx) * sx, y: off.y + (x.y - cy) * sy, w: x.w * sx, h: x.h * sy }),
              );
            } else walk(el, tf);
            break;
          }
          case "sp": {
            const key = placeholderKey(el);
            const family = key ? (/title/i.test(key.type) ? "title" : "body") : "other";
            const layoutPh = key ? (findPlaceholder(layout, key) ?? null) : null;
            const masterPh = key ? (findPlaceholder(master, key) ?? null) : null;
            const defaults = {
              ...masterDefaults(master, family),
              ...lstDefaults(kid(masterPh, "txBody")),
              ...lstDefaults(kid(layoutPh, "txBody")),
              ...lstDefaults(kid(el, "txBody")),
            };
            const { paras, lines: ls } = paragraphsOf(kid(el, "txBody"), defaults);
            const x = shapeXfrm(el, "spPr");
            const fill = color(kid(el, "spPr"));
            const blipFill = kid(kid(el, "spPr"), "blipFill");
            if (ls.length) lines.push(...ls);
            if (!x) break;
            if (blipFill) {
              const m = mediaRef(sl!, rid(descendants(blipFill, "blip")[0] ?? null, "embed"));
              if (m) {
                pictures++;
                elements.push({ kind: "image", ...toFrac(tf(x)), media: m });
              }
            }
            if (ls.length || fill) {
              const anchor = kid(kid(el, "txBody"), "bodyPr")?.getAttribute("anchor") as RawElement["anchor"] | null;
              elements.push({
                kind: "text",
                ...toFrac(tf(x)),
                ...(fill ? { fill } : {}),
                ...(anchor ? { anchor } : {}),
                paragraphs: ls.length ? paras : [],
              });
            }
            break;
          }
          case "pic": {
            const x = shapeXfrm(el, "spPr");
            const nvPr = path1(el, "nvPicPr", "nvPr");
            const blip = descendants(kid(el, "blipFill"), "blip")[0] ?? null;
            const poster = mediaRef(sl!, rid(blip, "embed"));
            const videoFile = kid(nvPr, "videoFile");
            const audioFile = kid(nvPr, "audioFile");
            const p14media = descendants(nvPr, "media")[0] ?? null;
            const frac = x ? toFrac(tf(x)) : { x: 0, y: 0, w: 1, h: 1 };
            if (videoFile || audioFile) {
              const embedded = mediaRef(sl!, rid(p14media, "embed"));
              const linked = mediaRef(sl!, rid(videoFile ?? audioFile, "link"));
              const media = embedded?.zipPath ? embedded : (linked ?? embedded);
              if (videoFile) videos++;
              else audios++;
              elements.push({ kind: videoFile ? "video" : "audio", ...frac, ...(media ? { media } : {}), ...(poster ? { poster } : {}) });
            } else if (poster) {
              pictures++;
              elements.push({ kind: "image", ...frac, media: poster });
            }
            break;
          }
          case "cxnSp": {
            const x = shapeXfrm(el, "spPr");
            if (x) elements.push({ kind: "line", ...toFrac(tf(x)), fill: color(kid(kid(el, "spPr"), "ln")) ?? theme.get(schemeAlias.tx1 ?? "dk1") ?? "#888888" });
            break;
          }
          case "graphicFrame": {
            const x = readXfrm(kid(el, "xfrm"));
            const rows: string[] = [];
            for (const tr of descendants(el, "tr")) {
              rows.push(descendants(tr, "tc").map((tc) => paragraphsOf(kid(tc, "txBody"), {}).lines.join(" ")).join(" | "));
            }
            if (rows.length) {
              lines.push(...rows);
              if (x)
                elements.push({
                  kind: "text",
                  ...toFrac(tf(x)),
                  paragraphs: rows.map((r) => ({ runs: [{ text: r, sizePt: 18, color: "#ffffff" }] })),
                });
            }
            break;
          }
          default:
            break;
        }
      }
    }

    const tree = descendants(sl.doc.documentElement as unknown as El, "spTree")[0];
    if (tree) walk(tree, identity);

    const cleanLines = lines.map((l) => l.trim()).filter(Boolean);
    slides.push({
      index: i + 1,
      file: displayName,
      lines: cleanLines,
      text: cleanLines.join("\n"),
      ...(bg?.media ? { bg: bg.media } : {}),
      ...(bg?.color ? { bgColor: bg.color } : {}),
      elements,
      hasText: cleanLines.length > 0,
      pictures,
      videos,
      audios,
    });
  });

  discountDecorations(slides);

  return {
    file: displayName,
    aspect: slideW / slideH,
    slides,
    readMedia: (p) => zip[p] ?? null,
  };
}
