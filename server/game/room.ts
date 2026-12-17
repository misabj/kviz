// Room engine: game flow, submissions, jokers, scoring and per-role views.
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  EditionFull,
  SectionFull,
  GameRules,
  HostView,
  MediaCommand,
  PublicQuestion,
  PublicView,
  QuestionFull,
  RevealMode,
  RoomState,
  ScoreboardSnapshot,
  SectionWindow,
  Step,
  Suggestion,
  TeamAnswer,
  TeamView,
} from "../../shared/types.ts";
import { config, publicBase } from "../config.ts";
import { json, nowIso, tx } from "../db/db.ts";
import { fitsLetter, normKey } from "../import/text.ts";
import { allQuestions, findQuestion, findSection, loadEdition, ruleValue } from "./edition.ts";
import { matchAnswer } from "./matching.ts";
import { computeStandings } from "./scoring.ts";

export class GameError extends Error {}

interface Room {
  id: number;
  code: string;
  editionId: number;
  state: RoomState;
}

const rooms = new Map<string, Room>();
const timers = new Map<string, NodeJS.Timeout>();
let notify: (code: string) => void = () => {};
let database: DatabaseSync;

export function initRooms(db: DatabaseSync, onChange: (code: string) => void): void {
  database = db;
  notify = onChange;
  rooms.clear();
  housekeeping();
  setInterval(housekeeping, 60 * 60 * 1000).unref();
  // Resume timers of open rooms after a server restart.
  for (const r of db.prepare("SELECT code FROM rooms WHERE status='open'").all() as { code: string }[]) {
    const room = getRoom(r.code);
    if (room?.state.timer && room.state.timer.pausedLeftMs == null) scheduleTimer(room);
  }
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function joinUrl(code: string): string {
  return `${publicBase()}/p/${code}`;
}
export function screenUrl(code: string): string {
  return `${publicBase()}/tv/${code}`;
}

function edition(room: Room): EditionFull {
  const ed = loadEdition(database, room.editionId);
  if (!ed) throw new GameError("Izdanje više ne postoji.");
  return ed;
}

export function defaultRules(ed: EditionFull): GameRules {
  return {
    bonusValue: ruleValue(ed, "bonusValue", 0.5),
    jokerMultiplier: ruleValue(ed, "jokerMultiplier", 2),
    bonusDoubledByJoker: ruleValue(ed, "bonusDoubledByJoker", false),
    jokersPerGame: ruleValue(ed, "jokersPerGame", 1),
    questionSeconds: ruleValue(ed, "questionSeconds", 30),
    autoAdvance: ruleValue(ed, "autoAdvance", true),
    showLetterToTeams: ruleValue(ed, "showLetterToTeams", false),
    revealMode: ruleValue<RevealMode>(ed, "revealMode", "end"),
  };
}

function newCode(): string {
  const alphabet = "ABCDEFGHJKLMNPRSTUVZ";
  for (;;) {
    let c = "";
    for (let i = 0; i < 4; i++) c += alphabet[crypto.randomInt(alphabet.length)];
    if (!database.prepare("SELECT 1 FROM rooms WHERE code=?").get(c)) return c;
  }
}

function freshState(ed: EditionFull, rules?: GameRules): RoomState {
  return {
    stepIndex: 0,
    view: { type: "lobby" },
    shown: [],
    revealed: [],
    windows: {},
    tiebreakActive: false,
    tiebreakTeams: [],
    media: null,
    timer: null,
    scoreboard: null,
    rules: rules ?? defaultRules(ed),
  };
}

export function createRoom(editionId: number): string {
  const ed = loadEdition(database, editionId);
  if (!ed) throw new GameError("Izdanje ne postoji.");
  const state = freshState(ed);
  const code = newCode();
  database.prepare("INSERT INTO rooms (code, edition_id, created_at, state_json) VALUES (?,?,?,?)").run(code, editionId, nowIso(), JSON.stringify(state));
  return code;
}

export function listRooms(): { code: string; editionId: number; editionTitle: string; createdAt: string; teams: number }[] {
  return (
    database
      .prepare(
        `SELECT r.code, r.edition_id, r.created_at, (SELECT COUNT(*) FROM teams t WHERE t.room_id=r.id) AS teams
         FROM rooms r JOIN editions e ON e.id=r.edition_id WHERE r.status='open' ORDER BY r.created_at DESC`,
      )
      .all() as { code: string; edition_id: number; created_at: string; teams: number }[]
  ).map((r) => ({ code: r.code, editionId: r.edition_id, editionTitle: loadEdition(database, r.edition_id)?.title ?? "", createdAt: r.created_at, teams: Number(r.teams) }));
}

export function closeRoom(code: string): void {
  const room = rooms.get(code);
  if (room) clearTimer(room);
  database.prepare("UPDATE rooms SET status='closed' WHERE code=?").run(code);
  rooms.delete(code);
  notify(code); // phones and TV switch to "Soba je zatvorena"
}

/** A game night is over after this long: old rooms are closed so nobody walks back into a finished game. */
const ROOM_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function closeStaleRooms(): void {
  const cutoff = new Date(Date.now() - ROOM_MAX_AGE_MS).toISOString();
  for (const r of database.prepare("SELECT code FROM rooms WHERE status='open' AND created_at < ?").all(cutoff) as { code: string }[]) closeRoom(r.code);
}

/** Played games are kept this long (see the privacy policy, public/privatnost.html), then deleted. */
export const ROOM_KEEP_DAYS = 30;

/**
 * Deletes closed rooms older than ROOM_KEEP_DAYS together with their teams, answers, scores,
 * jokers and score log (ON DELETE CASCADE). Returns the number of rooms deleted.
 */
export function purgeOldRooms(now = Date.now()): number {
  const cutoff = new Date(now - ROOM_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  return Number(database.prepare("DELETE FROM rooms WHERE status='closed' AND created_at < ?").run(cutoff).changes);
}

function housekeeping(): void {
  closeStaleRooms();
  const n = purgeOldRooms();
  if (n) console.log(`Obrisano starih soba (starijih od ${ROOM_KEEP_DAYS} dana): ${n}`);
}

/** Starts the same room over: answers, scores and jokers are cleared, teams stay joined, rules are kept. */
function newGame(room: Room): void {
  clearTimer(room);
  for (const t of ["answers", "scores", "jokers", "score_log"]) database.prepare(`DELETE FROM ${t} WHERE room_id=?`).run(room.id);
  room.state = freshState(edition(room), room.state.rules);
}

export function getRoom(code: string): Room | null {
  const up = code.toUpperCase();
  const cached = rooms.get(up);
  if (cached) return cached;
  const r = database.prepare("SELECT id, code, edition_id, state_json FROM rooms WHERE code=? AND status='open'").get(up) as
    | { id: number; code: string; edition_id: number; state_json: string }
    | undefined;
  if (!r) return null;
  const room: Room = { id: r.id, code: r.code, editionId: r.edition_id, state: json<RoomState>(r.state_json, null as unknown as RoomState) };
  // Rooms saved before the per-game joker rule carry the old per-half key.
  const legacy = room.state.rules as GameRules & { jokersPerRound?: number };
  if (typeof legacy.jokersPerGame !== "number") legacy.jokersPerGame = 1;
  if (typeof legacy.questionSeconds !== "number") legacy.questionSeconds = 30;
  if (typeof legacy.autoAdvance !== "boolean") legacy.autoAdvance = true;
  delete legacy.jokersPerRound;
  // Rooms started before the setting existed keep their flow (answers after each section).
  if (!legacy.revealMode) legacy.revealMode = "section";
  rooms.set(up, room);
  return room;
}

function mustRoom(code: string): Room {
  const room = getRoom(code);
  if (!room) throw new GameError("Soba ne postoji ili je zatvorena.");
  return room;
}

function save(room: Room): void {
  database.prepare("UPDATE rooms SET state_json=? WHERE id=?").run(JSON.stringify(room.state), room.id);
  notify(room.code);
}

// ---------- Flow ----------

export function buildSteps(ed: EditionFull, state: RoomState): Step[] {
  const steps: Step[] = [{ type: "lobby" }];
  const regular = ed.rounds.filter((r) => r.kind !== "tiebreak");
  const mode: RevealMode = state.rules.revealMode ?? "section";
  const pushAnswers = (s: { id: number; questions: QuestionFull[] }, header: boolean) => {
    if (header) steps.push({ type: "answers", sectionId: s.id });
    for (const q of s.questions) if (q.kind === "question") steps.push({ type: "reveal", questionId: q.id });
  };
  // Questions of a round; with mode "section" each section's answers follow right after it.
  const pushRound = (roundId: number, revealNow: boolean) => {
    const round = ed.rounds.find((r) => r.id === roundId)!;
    steps.push({ type: "round", roundId });
    for (const s of round.sections) {
      steps.push({ type: "section", sectionId: s.id });
      for (const q of s.questions) steps.push({ type: "item", questionId: q.id });
      steps.push({ type: "lock", sectionId: s.id });
      if (revealNow) pushAnswers(s, false);
    }
  };
  regular.forEach((r, i) => {
    const last = i === regular.length - 1;
    pushRound(r.id, mode === "section");
    if (mode === "round") for (const s of r.sections) pushAnswers(s, true);
    // Halftime table in every mode; with "end" the final table comes after all the answers.
    if (mode !== "end" || !last) steps.push({ type: "scores", roundId: r.id, final: mode !== "end" && last && !state.tiebreakActive });
  });
  if (mode === "end") {
    // All answers after the last question, section by section, then the table.
    for (const r of regular) for (const s of r.sections) pushAnswers(s, true);
    steps.push({ type: "scores", roundId: null, final: !state.tiebreakActive });
  }
  const tb = ed.rounds.find((r) => r.kind === "tiebreak");
  if (tb && state.tiebreakActive) {
    pushRound(tb.id, true);
    steps.push({ type: "scores", roundId: tb.id, final: true });
  }
  return steps;
}

const stepKey = (s: Step | undefined) => JSON.stringify(s ?? null);

function sectionOfStep(ed: EditionFull, s: Step): number | null {
  if (s.type === "section" || s.type === "lock" || s.type === "answers") return s.sectionId;
  if (s.type === "item" || s.type === "reveal") return findQuestion(ed, s.questionId)?.section.id ?? null;
  return null;
}

function windowOf(state: RoomState, sectionId: number): SectionWindow {
  return state.windows[sectionId] ?? { open: false, locked: false, deadline: null };
}

function openSection(state: RoomState, sectionId: number): void {
  const w = windowOf(state, sectionId);
  if (!w.locked) state.windows[sectionId] = { ...w, open: true };
}

function lockSection(room: Room, sectionId: number): void {
  const w = windowOf(room.state, sectionId);
  room.state.windows[sectionId] = { open: false, locked: true, deadline: w.deadline };
  if (room.state.timer?.sectionId === sectionId) clearTimer(room);
  autoScoreSection(room, sectionId);
}

function enterStep(room: Room, step: Step): void {
  const ed = edition(room);
  const st = room.state;
  st.media = null;
  // A countdown belongs to the question on screen: moving on cancels it (and its lock deadline).
  if (st.timer) {
    const sid = st.timer.sectionId;
    clearTimer(room);
    if (sid !== null && !windowOf(st, sid).locked) st.windows[sid] = { ...windowOf(st, sid), deadline: null };
  }
  switch (step.type) {
    case "lobby":
      st.view = { type: "lobby" };
      break;
    case "round":
      st.view = { type: "round", roundId: step.roundId };
      break;
    case "section":
      openSection(st, step.sectionId);
      st.view = { type: "section", sectionId: step.sectionId };
      break;
    case "item": {
      const f = findQuestion(ed, step.questionId);
      if (!f) throw new GameError("Pitanje ne postoji.");
      openSection(st, f.section.id);
      if (!st.shown.includes(step.questionId)) st.shown.push(step.questionId);
      st.view = { type: "item", questionId: step.questionId };
      startQuestionTimer(room, f.section, step.questionId);
      break;
    }
    case "lock":
      lockSection(room, step.sectionId);
      st.view = { type: "locked", sectionId: step.sectionId };
      break;
    case "answers":
      if (!windowOf(st, step.sectionId).locked) lockSection(room, step.sectionId);
      st.view = { type: "answers", sectionId: step.sectionId };
      break;
    case "reveal": {
      const f = findQuestion(ed, step.questionId);
      if (f && !windowOf(st, f.section.id).locked) lockSection(room, f.section.id);
      if (!st.shown.includes(step.questionId)) st.shown.push(step.questionId);
      if (!st.revealed.includes(step.questionId)) st.revealed.push(step.questionId);
      st.view = { type: "reveal", questionId: step.questionId };
      break;
    }
    case "scores": {
      // A table closes the round: any section still open in it (or anywhere, for the final table) is locked.
      for (const r of ed.rounds)
        if (step.final || step.roundId === null || r.id === step.roundId)
          for (const s of r.sections) if (windowOf(st, s.id).open && !windowOf(st, s.id).locked) lockSection(room, s.id);
      const label = step.final
        ? "Konačna tabela"
        : step.roundId === null
          ? "Tabela pre produžetaka"
          : ed.rounds.filter((r) => r.kind !== "tiebreak")[0]?.id === step.roundId && ed.rounds.filter((r) => r.kind !== "tiebreak").length > 1
            ? "Tabela na poluvremenu"
            : `Posle: ${ed.rounds.find((r) => r.id === step.roundId)?.title ?? ""}`;
      st.scoreboard = standings(room, label);
      st.view = { type: "scores" };
      break;
    }
  }
}

// ---------- Timer ----------

/**
 * Automatic countdown, restarted every time a question comes on screen. It only paces the game:
 * answers stay editable until the section is locked, except on the last question of a section,
 * where the end of the countdown locks submissions.
 */
function startQuestionTimer(room: Room, section: SectionFull, questionId: number): void {
  const st = room.state;
  const seconds = st.rules.questionSeconds ?? 30;
  const q = section.questions.find((x) => x.id === questionId);
  if (!seconds || !q || q.kind !== "question" || windowOf(st, section.id).locked) return;
  const questions = section.questions.filter((x) => x.kind === "question");
  const last = questions[questions.length - 1]?.id === questionId;
  const endsAt = Date.now() + seconds * 1000;
  st.timer = { endsAt, seconds, sectionId: section.id, autoLock: last, questionId, advance: st.rules.autoAdvance !== false };
  if (last) st.windows[section.id] = { ...windowOf(st, section.id), deadline: endsAt };
  scheduleTimer(room);
}

function clearTimer(room: Room): void {
  const t = timers.get(room.code);
  if (t) clearTimeout(t);
  timers.delete(room.code);
  room.state.timer = null;
}

function scheduleTimer(room: Room): void {
  const t = room.state.timer;
  if (!t) return;
  const prev = timers.get(room.code);
  if (prev) clearTimeout(prev);
  const ms = Math.max(0, t.endsAt - Date.now());
  timers.set(
    room.code,
    setTimeout(() => {
      timers.delete(room.code);
      const r = getRoom(room.code);
      if (!r?.state.timer) return;
      const { sectionId, autoLock, advance, questionId } = r.state.timer;
      tx(database, () => {
        if (autoLock && sectionId !== null && !windowOf(r.state, sectionId).locked) lockSection(r, sectionId);
        r.state.timer = null;
        if (advance && questionId != null) autoAdvance(r, questionId);
      });
      save(r);
    }, ms + 50),
  );
}

/**
 * Moves on after a question's countdown: to the next question of the same section, or to the
 * section's "locked" step. Section intros, tables and answers always wait for the host.
 */
function autoAdvance(room: Room, questionId: number): void {
  const ed = edition(room);
  const st = room.state;
  const steps = buildSteps(ed, st);
  const cur = steps[st.stepIndex];
  if (cur?.type !== "item" || cur.questionId !== questionId) return;
  const next = steps[st.stepIndex + 1];
  const sid = findQuestion(ed, questionId)?.section.id;
  if (!next || sid === undefined) return;
  const sameSection = (next.type === "item" && findQuestion(ed, next.questionId)?.section.id === sid) || (next.type === "lock" && next.sectionId === sid);
  if (!sameSection) return;
  st.stepIndex += 1;
  enterStep(room, next);
}

// ---------- Host actions ----------

export type HostAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "goto"; index: number }
  | { type: "lock"; sectionId: number }
  | { type: "unlock"; sectionId: number }
  | { type: "reveal"; questionId: number; on: boolean }
  | { type: "blank" }
  | { type: "showScores"; label: string }
  | { type: "hideScores" }
  | { type: "media"; mediaId: number; action: MediaCommand["action"] }
  | { type: "timerStart"; seconds: number; autoLock: boolean }
  | { type: "timerStop" }
  | { type: "timerToggle" }
  | { type: "timerAdd"; seconds: number }
  | { type: "newGame" }
  | { type: "score"; teamId: number; questionId: number; base?: number | null; bonus?: number | null }
  | { type: "joker"; teamId: number; sectionId: number; on: boolean }
  | { type: "autoScore"; sectionId: number }
  | { type: "tiebreak"; on: boolean; teamIds: number[] }
  | { type: "rules"; rules: Partial<GameRules> }
  | { type: "renameTeam"; teamId: number; name: string }
  | { type: "removeTeam"; teamId: number };

export function hostAction(code: string, a: HostAction): void {
  const room = mustRoom(code);
  const ed = edition(room);
  const st = room.state;
  tx(database, () => {
    switch (a.type) {
      case "next":
      case "prev":
      case "goto": {
        const steps = buildSteps(ed, st);
        const idx = a.type === "next" ? st.stepIndex + 1 : a.type === "prev" ? st.stepIndex - 1 : a.index;
        if (idx < 0 || idx >= steps.length) throw new GameError("Nema tog koraka.");
        st.stepIndex = idx;
        enterStep(room, steps[idx]!);
        break;
      }
      case "lock":
        lockSection(room, a.sectionId);
        break;
      case "unlock": {
        const w = windowOf(st, a.sectionId);
        st.windows[a.sectionId] = { ...w, open: true, locked: false, deadline: null };
        break;
      }
      case "reveal": {
        const f = findQuestion(ed, a.questionId);
        if (!f) throw new GameError("Pitanje ne postoji.");
        if (a.on) {
          if (!windowOf(st, f.section.id).locked) lockSection(room, f.section.id);
          if (!st.revealed.includes(a.questionId)) st.revealed.push(a.questionId);
          if (!st.shown.includes(a.questionId)) st.shown.push(a.questionId);
          st.view = { type: "reveal", questionId: a.questionId };
        } else st.revealed = st.revealed.filter((x) => x !== a.questionId);
        break;
      }
      case "blank":
        st.view = { type: "blank" };
        st.media = null;
        break;
      case "showScores":
        st.scoreboard = standings(room, a.label.slice(0, 60) || "Trenutni rezultati");
        st.view = { type: "scores" };
        break;
      case "hideScores":
        st.scoreboard = null;
        if (st.view.type === "scores") st.view = { type: "blank" };
        break;
      case "media": {
        const seq = (st.media?.seq ?? 0) + 1;
        st.media = { mediaId: a.mediaId, action: a.action, seq, at: Date.now() };
        break;
      }
      case "timerStart": {
        const sectionId = sectionOfStep(ed, buildSteps(ed, st)[st.stepIndex] ?? { type: "lobby" });
        const seconds = Math.min(Math.max(Math.round(a.seconds), 5), 3600);
        const endsAt = Date.now() + seconds * 1000;
        st.timer = { endsAt, seconds, sectionId, autoLock: a.autoLock && sectionId !== null };
        if (a.autoLock && sectionId !== null) st.windows[sectionId] = { ...windowOf(st, sectionId), deadline: endsAt };
        scheduleTimer(room);
        break;
      }
      case "newGame":
        newGame(room);
        break;
      case "timerToggle": {
        const t = st.timer;
        if (!t) throw new GameError("Vreme nije pokrenuto.");
        if (t.pausedLeftMs == null) {
          // Pause: keep what is left, stop the countdown and the section's deadline.
          const prev = timers.get(room.code);
          if (prev) clearTimeout(prev);
          timers.delete(room.code);
          st.timer = { ...t, pausedLeftMs: Math.max(0, t.endsAt - Date.now()) };
          if (t.autoLock && t.sectionId !== null) st.windows[t.sectionId] = { ...windowOf(st, t.sectionId), deadline: null };
        } else {
          const endsAt = Date.now() + t.pausedLeftMs;
          st.timer = { ...t, endsAt, pausedLeftMs: null };
          if (t.autoLock && t.sectionId !== null) st.windows[t.sectionId] = { ...windowOf(st, t.sectionId), deadline: endsAt };
          scheduleTimer(room);
        }
        break;
      }
      case "timerAdd": {
        const t = st.timer;
        if (!t) throw new GameError("Vreme nije pokrenuto.");
        if (t.pausedLeftMs != null) {
          st.timer = { ...t, pausedLeftMs: Math.max(1000, t.pausedLeftMs + a.seconds * 1000), seconds: Math.max(1, t.seconds + a.seconds) };
          break;
        }
        const endsAt = Math.max(Date.now() + 1000, t.endsAt + a.seconds * 1000);
        st.timer = { ...t, endsAt, seconds: Math.max(1, t.seconds + a.seconds) };
        if (t.autoLock && t.sectionId !== null) st.windows[t.sectionId] = { ...windowOf(st, t.sectionId), deadline: endsAt };
        scheduleTimer(room);
        break;
      }
      case "timerStop": {
        const sid = st.timer?.sectionId;
        clearTimer(room);
        if (sid !== null && sid !== undefined) st.windows[sid] = { ...windowOf(st, sid), deadline: null };
        break;
      }
      case "score":
        setScore(room, ed, a.teamId, a.questionId, a.base, a.bonus);
        break;
      case "joker":
        setJoker(room, ed, a.teamId, a.sectionId, a.on, "host");
        break;
      case "autoScore":
        autoScoreSection(room, a.sectionId);
        break;
      case "tiebreak": {
        const key = stepKey(buildSteps(ed, st)[st.stepIndex]);
        st.tiebreakActive = a.on;
        st.tiebreakTeams = a.teamIds;
        const idx = buildSteps(ed, st).findIndex((s) => stepKey(s) === key);
        st.stepIndex = idx >= 0 ? idx : Math.min(st.stepIndex, buildSteps(ed, st).length - 1);
        break;
      }
      case "rules": {
        // Changing when answers come reorders the flow: stay on the same step.
        const key = stepKey(buildSteps(ed, st)[st.stepIndex]);
        st.rules = { ...st.rules, ...sanitizeRules(a.rules) };
        const idx = buildSteps(ed, st).findIndex((s) => stepKey(s) === key);
        st.stepIndex = idx >= 0 ? idx : Math.min(st.stepIndex, buildSteps(ed, st).length - 1);
        break;
      }
      case "renameTeam": {
        const name = cleanName(a.name);
        assertNameFree(room, name, a.teamId);
        database.prepare("UPDATE teams SET name=?, name_key=? WHERE id=? AND room_id=?").run(name, normKey(name), a.teamId, room.id);
        break;
      }
      case "removeTeam":
        database.prepare("DELETE FROM teams WHERE id=? AND room_id=?").run(a.teamId, room.id);
        break;
    }
  });
  save(room);
}

function sanitizeRules(r: Partial<GameRules>): Partial<GameRules> {
  const out: Partial<GameRules> = {};
  if (typeof r.bonusValue === "number" && r.bonusValue >= 0 && r.bonusValue <= 5) out.bonusValue = r.bonusValue;
  if (typeof r.jokerMultiplier === "number" && r.jokerMultiplier >= 1 && r.jokerMultiplier <= 5) out.jokerMultiplier = r.jokerMultiplier;
  if (typeof r.bonusDoubledByJoker === "boolean") out.bonusDoubledByJoker = r.bonusDoubledByJoker;
  if (typeof r.jokersPerGame === "number" && r.jokersPerGame >= 0 && r.jokersPerGame <= 10) out.jokersPerGame = Math.round(r.jokersPerGame);
  if (typeof r.questionSeconds === "number" && r.questionSeconds >= 0 && r.questionSeconds <= 600) out.questionSeconds = Math.round(r.questionSeconds);
  if (typeof r.autoAdvance === "boolean") out.autoAdvance = r.autoAdvance;
  if (typeof r.showLetterToTeams === "boolean") out.showLetterToTeams = r.showLetterToTeams;
  if (r.revealMode === "section" || r.revealMode === "round" || r.revealMode === "end") out.revealMode = r.revealMode;
  if (r.presenter === "marisol" || r.presenter === "rik" || r.presenter === "none") out.presenter = r.presenter;
  return out;
}

// ---------- Scoring ----------

function validPoints(v: number, max: number): boolean {
  return Number.isFinite(v) && v >= 0 && v <= max && Math.round(v * 2) === v * 2;
}

function setScore(room: Room, ed: EditionFull, teamId: number, questionId: number, base?: number | null, bonus?: number | null): void {
  const f = findQuestion(ed, questionId);
  if (!f || f.question.kind !== "question") throw new GameError("Pitanje ne postoji.");
  if (!database.prepare("SELECT 1 FROM teams WHERE id=? AND room_id=?").get(teamId, room.id)) throw new GameError("Ekipa ne postoji.");
  const prev = database.prepare("SELECT base, bonus FROM scores WHERE team_id=? AND question_id=?").get(teamId, questionId) as
    | { base: number | null; bonus: number | null }
    | undefined;
  const nextBase = base === undefined ? (prev?.base ?? null) : base;
  const nextBonus = bonus === undefined ? (prev?.bonus ?? null) : bonus;
  if (nextBase !== null && !validPoints(nextBase, f.question.maxPoints)) throw new GameError(`Bodovi moraju biti 0–${f.question.maxPoints}, u koracima od 0,5.`);
  if (nextBonus !== null && (!f.question.bonusText || nextBonus < 0 || nextBonus > room.state.rules.bonusValue))
    throw new GameError("Ovo pitanje nema bonus ili je vrednost bonusa neispravna.");
  database
    .prepare(
      `INSERT INTO scores (room_id, team_id, question_id, base, bonus, source, updated_at) VALUES (?,?,?,?,?,'host',?)
       ON CONFLICT(team_id, question_id) DO UPDATE SET base=excluded.base, bonus=excluded.bonus, source='host', updated_at=excluded.updated_at`,
    )
    .run(room.id, teamId, questionId, nextBase, nextBonus, nowIso());
  database
    .prepare("INSERT INTO score_log (room_id, team_id, question_id, action, detail_json, created_at) VALUES (?,?,?,?,?,?)")
    .run(room.id, teamId, questionId, "score", JSON.stringify({ from: prev ?? null, to: { base: nextBase, bonus: nextBonus } }), nowIso());
}

function answersOf(room: Room): { team_id: number; question_id: number; text: string; bonus_text: string; revision: number; updated_at: string }[] {
  return database.prepare("SELECT team_id, question_id, text, bonus_text, revision, updated_at FROM answers WHERE room_id=?").all(room.id) as never;
}

/** Section letter used for hints; produžeci have no letter rule. */
function letterOf(ed: EditionFull, q: QuestionFull): string | null {
  const f = findSection(ed, q.sectionId);
  return f && f.round.kind !== "tiebreak" ? f.section.letter : null;
}

function suggestionFor(q: QuestionFull, text: string, bonusText: string, letter: string | null): Omit<Suggestion, "teamId" | "questionId"> {
  const m = matchAnswer(text, q.answer, q.variants, q.maxPoints);
  // Every answer of a section starts with its letter: a useful hint whenever the host has to decide.
  if (letter && (m.level === "likely" || m.level === "none")) {
    m.why += fitsLetter(text, letter) ? ` · počinje slovom ${letter}` : ` · ne počinje slovom ${letter}`;
  }
  let bonusLevel: Suggestion["bonusLevel"] = null;
  if (q.bonusText) bonusLevel = matchAnswer(bonusText, q.bonusAnswer, [], 1).level;
  return { level: m.level, base: m.base, bonusLevel, why: m.why };
}

/** Writes automatic scores only for exact matches and clear misses; never overrides the host. */
function autoScoreSection(room: Room, sectionId: number): void {
  const ed = edition(room);
  const f = findSection(ed, sectionId);
  if (!f) return;
  const teams = database.prepare("SELECT id FROM teams WHERE room_id=?").all(room.id) as { id: number }[];
  const answers = new Map(answersOf(room).map((a) => [`${a.team_id}:${a.question_id}`, a]));
  for (const q of f.section.questions) {
    if (q.kind !== "question" || !room.state.shown.includes(q.id)) continue;
    for (const t of teams) {
      const a = answers.get(`${t.id}:${q.id}`);
      const s = suggestionFor(q, a?.text ?? "", a?.bonus_text ?? "", f.round.kind !== "tiebreak" ? f.section.letter : null);
      // Exact match: full points; clear miss: 0. Empty answers and near misses stay open for the host.
      const base = s.level === "exact" ? q.maxPoints : s.level === "none" ? 0 : null;
      const bonus = q.bonusText ? (s.bonusLevel === "exact" ? room.state.rules.bonusValue : s.bonusLevel === "none" ? 0 : null) : null;
      if (base === null && bonus === null) {
        database.prepare("DELETE FROM scores WHERE team_id=? AND question_id=? AND source='auto'").run(t.id, q.id);
        continue;
      }
      database
        .prepare(
          `INSERT INTO scores (room_id, team_id, question_id, base, bonus, source, updated_at) VALUES (?,?,?,?,?,'auto',?)
           ON CONFLICT(team_id, question_id) DO UPDATE SET
             base=excluded.base, bonus=excluded.bonus, updated_at=excluded.updated_at
           WHERE scores.source='auto'`,
        )
        .run(room.id, t.id, q.id, base, bonus, nowIso());
    }
  }
}

function standings(room: Room, label: string): ScoreboardSnapshot {
  const ed = edition(room);
  const teams = database.prepare("SELECT id, name FROM teams WHERE room_id=? ORDER BY id").all(room.id) as { id: number; name: string }[];
  const scores = (database.prepare("SELECT team_id, question_id, base, bonus FROM scores WHERE room_id=?").all(room.id) as {
    team_id: number;
    question_id: number;
    base: number | null;
    bonus: number | null;
  }[]).map((s) => ({ teamId: s.team_id, questionId: s.question_id, base: s.base, bonus: s.bonus }));
  const jokers = (database.prepare("SELECT team_id, section_id FROM jokers WHERE room_id=?").all(room.id) as { team_id: number; section_id: number }[]).map(
    (j) => ({ teamId: j.team_id, sectionId: j.section_id }),
  );
  return computeStandings(ed, teams, scores, jokers, room.state.rules, label, room.state.tiebreakActive);
}

// ---------- Teams ----------

function cleanName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 40) throw new GameError("Naziv ekipe mora imati 1–40 znakova.");
  return name;
}

function assertNameFree(room: Room, name: string, exceptId?: number): void {
  const row = database.prepare("SELECT id FROM teams WHERE room_id=? AND name_key=?").get(room.id, normKey(name)) as { id: number } | undefined;
  if (row && row.id !== exceptId) throw new GameError("Taj naziv je već zauzet u ovoj sobi.");
}

export function joinTeam(code: string, rawName: string): { teamId: number; token: string; name: string } {
  const room = mustRoom(code);
  const name = cleanName(rawName);
  if (!normKey(name)) throw new GameError("Naziv ekipe mora sadržati slova ili brojeve.");
  assertNameFree(room, name);
  const token = crypto.randomBytes(24).toString("base64url");
  const r = database
    .prepare("INSERT INTO teams (room_id, name, name_key, token_hash, created_at) VALUES (?,?,?,?,?)")
    .run(room.id, name, normKey(name), sha(token), nowIso());
  notify(room.code);
  return { teamId: Number(r.lastInsertRowid), token, name };
}

export function resumeTeam(code: string, token: string): { teamId: number; name: string } {
  const room = mustRoom(code);
  const row = database.prepare("SELECT id, name FROM teams WHERE room_id=? AND token_hash=?").get(room.id, sha(token)) as { id: number; name: string } | undefined;
  if (!row) throw new GameError("Ekipa nije pronađena u ovoj sobi.");
  return { teamId: row.id, name: row.name };
}

export function submitAnswer(code: string, teamId: number, questionId: number, text: string, bonusText: string): TeamAnswer {
  const room = mustRoom(code);
  const ed = edition(room);
  const f = findQuestion(ed, questionId);
  if (!f || f.question.kind !== "question") throw new GameError("Pitanje ne postoji.");
  if (!room.state.shown.includes(questionId)) throw new GameError("Ovo pitanje još nije postavljeno.");
  const w = windowOf(room.state, f.section.id);
  if (!w.open || w.locked) throw new GameError("Predaja za ovu oblast je zaključana.");
  if (w.deadline !== null && Date.now() > w.deadline) throw new GameError("Vreme za predaju je isteklo.");
  const t = text.slice(0, 300).trim();
  const b = f.question.bonusText ? bonusText.slice(0, 300).trim() : "";
  const now = nowIso();
  database
    .prepare(
      `INSERT INTO answers (room_id, team_id, question_id, text, bonus_text, revision, updated_at) VALUES (?,?,?,?,?,1,?)
       ON CONFLICT(team_id, question_id) DO UPDATE SET
         revision = answers.revision + CASE WHEN answers.text <> excluded.text OR answers.bonus_text <> excluded.bonus_text THEN 1 ELSE 0 END,
         text=excluded.text, bonus_text=excluded.bonus_text, updated_at=excluded.updated_at`,
    )
    .run(room.id, teamId, questionId, t, b, now);
  const saved = database.prepare("SELECT text, bonus_text, revision, updated_at FROM answers WHERE team_id=? AND question_id=?").get(teamId, questionId) as {
    text: string;
    bonus_text: string;
    revision: number;
    updated_at: string;
  };
  notify(room.code);
  return { questionId, text: saved.text, bonusText: saved.bonus_text, revision: saved.revision, updatedAt: saved.updated_at };
}

function setJoker(room: Room, ed: EditionFull, teamId: number, sectionId: number, on: boolean, by: "team" | "host"): void {
  const f = findSection(ed, sectionId);
  if (!f) throw new GameError("Oblast ne postoji.");
  if (by === "team") {
    if (!f.section.jokerAllowed) throw new GameError("Na ovoj oblasti nije dozvoljen džoker.");
    if (windowOf(room.state, sectionId).locked) throw new GameError("Oblast je zaključana — džoker se više ne može menjati.");
  }
  if (!on) {
    database.prepare("DELETE FROM jokers WHERE team_id=? AND section_id=? AND room_id=?").run(teamId, sectionId, room.id);
    return;
  }
  if (by === "team") {
    // The limit applies to the whole game, both halves together.
    const used = database
      .prepare("SELECT section_id FROM jokers WHERE team_id=? AND room_id=? AND section_id<>?")
      .all(teamId, room.id, sectionId) as { section_id: number }[];
    if (used.length >= room.state.rules.jokersPerGame) {
      const where = used.map((u) => findSection(ed, u.section_id)?.section.name).filter(Boolean).join(", ");
      throw new GameError(`Džoker ste već iskoristili u ovoj partiji${where ? ` (${where})` : ""}.`);
    }
  }
  database
    .prepare("INSERT INTO jokers (room_id, team_id, section_id, set_by, created_at) VALUES (?,?,?,?,?) ON CONFLICT(team_id, section_id) DO NOTHING")
    .run(room.id, teamId, sectionId, by, nowIso());
}

export function teamJoker(code: string, teamId: number, sectionId: number, on: boolean): void {
  // A played joker is final for the team; only the host can take it back.
  if (!on) throw new GameError("Džoker je već odigran i ne može se povući. Obratite se voditelju.");
  const room = mustRoom(code);
  tx(database, () => setJoker(room, edition(room), teamId, sectionId, on, "team"));
  database
    .prepare("INSERT INTO score_log (room_id, team_id, question_id, action, detail_json, created_at) VALUES (?,?,NULL,'joker',?,?)")
    .run(room.id, teamId, JSON.stringify({ sectionId, on }), nowIso());
  notify(room.code);
}

// ---------- Views ----------

function publicQuestion(q: QuestionFull, revealed: boolean): PublicQuestion {
  const pq: PublicQuestion = {
    id: q.id,
    sectionId: q.sectionId,
    kind: q.kind,
    number: q.number,
    text: q.text,
    bonusText: q.bonusText,
    maxPoints: q.maxPoints,
    displayMode: q.displayMode,
    layouts: q.layouts,
    playable: q.playable,
  };
  if (revealed) {
    pq.answer = q.answer;
    pq.bonusAnswer = q.bonusAnswer;
  }
  return pq;
}

export function publicView(code: string, connectedTeams: Set<number>): PublicView {
  const room = mustRoom(code);
  const ed = edition(room);
  const st = room.state;
  const questions: Record<string, PublicQuestion> = {};
  const v = st.view;
  if (v.type === "item" || v.type === "reveal") {
    const f = findQuestion(ed, v.questionId);
    if (f) {
      const qid = f.question.id;
      const revealed = st.revealed.includes(qid);
      const pq = publicQuestion(f.question, revealed);
      pq.answeredCount = Number(
        (database.prepare("SELECT COUNT(*) n FROM answers WHERE room_id=? AND question_id=? AND TRIM(text)<>''").get(room.id, qid) as { n: number }).n,
      );
      if (revealed) {
        pq.correctTeams = (
          database
            .prepare("SELECT t.name, s.base FROM scores s JOIN teams t ON t.id=s.team_id WHERE s.room_id=? AND s.question_id=? AND s.base > 0 ORDER BY s.base DESC, t.id")
            .all(room.id, qid) as { name: string; base: number }[]
        ).map((r) => ({ name: r.name, points: r.base }));
      }
      questions[qid] = pq;
    }
  }
  const teams = (database.prepare("SELECT id, name FROM teams WHERE room_id=? ORDER BY id").all(room.id) as { id: number; name: string }[]).map((t) => ({
    ...t,
    connected: connectedTeams.has(t.id),
  }));
  const curStep = buildSteps(ed, st)[st.stepIndex];
  const curSectionId = curStep ? sectionOfStep(ed, curStep) : null;
  const examples =
    curSectionId === null
      ? []
      : (findSection(ed, curSectionId)?.section.questions ?? [])
          .filter((q) => q.kind === "info" && st.shown.includes(q.id))
          .map((q) => publicQuestion(q, false));
  return {
    code: room.code,
    editionTitle: ed.title,
    joinUrl: joinUrl(room.code),
    rounds: ed.rounds
      .filter((r) => r.kind !== "tiebreak" || st.tiebreakActive)
      .map((r) => ({ id: r.id, kind: r.kind, title: r.title, sectionIds: r.sections.map((s) => s.id) })),
    sections: ed.rounds.flatMap((r) =>
      r.sections.map((s) => ({
        id: s.id,
        roundId: r.id,
        name: s.name,
        subtitle: s.subtitle,
        letter: st.rules.showLetterToTeams ? s.letter : null,
        jokerAllowed: s.jokerAllowed,
      })),
    ),
    view: v,
    examples,
    questions,
    sectionIntro: v.type === "section" ? (findSection(ed, v.sectionId)?.section.introLayout ?? null) : null,
    windows: st.windows,
    media: st.media,
    timer: st.timer,
    scoreboard: st.scoreboard,
    teams,
    rules: st.rules,
    serverNow: Date.now(),
  };
}

export function teamView(code: string, teamId: number, connectedTeams: Set<number>): TeamView {
  const room = mustRoom(code);
  const ed = edition(room);
  const st = room.state;
  const base = publicView(code, connectedTeams);
  const team = database.prepare("SELECT id, name FROM teams WHERE id=? AND room_id=?").get(teamId, room.id) as { id: number; name: string } | undefined;
  if (!team) throw new GameError("Ekipa ne postoji.");
  // Questions of the current section plus any other section still open for submissions.
  const step = buildSteps(ed, st)[st.stepIndex];
  const currentSection = step ? sectionOfStep(ed, step) : null;
  const answerable: PublicQuestion[] = [];
  for (const q of allQuestions(ed)) {
    if (q.kind !== "question" || !st.shown.includes(q.id)) continue;
    const w = windowOf(st, q.sectionId);
    if (q.sectionId === currentSection || (w.open && !w.locked)) answerable.push(publicQuestion(q, st.revealed.includes(q.id)));
  }
  const answers: Record<string, TeamAnswer> = {};
  for (const a of database.prepare("SELECT question_id, text, bonus_text, revision, updated_at FROM answers WHERE team_id=?").all(teamId) as {
    question_id: number;
    text: string;
    bonus_text: string;
    revision: number;
    updated_at: string;
  }[])
    answers[a.question_id] = { questionId: a.question_id, text: a.text, bonusText: a.bonus_text, revision: a.revision, updatedAt: a.updated_at };
  const scores: TeamView["scores"] = {};
  for (const s of database.prepare("SELECT question_id, base, bonus FROM scores WHERE team_id=?").all(teamId) as { question_id: number; base: number | null; bonus: number | null }[])
    if (st.revealed.includes(s.question_id)) scores[s.question_id] = { base: s.base, bonus: s.bonus };
  const jokers = (database.prepare("SELECT section_id FROM jokers WHERE team_id=?").all(teamId) as { section_id: number }[]).map((j) => j.section_id);
  return { ...base, team, answerable, answers, jokers, scores };
}

export function hostView(code: string, connectedTeams: Set<number>): HostView {
  const room = mustRoom(code);
  const ed = edition(room);
  const st = room.state;
  const teams = (database.prepare("SELECT id, name, created_at FROM teams WHERE room_id=? ORDER BY id").all(room.id) as { id: number; name: string; created_at: string }[]).map(
    (t) => ({ id: t.id, name: t.name, createdAt: t.created_at, connected: connectedTeams.has(t.id) }),
  );
  const answers = answersOf(room).map((a) => ({
    teamId: a.team_id,
    questionId: a.question_id,
    text: a.text,
    bonusText: a.bonus_text,
    revision: a.revision,
    updatedAt: a.updated_at,
  }));
  const qById = new Map(allQuestions(ed).map((q) => [q.id, q]));
  const suggestions: Suggestion[] = answers.flatMap((a) => {
    const q = qById.get(a.questionId);
    return q ? [{ teamId: a.teamId, questionId: a.questionId, ...suggestionFor(q, a.text, a.bonusText, letterOf(ed, q)) }] : [];
  });
  const scores = (database.prepare("SELECT team_id, question_id, base, bonus, source FROM scores WHERE room_id=?").all(room.id) as {
    team_id: number;
    question_id: number;
    base: number | null;
    bonus: number | null;
    source: "auto" | "host";
  }[]).map((s) => ({ teamId: s.team_id, questionId: s.question_id, base: s.base, bonus: s.bonus, source: s.source }));
  const jokers = (database.prepare("SELECT team_id, section_id, set_by FROM jokers WHERE room_id=?").all(room.id) as { team_id: number; section_id: number; set_by: string }[]).map(
    (j) => ({ teamId: j.team_id, sectionId: j.section_id, setBy: j.set_by }),
  );
  return {
    code: room.code,
    editionId: room.editionId,
    joinUrl: joinUrl(room.code),
    screenUrl: screenUrl(room.code),
    state: st,
    steps: buildSteps(ed, st),
    teams,
    answers,
    scores,
    jokers,
    suggestions,
    standings: standings(room, "Uživo (samo voditelj)"),
    serverNow: Date.now(),
  };
}

/** Media a non-host client may load: layouts of questions already shown, and section title slides reached. */
export function mediaAllowedForRoom(code: string, mediaId: number): boolean {
  const room = getRoom(code);
  if (!room) return false;
  const ed = edition(room);
  const st = room.state;
  const visit = (layouts: (import("../../shared/types.ts").SlideLayout | null)[]) =>
    layouts.some((l) => l && (l.bgMediaId === mediaId || l.elements.some((e) => e.mediaId === mediaId || e.posterId === mediaId)));
  for (const q of allQuestions(ed)) if (st.shown.includes(q.id) && visit(q.layouts)) return true;
  const steps = buildSteps(ed, st).slice(0, st.stepIndex + 1);
  for (const s of steps) if (s.type === "section" && visit([findSection(ed, s.sectionId)?.section.introLayout ?? null])) return true;
  return false;
}

export function roomEditionId(code: string): number | null {
  return getRoom(code)?.editionId ?? null;
}

/** Re-sync rules after the host edits edition rules (only for rooms that have not started). */
export function refreshRoomsForEdition(editionId: number): void {
  for (const r of database.prepare("SELECT code FROM rooms WHERE edition_id=? AND status='open'").all(editionId) as { code: string }[]) {
    const room = getRoom(r.code);
    if (room) notify(room.code);
  }
}
