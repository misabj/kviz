import { useCallback, useEffect, useState } from "react";
import { ChevronRight, CircleCheck, FolderInput, Loader2, Play, RefreshCw, SearchCheck, TriangleAlert, Users, X } from "lucide-react";
import type { EditionSummary } from "../../shared/types";
import { api } from "../lib/api";
import { reconnectSocket } from "../lib/socket";
import { HostHeader } from "./HostApp";
import { askConfirm } from "../components/Dialog";
import { Coaster } from "../components/Stage";

interface Folder {
  name: string;
  label: string;
  kvizNaSlovo: boolean;
  pptx: number;
  imported: number | null;
}
interface RoomRow {
  code: string;
  editionId: number;
  editionTitle: string;
  createdAt: string;
  teams: number;
}
interface ImportResult {
  title: string;
  created: boolean;
  questions: number;
  reviewPairs: number;
  issues: number;
  editionId: number;
}

export function Dashboard({ navigate, onLogout }: { navigate: (to: string) => void; onLogout: () => void }) {
  const [archive, setArchive] = useState<{ dir: string; folders: Folder[] } | null>(null);
  const [editions, setEditions] = useState<EditionSummary[]>([]);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    const [a, e, r] = await Promise.all([
      api<{ dir: string; folders: Folder[] }>("/archive"),
      api<EditionSummary[]>("/editions"),
      api<RoomRow[]>("/rooms"),
    ]);
    setArchive(a);
    setEditions(e);
    setRooms(r);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function runImport(folder: string) {
    setBusy(folder);
    setMessage(null);
    try {
      const r = await api<ImportResult>("/editions/import", { folder });
      setMessage({
        ok: true,
        text: `${r.created ? "Uvezeno" : "Ponovo uvezeno"}: ${r.title} — ${r.questions} pitanja, ${r.reviewPairs} parova za proveru, ${r.issues} stavki u pregledu.`,
      });
      await load();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const folders = archive?.folders.filter((f) => showAll || f.kvizNaSlovo) ?? [];

  return (
    <div className="board min-h-full">
      <HostHeader title="Početna" hideTitle navigate={navigate}>
        <button
          className="btn btn-ghost"
          onClick={async () => {
            await api("/host/logout", {});
            reconnectSocket();
            onLogout();
          }}
        >
          Odjavi se
        </button>
      </HostHeader>
      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 py-6 sm:px-5 lg:grid-cols-[1.1fr_1fr] [&>section]:min-w-0">
        {rooms.length > 0 && (
          <section aria-labelledby="rooms-title" className="lg:col-span-2">
            <h2 id="rooms-title" className="m-0 flex items-baseline gap-3 font-sign text-3xl font-black">
              Otvorene sobe <span className="hidden font-body text-sm font-normal text-chalk-dim sm:inline">nastavite igru gde ste stali</span>
            </h2>
            <ul className="mt-3 grid gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {rooms.map((r) => (
                <li key={r.code} className="flex min-w-0 list-none items-center gap-3 rounded-xl border border-chalk/10 bg-felt/50 px-3 py-2.5 shadow-md shadow-black/15 transition-colors hover:bg-felt/70">
                  <span className="w-18 shrink-0 rounded-lg border border-dashed border-brass/50 bg-bottle-deep/50 py-1 text-center font-sign text-xl leading-none font-black tracking-wider text-brass">
                    {r.code}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">
                      {r.editionTitle.split(" · ").pop()}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap text-chalk-dim">
                      <Users className={`h-3.5 w-3.5 ${r.teams ? "text-moss" : ""}`} aria-hidden />
                      <span className="truncate">{r.teams ? `${r.teams} ${plural(r.teams, "ekipa", "ekipe", "ekipa")}` : "bez ekipa"}</span>
                    </span>
                  </span>
                  <button className="btn btn-brass shrink-0 px-3" onClick={() => navigate(`/host/soba/${r.code}`)}>
                    Nastavi <ChevronRight className="hidden h-4 w-4 sm:block" aria-hidden />
                  </button>
                  <button
                    className="btn btn-ghost shrink-0 px-2.5"
                    aria-label={`Zatvori sobu ${r.code}`}
                    title="Zatvori sobu"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: `Zatvoriti sobu ${r.code}?`,
                        body: "Ekipe više neće moći da predaju odgovore, a telefoni i TV dobijaju poruku da je soba zatvorena.",
                        confirmLabel: "Zatvori sobu",
                        tone: "danger",
                      });
                      if (!ok) return;
                      await api(`/rooms/${r.code}/close`, {});
                      void load();
                    }}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h2 className="m-0 font-sign text-3xl font-black">Uvezena izdanja</h2>
          {editions.length === 0 && <p className="text-chalk-dim">Još nema uvezenih izdanja. Uvezite pilot iz arhive desno.</p>}
          <div className="mt-3 flex flex-col gap-4">
            {groupBySeries(editions).map(([series, list]) => (
              <EditionGroup
                key={series}
                series={series}
                editions={list}
                onReview={(id) => navigate(`/host/izdanje/${id}`)}
                onOpen={async (id) => {
                  const r = await api<{ code: string }>("/rooms", { editionId: id });
                  navigate(`/host/soba/${r.code}`);
                }}
              />
            ))}
          </div>

        </section>

        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="m-0 font-sign text-3xl font-black">Arhiva</h2>
            <label className="flex items-center gap-2 text-sm text-chalk-dim">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Prikaži sve serije
            </label>
          </div>
          {archive && !archive.dir && <p className="m-0 mt-1 text-sm text-mat">ARCHIVE_DIR nije podešen u .env</p>}
          {message && (
            <p role="status" className={`mt-3 rounded-lg px-3 py-2 ${message.ok ? "bg-felt" : "bg-mat"}`}>
              {message.text}
            </p>
          )}
          <ul className="mt-3 divide-y divide-chalk/10 overflow-hidden rounded-2xl border border-chalk/10 bg-felt/30 p-0">
            {folders.map((f) => (
              <li key={f.name} className="flex list-none items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-chalk/5 sm:px-4">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{f.label}</span>
                  <span className="flex flex-wrap items-center gap-x-2 text-xs text-chalk-dim">
                    {f.pptx} PPTX
                    {f.imported && (
                      <span className="inline-flex items-center gap-1 text-moss">
                        <CircleCheck className="h-3.5 w-3.5" aria-hidden /> uvezeno
                      </span>
                    )}
                    {!f.kvizNaSlovo && <span>druga serija (uvoz nije proveren)</span>}
                  </span>
                </span>
                <button className="btn btn-ghost shrink-0 px-3 text-sm" disabled={busy !== null || f.pptx === 0} onClick={() => runImport(f.name)}>
                  {busy === f.name ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : f.imported ? <RefreshCw className="h-4 w-4" aria-hidden /> : <FolderInput className="h-4 w-4" aria-hidden />}
                  {f.imported ? "Uvezi ponovo" : "Uvezi"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}

interface EditionView {
  e: EditionSummary;
  badge: string | null;
  heading: string;
}

/** Series shown first on the dashboard, in this order (lowercase). */
const SERIES_ORDER = ["kviz na slovo"];

/** Editions grouped by series (dates stripped), newest number first inside a group. */
function groupBySeries(editions: EditionSummary[]): [string, EditionView[]][] {
  const groups = new Map<string, EditionView[]>();
  for (const e of editions) {
    // The server sends "Serija · 90. kviz" / "Serija · izdanje 5" when a series has several editions.
    const [series = e.title, part] = e.title.split(" · ");
    const badge = e.number ?? part?.match(/\d+/)?.[0] ?? null;
    const heading = part ? part.charAt(0).toUpperCase() + part.slice(1) : e.number ? `${e.number}. kviz` : series;
    const list = groups.get(series) ?? [];
    list.push({ e, badge, heading });
    groups.set(series, list);
  }
  for (const list of groups.values()) list.sort((x, y) => Number(y.badge ?? -1) - Number(x.badge ?? -1));
  // Series listed here come first, in this order; the rest keep the server's order.
  const rank = (series: string) => {
    const i = SERIES_ORDER.indexOf(series.toLowerCase());
    return i === -1 ? SERIES_ORDER.length : i;
  };
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

function EditionGroup({
  series,
  editions,
  onReview,
  onOpen,
}: {
  series: string;
  editions: EditionView[];
  onReview: (id: number) => void;
  onOpen: (id: number) => Promise<void>;
}) {
  return (
    <section aria-label={series} className="overflow-hidden rounded-2xl border border-chalk/10 bg-felt/50 shadow-lg shadow-black/15">
      <header className="flex items-baseline justify-between gap-3 border-b border-chalk/10 bg-bottle-deep/40 px-4 py-2.5">
        <h3 className="m-0 truncate text-base font-bold">{series}</h3>
        <span className="shrink-0 text-sm text-chalk-dim">
          {editions.length} {plural(editions.length, "izdanje", "izdanja", "izdanja")}
        </span>
      </header>
      <ul className="m-0 divide-y divide-chalk/10 p-0">
        {editions.map((v) => (
          <EditionRow key={v.e.id} v={v} onReview={() => onReview(v.e.id)} onOpen={() => onOpen(v.e.id)} />
        ))}
      </ul>
    </section>
  );
}

/** One edition on one line: number, name, facts and status, then the two actions. */
function EditionRow({ v, onReview, onOpen }: { v: EditionView; onReview: () => void; onOpen: () => Promise<void> }) {
  const { e, badge, heading } = v;
  const [busy, setBusy] = useState(false);
  const pending = e.reviewPairs + e.openIssues;
  const imported = new Date(e.importedAt);
  return (
    <li className="flex list-none items-center gap-3 px-3 py-2.5 transition-colors hover:bg-chalk/5 sm:px-4">
      {badge ? (
        <Coaster size="2.75rem">{badge}</Coaster>
      ) : (
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-dashed border-chalk/25 font-sign text-xl text-chalk-dim" aria-hidden>
          ?
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h4 className="m-0 truncate font-sign text-xl leading-tight font-black">{heading}</h4>
        <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs whitespace-nowrap text-chalk-dim">
          <span>{e.questionCount} pitanja</span>
          <span className="hidden sm:inline" title={`Uvezeno ${e.importCount}× · poslednji put ${imported.toLocaleString("sr-Latn")}`}>
            {imported.toLocaleDateString("sr-Latn")}
          </span>
          {pending > 0 ? (
            <span
              className="inline-flex items-center gap-1 text-brass"
              title={`Za ručnu proveru: ${e.reviewPairs} ${plural(e.reviewPairs, "par", "para", "parova")}, ${e.openIssues} ${plural(e.openIssues, "napomena", "napomene", "napomena")}`}
            >
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> {pending} za proveru
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-moss">
              <CircleCheck className="h-3.5 w-3.5" aria-hidden /> spremno
            </span>
          )}
        </p>
      </div>
      <button className="btn btn-ghost shrink-0 px-2.5 sm:px-3" onClick={onReview} aria-label={`Pregled uvoza: ${heading}`} title="Pregled uvoza">
        <SearchCheck className="h-4 w-4" aria-hidden /> <span className="hidden text-sm sm:inline">Pregled</span>
      </button>
      <button
        className="btn btn-brass shrink-0 px-3"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onOpen();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />} Otvori
        <span className="hidden sm:inline"> sobu</span>
      </button>
    </li>
  );
}

/** Serbian count forms: 1 (21, 31…), 2–4 (22–24…), everything else (incl. 11–14). */
function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const t = n % 100;
  if (d === 1 && t !== 11) return one;
  if (d >= 2 && d <= 4 && (t < 12 || t > 14)) return few;
  return many;
}
