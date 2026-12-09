import type { CSSProperties } from "react";
import { Film, ImageOff, Music } from "lucide-react";
import type { SlideElement, SlideLayout } from "../../shared/types";
import { stripDates } from "../../shared/display";

/**
 * Reconstruction of an original slide from its imported elements (positions are fractions of
 * the slide). Used as the visual trace for rebus/emoji questions and as the fallback render.
 */
export function SlideView({
  layout,
  mediaUrl,
  className = "",
  showSource = false,
}: {
  layout: SlideLayout;
  mediaUrl: (id: number) => string;
  className?: string;
  showSource?: boolean;
}) {
  const widthPt = layout.aspect > 1.5 ? 960 : 720;
  const fontSize = (pt: number | undefined) => `${((pt ?? 18) / widthPt) * 100}cqw`;
  return (
    <figure className={`slide-stage relative m-0 w-full overflow-hidden rounded-lg ${className}`} style={{ aspectRatio: String(layout.aspect) }}>
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: layout.bgColor ?? "#081c17",
          backgroundImage: layout.bgMediaId !== undefined ? `url(${mediaUrl(layout.bgMediaId)})` : undefined,
          backgroundSize: "100% 100%",
        }}
      />
      {layout.elements.map((el, i) => (
        <Element key={i} el={el} mediaUrl={mediaUrl} fontSize={fontSize} />
      ))}
      {showSource && (
        <figcaption className="absolute right-1 bottom-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-chalk-dim">
          {stripDates(layout.source.file)} · slajd {layout.source.slide}
        </figcaption>
      )}
    </figure>
  );
}

function Element({ el, mediaUrl, fontSize }: { el: SlideElement; mediaUrl: (id: number) => string; fontSize: (pt?: number) => string }) {
  const box: CSSProperties = {
    position: "absolute",
    left: `${el.x * 100}%`,
    top: `${el.y * 100}%`,
    width: `${el.w * 100}%`,
    height: `${el.h * 100}%`,
    transform: el.rot ? `rotate(${el.rot}deg)` : undefined,
  };
  switch (el.kind) {
    case "image":
      return <img src={mediaUrl(el.mediaId!)} alt="" draggable={false} style={{ ...box, objectFit: "fill" }} />;
    case "video":
      return (
        <div style={box} className="grid place-items-center bg-black/70">
          {el.posterId !== undefined && <img src={mediaUrl(el.posterId)} alt="" className="absolute inset-0 h-full w-full object-contain opacity-70" />}
          <Film className="relative h-1/4 w-1/4 text-brass" aria-label="Video" />
        </div>
      );
    case "audio":
      return (
        <div style={box} className="grid place-items-center">
          <Music className="h-full max-h-24 w-full text-brass" aria-label="Zvuk" />
        </div>
      );
    case "missing":
      return (
        <div style={box} className="grid place-items-center border-2 border-dashed border-mat bg-black/50 text-center text-mat">
          <ImageOff className="h-8 w-8" aria-hidden />
          <span className="text-xs">{el.label}</span>
        </div>
      );
    case "line":
      return <div style={{ ...box, borderLeft: `2px solid ${el.fill ?? "#fff"}`, width: el.w === 0 ? 0 : box.width }} />;
    case "text": {
      const justify = el.anchor === "ctr" ? "center" : el.anchor === "b" ? "flex-end" : "flex-start";
      return (
        <div style={{ ...box, background: el.fill, display: "flex", flexDirection: "column", justifyContent: justify, padding: "0.4cqw 0.8cqw" }}>
          {el.paragraphs?.map((p, pi) => (
            <p
              key={pi}
              className="m-0 leading-[1.08] break-words"
              style={{ textAlign: p.align === "ctr" ? "center" : p.align === "r" ? "right" : p.align === "just" ? "justify" : "left" }}
            >
              {p.runs.map((r, ri) =>
                r.text === "\n" ? (
                  <br key={ri} />
                ) : (
                  <span
                    key={ri}
                    style={{
                      fontSize: fontSize(r.sizePt),
                      fontWeight: r.bold ? 700 : 400,
                      fontStyle: r.italic ? "italic" : undefined,
                      color: r.color ?? "#ffffff",
                    }}
                  >
                    {r.text}
                  </span>
                ),
              )}
            </p>
          ))}
        </div>
      );
    }
  }
}
