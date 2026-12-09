import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { EditionFull, RoomState } from "../../shared/types";
import { sectionStyle, tint } from "../lib/sectionStyle";

type Status = "locked" | "open" | "idle";
const STATUS: Record<Status, { text: string; dot: string }> = {
  open: { text: "otvorena", dot: "bg-moss" },
  locked: { text: "zaključana", dot: "bg-mat" },
  idle: { text: "nije počela", dot: "bg-chalk/30" },
};

/**
 * Section switcher for the scoring panel: sections grouped by half, each in its own colour and
 * icon, with the submission status and the number of answers still waiting for a decision.
 */
export function SectionPicker({
  ed,
  state,
  value,
  pendingOf,
  onChange,
}: {
  ed: EditionFull;
  state: RoomState;
  value: number | null;
  pendingOf: (sectionId: number) => number;
  onChange: (sectionId: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(value);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const flat = ed.rounds.flatMap((r) => r.sections);
  const current = flat.find((s) => s.id === value);
  const statusOf = (sid: number): Status => (state.windows[sid]?.locked ? "locked" : state.windows[sid]?.open ? "open" : "idle");

  useEffect(() => {
    if (!open) return;
    setActive(value);
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    requestAnimationFrame(() => list.current?.focus());
    return () => document.removeEventListener("pointerdown", away);
  }, [open, value]);

  useEffect(() => {
    if (open && active !== null) list.current?.querySelector(`[data-sid="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (sid: number) => {
    onChange(sid);
    setOpen(false);
    root.current?.querySelector("button")?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const i = flat.findIndex((s) => s.id === active);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = flat[(i + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length];
      if (n) setActive(n.id);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive((e.key === "Home" ? flat[0] : flat[flat.length - 1])?.id ?? null);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (active !== null) pick(active);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
    }
  };

  const cs = sectionStyle(current?.name);
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="flex min-w-64 items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
        style={{ background: tint(cs.color, 0.12), boxShadow: `inset 0 0 0 1.5px ${tint(cs.color, 0.55)}` }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={`Bodovanje za oblast: ${current?.name ?? "izaberite"}`}
        onClick={() => setOpen((x) => !x)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <cs.Icon className="h-5 w-5 shrink-0" style={{ color: cs.color }} aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-[11px] text-chalk-dim">{ed.rounds.find((r) => r.sections.some((s) => s.id === value))?.title ?? "Oblast"}</span>
          <span className="truncate font-sign text-lg font-bold" style={{ color: cs.color }}>
            {current?.name ?? "Izaberite oblast"}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-chalk-dim transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label="Oblasti"
          aria-activedescendant={active !== null ? `${id}-${active}` : undefined}
          onKeyDown={onKey}
          className="pop-in absolute top-full left-0 z-30 mt-2 max-h-[min(70vh,34rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-chalk/10 bg-bottle-deep p-1.5 shadow-2xl shadow-black/50 outline-none focus:outline-none focus-visible:outline-none"
        >
          {ed.rounds.map((r) => (
            <li key={r.id} role="presentation">
              <p className="m-0 px-3 pt-2.5 pb-1 text-xs font-bold text-chalk-dim">{r.title}</p>
              <ul role="presentation" className="m-0 flex list-none flex-col gap-0.5 p-0">
                {r.sections.map((s) => {
                  const st = sectionStyle(s.name);
                  const status = STATUS[statusOf(s.id)];
                  const pending = pendingOf(s.id);
                  const selected = s.id === value;
                  return (
                    <li
                      key={s.id}
                      id={`${id}-${s.id}`}
                      data-sid={s.id}
                      role="option"
                      aria-selected={selected}
                      onPointerEnter={() => setActive(s.id)}
                      onClick={() => pick(s.id)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2"
                      style={{
                        background: s.id === active ? tint(st.color, 0.16) : undefined,
                        boxShadow: selected ? `inset 3px 0 0 ${st.color}` : undefined,
                      }}
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: tint(st.color, 0.15) }}>
                        <st.Icon className="h-4 w-4" style={{ color: st.color }} aria-hidden />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col leading-tight">
                        <span className="truncate font-sign text-base font-bold" style={{ color: st.color }}>
                          {s.name}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-chalk-dim">
                          <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} aria-hidden />
                          {status.text}
                        </span>
                      </span>
                      {pending > 0 && (
                        <span className="shrink-0 rounded-full bg-brass px-2 py-0.5 text-xs font-bold text-bottle-deep" title="Odgovori bez odluke">
                          {pending}
                        </span>
                      )}
                      {selected && <Check className="h-4 w-4 shrink-0 text-chalk" aria-hidden />}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
