import type { EditionFull, QuestionFull, RoomState, SectionFull, Step } from "../../shared/types";
import { stripNumber } from "../lib/text";

export interface Lookup {
  q: Map<number, { q: QuestionFull; s: SectionFull }>;
  s: Map<number, SectionFull>;
  r: Map<number, string>;
}

export function buildLookup(ed: EditionFull): Lookup {
  const q = new Map<number, { q: QuestionFull; s: SectionFull }>();
  const s = new Map<number, SectionFull>();
  const r = new Map<number, string>();
  for (const round of ed.rounds) {
    r.set(round.id, round.title);
    for (const sec of round.sections) {
      s.set(sec.id, sec);
      for (const qq of sec.questions) q.set(qq.id, { q: qq, s: sec });
    }
  }
  return { q, s, r };
}

const short = (t: string, n = 60) => {
  const x = stripNumber(t).replace(/\s+/g, " ");
  return x.length > n ? x.slice(0, n - 1) + "…" : x;
};

export function stepLabel(step: Step, L: Lookup): string {
  switch (step.type) {
    case "lobby":
      return "Ulazak ekipa (QR i kod)";
    case "round":
      return L.r.get(step.roundId) ?? "Poluvreme";
    case "section":
      return `Oblast: ${L.s.get(step.sectionId)?.name ?? ""}`;
    case "item": {
      const x = L.q.get(step.questionId);
      if (!x) return "Pitanje";
      return x.q.kind === "info" ? `Slajd: ${short(x.q.text, 40)}` : `${x.q.number}. ${short(x.q.text, 50)}`;
    }
    case "lock":
      return `Zaključaj predaju: ${L.s.get(step.sectionId)?.name ?? ""}`;
    case "answers":
      return `Rešenja: ${L.s.get(step.sectionId)?.name ?? ""}`;
    case "reveal": {
      const x = L.q.get(step.questionId);
      return `Rešenje ${x?.q.number ?? ""}: ${x?.q.answer ?? "—"}`;
    }
    case "scores":
      return step.final ? "Konačna tabela" : step.roundId ? `Tabela posle: ${L.r.get(step.roundId) ?? ""}` : "Tabela pre produžetaka";
  }
}

/** Plain-language description of what teams will see after this step is entered. */
export function stepEffect(step: Step, L: Lookup, state: RoomState): { tv: string; phones: string } {
  switch (step.type) {
    case "lobby":
      return { tv: "QR kod, adresu za ulazak i spisak ekipa.", phones: "Potvrdu da je ekipa prijavljena." };
    case "round":
      return { tv: `Naslov „${L.r.get(step.roundId)}“ i spisak oblasti sa oznakom džokera.`, phones: "Najavu poluvremena." };
    case "section": {
      const s = L.s.get(step.sectionId);
      const locked = state.windows[step.sectionId]?.locked;
      return {
        tv: `Originalni naslovni slajd oblasti „${s?.name}“.`,
        phones: locked
          ? "Oblast je već zaključana — predaja se ne otvara ponovo."
          : `Otvara se predaja za oblast${s?.jokerAllowed ? " i izbor džokera" : ""}.${state.rules.showLetterToTeams && s?.letter ? ` Slovo ${s.letter} je vidljivo.` : ""}`,
      };
    }
    case "item": {
      const x = L.q.get(step.questionId);
      if (!x) return { tv: "", phones: "" };
      if (x.q.kind === "info") return { tv: `Slajd „${short(x.q.text, 50)}“ (primer/objašnjenje).`, phones: "Bez promene." };
      const media = x.q.playable.length ? ` Medij se pušta tek kad kliknete „Pusti“.` : "";
      return {
        tv: `Pitanje ${x.q.number}${x.q.displayMode === "slide" ? " kao originalni slajd" : ""}${x.q.layouts.length > 1 ? " sa slikom" : ""}.${media}`,
        phones: `Pitanje ${x.q.number} sa poljem za odgovor${x.q.bonusText ? " i bonusom" : ""}. Rešenje se NE šalje.`,
      };
    }
    case "lock":
      return {
        tv: "Poruku da je predaja zaključana.",
        phones: "Polja za odgovor postaju zaključana. Pouzdana poklapanja dobijaju predlog bodova.",
      };
    case "answers": {
      const s = L.s.get(step.sectionId);
      const locked = state.windows[step.sectionId]?.locked;
      return {
        tv: `Najavu „Rešenja — ${s?.name ?? ""}“.`,
        phones: `${locked ? "" : "Zaključava predaju za ovu oblast. "}Rešenja oblasti „${s?.name ?? ""}“ stižu jedno po jedno.`,
      };
    }
    case "reveal": {
      const x = L.q.get(step.questionId);
      return {
        tv: `Pitanje ${x?.q.number} i rešenje „${x?.q.answer ?? "—"}“${x?.q.bonusAnswer ? ` + bonus „${x.q.bonusAnswer}“` : ""}.`,
        phones: "Rešenje ovog pitanja i bodove ekipe ako su dodeljeni.",
      };
    }
    case "scores":
      return {
        tv: `${step.final ? "Konačnu tabelu" : "Tabelu"} sa trenutnim bodovima (snimak u trenutku klika).`,
        phones: "Tabelu i mesto ekipe.",
      };
  }
}
