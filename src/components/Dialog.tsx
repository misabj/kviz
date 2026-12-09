// In-app replacement for window.confirm / window.prompt: same promise-style call, styled like the
// rest of the app. <DialogHost /> is mounted once at the root; ask() opens it from anywhere.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";

interface Request {
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel: string;
  /** "danger" for actions that delete or end something. */
  tone: "default" | "danger";
  /** Present when the dialog asks for text (prompt). */
  input?: { label: string; initial: string; maxLength?: number };
  resolve: (value: string | boolean | null) => void;
}

let current: Request | null = null;
const listeners = new Set<() => void>();
const publish = (r: Request | null) => {
  current = r;
  listeners.forEach((l) => l());
};

type Options = { title: string; body?: string; confirmLabel?: string; cancelLabel?: string; tone?: "default" | "danger" };

/** Resolves true when confirmed, false when cancelled (Esc, backdrop click or "Otkaži"). */
export function askConfirm(o: Options): Promise<boolean> {
  return new Promise((resolve) => {
    current?.resolve(current.input ? null : false);
    publish({ confirmLabel: "U redu", cancelLabel: "Otkaži", tone: "default", ...o, resolve: (v) => resolve(v === true) });
  });
}

/** Resolves the trimmed text, or null when cancelled. */
export function askText(o: Options & { label: string; initial?: string; maxLength?: number }): Promise<string | null> {
  return new Promise((resolve) => {
    current?.resolve(current.input ? null : false);
    const { label, initial = "", maxLength, ...rest } = o;
    publish({
      confirmLabel: "Sačuvaj",
      cancelLabel: "Otkaži",
      tone: "default",
      ...rest,
      input: { label, initial, maxLength },
      resolve: (v) => resolve(typeof v === "string" ? v : null),
    });
  });
}

export function DialogHost() {
  const req = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (req) {
      setText(req.input?.initial ?? "");
      if (!d.open) d.showModal();
    } else if (d.open) d.close();
  }, [req]);

  const finish = (value: string | boolean | null) => {
    if (!req) return;
    publish(null);
    req.resolve(value);
  };
  const cancel = () => finish(req?.input ? null : false);
  const value = text.trim();
  const canConfirm = !req?.input || value.length > 0;

  const Icon = req?.tone === "danger" ? AlertTriangle : HelpCircle;
  return (
    <dialog
      ref={ref}
      aria-labelledby="app-dialog-title"
      aria-describedby={req?.body ? "app-dialog-body" : undefined}
      className="app-dialog m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-chalk/10 bg-felt p-0 text-chalk shadow-2xl"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        // A click on the backdrop lands on the <dialog> element itself.
        if (e.target === e.currentTarget) cancel();
      }}
    >
      {req && (
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5 sm:p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (canConfirm) finish(req.input ? value : true);
          }}
        >
          <div className="flex items-start gap-3">
            <span
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${req.tone === "danger" ? "bg-mat/20 text-mat" : "bg-brass/15 text-brass"}`}
              aria-hidden
            >
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 pt-1">
              <h2 id="app-dialog-title" className="m-0 font-sign text-2xl leading-tight font-black">
                {req.title}
              </h2>
              {req.body && (
                <p id="app-dialog-body" className="m-0 mt-1.5 text-sm leading-relaxed text-chalk-dim">
                  {req.body}
                </p>
              )}
            </div>
          </div>
          {req.input && (
            <label className="flex flex-col gap-1.5 text-sm text-chalk-dim">
              {req.input.label}
              <input
                className="field"
                value={text}
                maxLength={req.input.maxLength}
                onChange={(e) => setText(e.target.value)}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
              />
            </label>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn btn-ghost" onClick={cancel} autoFocus={!req.input && req.tone === "danger"}>
              {req.cancelLabel}
            </button>
            <button
              type="submit"
              className={`btn ${req.tone === "danger" ? "btn-mat" : "btn-brass"}`}
              disabled={!canConfirm}
              autoFocus={!req.input && req.tone !== "danger"}
            >
              {req.confirmLabel}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
