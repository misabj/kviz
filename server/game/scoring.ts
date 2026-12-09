// Pure scoring: base points, bonus points and jokers are stored separately and combined here.
import type { EditionFull, GameRules, ScoreRow, ScoreboardSnapshot } from "../../shared/types.ts";

export interface ScoreInput {
  teamId: number;
  questionId: number;
  base: number | null;
  bonus: number | null;
}

export interface SectionScore {
  base: number;
  bonus: number;
  joker: boolean;
  total: number;
}

/** Section total = base × (joker multiplier) + bonus (bonus doubled only if the rule says so). */
export function sectionTotal(base: number, bonus: number, joker: boolean, rules: GameRules): number {
  const mult = joker ? rules.jokerMultiplier : 1;
  return base * mult + bonus * (joker && rules.bonusDoubledByJoker ? mult : 1);
}

export function computeStandings(
  ed: EditionFull,
  teams: { id: number; name: string }[],
  scores: ScoreInput[],
  jokers: { teamId: number; sectionId: number }[],
  rules: GameRules,
  label: string,
  useTiebreak: boolean,
): ScoreboardSnapshot {
  const qSection = new Map<number, number>();
  for (const r of ed.rounds) for (const s of r.sections) for (const q of s.questions) qSection.set(q.id, s.id);
  const jokerSet = new Set(jokers.map((j) => `${j.teamId}:${j.sectionId}`));
  const agg = new Map<string, { base: number; bonus: number }>();
  for (const sc of scores) {
    const sid = qSection.get(sc.questionId);
    if (sid === undefined) continue;
    const k = `${sc.teamId}:${sid}`;
    const cur = agg.get(k) ?? { base: 0, bonus: 0 };
    cur.base += sc.base ?? 0;
    cur.bonus += sc.bonus ?? 0;
    agg.set(k, cur);
  }
  const sectionName = new Map<number, string>();
  for (const r of ed.rounds) for (const s of r.sections) sectionName.set(s.id, s.name);
  const regular = ed.rounds.filter((r) => r.kind !== "tiebreak");
  const tiebreak = ed.rounds.find((r) => r.kind === "tiebreak");
  const rows: ScoreRow[] = teams.map((t) => {
    const roundsMap: Record<string, number> = {};
    let total = 0;
    for (const r of regular) {
      let rt = 0;
      for (const s of r.sections) {
        const a = agg.get(`${t.id}:${s.id}`) ?? { base: 0, bonus: 0 };
        rt += sectionTotal(a.base, a.bonus, jokerSet.has(`${t.id}:${s.id}`), rules);
      }
      roundsMap[r.key] = round2(rt);
      total += rt;
    }
    let tb = 0;
    if (tiebreak) for (const s of tiebreak.sections) {
      const a = agg.get(`${t.id}:${s.id}`) ?? { base: 0, bonus: 0 };
      tb += a.base + a.bonus;
    }
    const used = jokers.filter((j) => j.teamId === t.id).map((j) => sectionName.get(j.sectionId) ?? "");
    return { teamId: t.id, name: t.name, rounds: roundsMap, total: round2(total), tiebreak: round2(tb), rank: 0, jokers: used };
  });
  rows.sort((a, b) => b.total - a.total || (useTiebreak ? b.tiebreak - a.tiebreak : 0) || a.name.localeCompare(b.name, "sr"));
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.total === r.total && (!useTiebreak || prev.tiebreak === r.tiebreak) ? prev.rank : i + 1;
  });
  return {
    label,
    publishedAt: Date.now(),
    rows,
    roundTitles: regular.map((r) => ({ key: r.key, title: r.title })),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
