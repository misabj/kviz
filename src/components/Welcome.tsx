import type { ReactNode } from "react";

/**
 * Entry screens for players (room code, team name): one narrow card in the middle of the
 * screen, so phones and big monitors get the same compact form instead of full-width fields.
 */
export function WelcomeCard({ eyebrow, title, children, footer }: { eyebrow?: ReactNode; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="board flex min-h-full flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="m-0 text-center font-sign text-3xl font-black tracking-wide"><span className="sunset-text inline-block">To je samo igra</span></p>
        <div className="pop-in mt-4 rounded-3xl bg-walnut/85 p-6 shadow-2xl shadow-black/40 ring-1 ring-chalk/10 sm:p-7">
          {eyebrow}
          <h1 className="m-0 font-sign text-4xl font-black leading-none">{title}</h1>
          {children}
        </div>
        {footer && <div className="mt-5 text-center text-sm text-chalk-dim">{footer}</div>}
      </div>
    </div>
  );
}

/** The room code as a beer mat, the same disc used for question numbers. */
export function RoomCoaster({ code, subtitle }: { code: string; subtitle?: string }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <span className="coaster shrink-0 text-xl tracking-wider" style={{ width: "4.5rem", height: "4.5rem" }} aria-hidden>
        {code}
      </span>
      <div className="min-w-0 leading-tight">
        <p className="m-0 text-sm text-chalk-dim">Soba <b className="text-brass">{code}</b></p>
        {subtitle && <p className="m-0 truncate font-bold">{subtitle}</p>}
      </div>
    </div>
  );
}
