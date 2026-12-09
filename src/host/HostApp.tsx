import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "../lib/api";
import { Landing } from "../components/Landing";
import { Dashboard } from "./Dashboard";
import { Review } from "./Review";
import { Control } from "./Control";

export function HostApp({ path, navigate }: { path: string; navigate: (to: string) => void }) {
  const [host, setHost] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ host: boolean }>("/host/me").then((r) => setHost(r.host), () => setHost(false));
  }, []);
  if (host === null) return <div className="board grid h-full place-items-center"><Loader2 className="animate-spin" aria-label="Učitavanje" /></div>;
  if (!host) return <Landing navigate={navigate} hostFocus onHostLogin={() => setHost(true)} />;

  const edition = /^\/host\/izdanje\/(\d+)/.exec(path);
  const room = /^\/host\/soba\/([A-Z]{4})/i.exec(path);
  if (edition) return <Review id={Number(edition[1])} navigate={navigate} />;
  if (room) return <Control code={room[1]!.toUpperCase()} navigate={navigate} />;
  return <Dashboard navigate={navigate} onLogout={() => setHost(false)} />;
}

export function HostHeader({
  title,
  hideTitle,
  children,
  navigate,
}: {
  title: string;
  /** Keep the page title for screen readers only (the home page needs no visible label). */
  hideTitle?: boolean;
  children?: React.ReactNode;
  navigate: (to: string) => void;
}) {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-chalk/10 bg-bottle-deep/95 px-3 py-2 backdrop-blur sm:gap-3 sm:px-5 sm:py-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
        <button className="sunset-text shrink-0 font-sign text-xl font-black whitespace-nowrap sm:text-2xl" onClick={() => navigate("/host")}>
          To je samo igra
        </button>
        <h1 className={hideTitle ? "sr-only" : "m-0 min-w-0 truncate text-sm font-bold sm:text-lg"}>{title}</h1>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">{children}</div>
    </header>
  );
}
