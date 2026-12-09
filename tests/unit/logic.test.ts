import { describe, expect, it } from "vitest";
import { answerInitials, extractAnswer, fitsLetter, leadingNumber, normKey, similarity } from "../../server/import/text.ts";
import { inferLetter } from "../../server/import/structure.ts";
import { buildVariants, matchAnswer } from "../../server/game/matching.ts";
import { sectionTotal } from "../../server/game/scoring.ts";
import type { GameRules } from "../../shared/types.ts";

const rules: GameRules = { bonusValue: 0.5, jokerMultiplier: 2, bonusDoubledByJoker: false, jokersPerGame: 1, showLetterToTeams: false, revealMode: "end", questionSeconds: 30, autoAdvance: true };

describe("answer extraction", () => {
  it("removes the repeated question and keeps the answer", () => {
    const q = "1. KAKO KOLOKVIJALNO ZOVEMO ELEMENTE VIIIA GRUPE?";
    expect(extractAnswer(`${q}\nPLEMENITI GASOVI`, q).answer).toBe("PLEMENITI GASOVI");
  });
  it("keeps a leading bracket that belongs to the answer", () => {
    const q = "4. ZOVE SE EŽEN, A KOJE PREZIME NOSI MLADIĆ?";
    expect(extractAnswer(`${q}\n(DE) RASTINJAK`, q).answer).toBe("(DE) RASTINJAK");
  });
  it("tolerates small wording differences between decks", () => {
    const q = "2. KOJI RAT SE NAVODI KAO PRVI RAT SVETSKIH RAZMERA?";
    expect(extractAnswer("2. KOJI RAT SE NAVODI KAO PRV RAT SVETSKIH RAZMERA? SEDMOGODIŠNJI RAT", q).answer).toBe("SEDMOGODIŠNJI RAT");
  });
  it("returns everything after the number when the answer slide shares no text (emoji)", () => {
    expect(extractAnswer("1. SNAKES ON A PLANE (ZMIJE U AVIONU)", "1. 2006.").answer).toBe("SNAKES ON A PLANE (ZMIJE U AVIONU)");
  });
});

describe("matching", () => {
  it("normalises Cyrillic, diacritics and case", () => {
    expect(normKey("Племенити гасови")).toBe(normKey("plemeniti gasovi"));
    expect(normKey("Vršac")).toBe("VRSAC");
  });
  it("auto-accepts only exact variants", () => {
    const v = buildVariants("PTI BER (PETIT-BEURRE)");
    expect(matchAnswer("pti ber", "PTI BER (PETIT-BEURRE)", v, 1).level).toBe("exact");
    expect(matchAnswer("petit beurre", "PTI BER (PETIT-BEURRE)", v, 1).level).toBe("likely");
    expect(matchAnswer("pti berr", "PTI BER (PETIT-BEURRE)", v, 1).level).toBe("likely");
    expect(matchAnswer("keks", "PTI BER (PETIT-BEURRE)", v, 1).level).toBe("none");
    expect(matchAnswer("", "PTI BER", ["PTI BER"], 1).level).toBe("empty");
  });
  it("ignores English articles", () => {
    expect(matchAnswer("Star is born", "A STAR IS BORN (ZVEZDA JE ROĐENA)", buildVariants("A STAR IS BORN (ZVEZDA JE ROĐENA)"), 1).level).toBe("exact");
  });
  it("surname alone is only a suggestion", () => {
    expect(matchAnswer("Pešić", "BRANKO PEŠIĆ", ["BRANKO PEŠIĆ"], 1).level).toBe("likely");
  });
  it("multi-part answers: any order exact, partial suggested", () => {
    const v = buildVariants("VIKTORIJA, VINDHUK");
    expect(matchAnswer("Vindhuk, Viktorija", "VIKTORIJA, VINDHUK", v, 1).level).toBe("exact");
    expect(matchAnswer("Vindhuk", "VIKTORIJA, VINDHUK", v, 1)).toMatchObject({ level: "likely", base: 0.5 });
  });
  it("keeps arithmetic answers whole", () => {
    expect(buildVariants("(2 + 15) * 25 - 8 / 2")).toContain("(2 + 15) * 25 - 8 / 2");
  });
  it("splits ILI alternatives", () => {
    expect(buildVariants("VATRENI POJAS ILI VATRENI PRSTEN")).toEqual(["VATRENI POJAS", "VATRENI PRSTEN"]);
  });
});

describe("scoring", () => {
  it("joker doubles base points, bonus is added after doubling (pilot rule)", () => {
    expect(sectionTotal(7, 0.5, true, rules)).toBe(14.5);
    expect(sectionTotal(7, 0.5, false, rules)).toBe(7.5);
  });
  it("bonus doubles only when the host enables it", () => {
    expect(sectionTotal(7, 0.5, true, { ...rules, bonusDoubledByJoker: true })).toBe(15);
  });
});

describe("similarity", () => {
  it("scores identical text as 1", () => {
    expect(similarity("Ko je to", "KO JE TO")).toBe(1);
  });
});

describe("section letter (Kviz na slovo)", () => {
  it("accepts the first word, the surname and every alternative", () => {
    expect(fitsLetter("PLEMENITI GASOVI", "P")).toBe(true);
    expect(fitsLetter("BRANKO PEŠIĆ", "P")).toBe(true);
    expect(fitsLetter("VOJISLAV ILIĆ", "I")).toBe(true); // "ILI" inside ILIĆ is not the word "ili"
    expect(fitsLetter("DŽOZEF GORDON-LEVIT", "G")).toBe(true); // hyphenated surname counts by its first part
    expect(fitsLetter("A STAR IS BORN (ZVEZDA JE ROĐENA)", "S")).toBe(true); // leading article skipped
    expect(fitsLetter("džakarta", "D")).toBe(true); // lenient: a one-letter D also covers DŽ
    expect(fitsLetter("42", "S")).toBe(true); // numbers cannot be checked
  });
  it("rejects an answer that starts with another letter", () => {
    expect(fitsLetter("inertni gasovi", "P")).toBe(false);
    expect(fitsLetter("Avion", "B")).toBe(false);
    expect(fitsLetter("Njujork", "DŽ")).toBe(false);
  });
  it("treats DŽ, LJ and NJ as one letter and infers the section letter from answers", () => {
    expect(answerInitials("LJUBLJANA")).toEqual(["LJ"]);
    expect(inferLetter(["AVION", "ATINA", "ALBERT AJNŠTAJN", "1937"])).toEqual({ letter: "A", share: 1 });
    expect(inferLetter(["1937", "42"]).letter).toBeNull();
  });
});

describe("leadingNumber", () => {
  it("reads question numbers, including music slides", () => {
    expect(leadingNumber("3. KOJI GRAD")).toBe("3");
    expect(leadingNumber("PESMA BROJ 10")).toBe("10");
    expect(leadingNumber("Pjesma 4")).toBe("4");
    expect(leadingNumber("1997")).toBeNull();
    expect(leadingNumber("PESME POMOĆU SLIKA")).toBeNull();
  });
  it("extracts the artist from a music answer slide", () => {
    expect(extractAnswer("PESMA BROJ 1\nELVIS PRESLEY", "PESMA BROJ 1").answer).toBe("ELVIS PRESLEY");
  });
});
