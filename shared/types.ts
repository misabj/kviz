// Types shared by server and client.

export type RoundKind = "first" | "second" | "tiebreak";
export type MediaKind = "image" | "video" | "audio";

export interface TextRun {
  text: string;
  sizePt?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

export interface Paragraph {
  align?: "l" | "ctr" | "r" | "just";
  runs: TextRun[];
}

/** Positioned element of a reconstructed slide. Coordinates are fractions of slide size. */
export interface SlideElement {
  kind: "image" | "video" | "audio" | "text" | "line" | "missing";
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  mediaId?: number;
  posterId?: number;
  fill?: string;
  anchor?: "t" | "ctr" | "b";
  paragraphs?: Paragraph[];
  label?: string;
}

export interface SlideLayout {
  /** Slide width / height. */
  aspect: number;
  bgMediaId?: number;
  bgColor?: string;
  elements: SlideElement[];
  source: { file: string; slide: number };
}

export interface MediaInfo {
  id: number;
  kind: MediaKind;
  mime: string;
  supported: boolean;
}

/** A media item usable from the control panel (play/pause on the public screen). */
export interface PlayableMedia {
  mediaId: number;
  kind: "video" | "audio";
  supported: boolean;
  label: string;
}

export interface Attachment {
  file: string;
  slide: number;
  reason: string;
}

/** Question as stored (host-only). */
export interface QuestionFull {
  id: number;
  key: string;
  sectionId: number;
  ord: number;
  kind: "question" | "info";
  number: string | null;
  text: string;
  bonusText: string | null;
  answer: string | null;
  bonusAnswer: string | null;
  variants: string[];
  maxPoints: number;
  notes: string[];
  displayMode: "text" | "slide";
  qFile: string | null;
  qSlide: number | null;
  aFile: string | null;
  aSlide: number | null;
  pairConfidence: "high" | "medium" | "low";
  pairStatus: "auto" | "review" | "confirmed";
  pairReason: string | null;
  layouts: SlideLayout[];
  answerLayout: SlideLayout | null;
  attachments: Attachment[];
  playable: PlayableMedia[];
}

export interface SectionFull {
  id: number;
  key: string;
  roundId: number;
  ord: number;
  name: string;
  subtitle: string | null;
  letter: string | null;
  letterStatus: "inferred" | "confirmed";
  jokerAllowed: boolean;
  notes: string[];
  introLayout: SlideLayout | null;
  questions: QuestionFull[];
}

export interface RoundFull {
  id: number;
  key: string;
  ord: number;
  kind: RoundKind;
  title: string;
  qFile: string | null;
  aFile: string | null;
  intro: SlideLayout[];
  sections: SectionFull[];
}

export interface RuleValue {
  key: string;
  value: unknown;
  status: "confirmed" | "default" | "host";
  source: string | null;
}

export interface ImportIssue {
  id: number;
  kind: string;
  severity: "error" | "warning" | "info";
  target: string | null;
  message: string;
  source: string | null;
}

export interface EditionSummary {
  id: number;
  slug: string;
  title: string;
  series: string;
  number: string | null;
  dateLabel: string | null;
  importedAt: string;
  importCount: number;
  questionCount: number;
  openIssues: number;
  reviewPairs: number;
}

export interface EditionFull extends EditionSummary {
  sourceDir: string;
  generalNotes: string[];
  archiveImages: { name: string; mediaId: number }[];
  rounds: RoundFull[];
  rules: RuleValue[];
  issues: ImportIssue[];
}

/** Rules used by scoring; all host-adjustable per room. */
export interface GameRules {
  bonusValue: number;
  jokerMultiplier: number;
  bonusDoubledByJoker: boolean;
  /** Jokers a team may play over the whole game (both halves together). */
  jokersPerGame: number;
  /** Countdown started automatically on every new question; 0 = off. */
  questionSeconds: number;
  /** When the question countdown ends, show the next question automatically. */
  autoAdvance: boolean;
  showLetterToTeams: boolean;
  /** When answers are revealed: after each section, after each half, or all at the end of the quiz. */
  revealMode: RevealMode;
  /** Who presents on the TV: Marisol, Rik or nobody. Older rooms have no value (= Marisol). */
  presenter?: Presenter;
}

export type Presenter = "marisol" | "rik" | "none";

export type RevealMode = "section" | "round" | "end";

// ---------- Room flow ----------

export type Step =
  | { type: "lobby" }
  | { type: "round"; roundId: number }
  | { type: "section"; sectionId: number }
  | { type: "item"; questionId: number }
  | { type: "lock"; sectionId: number }
  | { type: "answers"; sectionId: number }
  | { type: "reveal"; questionId: number }
  | { type: "scores"; roundId: number | null; final: boolean };

export type ScreenView =
  | { type: "lobby" }
  | { type: "round"; roundId: number }
  | { type: "section"; sectionId: number }
  | { type: "item"; questionId: number }
  | { type: "locked"; sectionId: number }
  | { type: "answers"; sectionId: number }
  | { type: "reveal"; questionId: number }
  | { type: "scores" }
  | { type: "blank" };

export interface MediaCommand {
  mediaId: number;
  action: "play" | "pause" | "stop";
  seq: number;
  at: number;
}

export interface SectionWindow {
  open: boolean;
  locked: boolean;
  deadline: number | null;
}

export interface RoomState {
  stepIndex: number;
  view: ScreenView;
  /** Questions that were displayed at least once (players may see them). */
  shown: number[];
  revealed: number[];
  windows: Record<string, SectionWindow>;
  tiebreakActive: boolean;
  tiebreakTeams: number[];
  media: MediaCommand | null;
  timer: {
    endsAt: number;
    seconds: number;
    sectionId: number | null;
    autoLock: boolean;
    questionId?: number | null;
    /** When the countdown ends, the game moves on to the next question by itself. */
    advance?: boolean;
    /** Paused: the milliseconds that were left; endsAt is stale until it resumes. */
    pausedLeftMs?: number | null;
  } | null;
  scoreboard: ScoreboardSnapshot | null;
  rules: GameRules;
}

export interface ScoreRow {
  teamId: number;
  name: string;
  rounds: Record<string, number>;
  total: number;
  tiebreak: number;
  rank: number;
  /** Sections where the team played its joker (empty = joker not used yet). */
  jokers: string[];
}

export interface ScoreboardSnapshot {
  label: string;
  publishedAt: number;
  rows: ScoreRow[];
  roundTitles: { key: string; title: string }[];
}

// ---------- Views sent over the socket ----------

export interface PublicQuestion {
  id: number;
  sectionId: number;
  kind: "question" | "info";
  number: string | null;
  text: string;
  bonusText: string | null;
  maxPoints: number;
  displayMode: "text" | "slide";
  layouts: SlideLayout[];
  playable: PlayableMedia[];
  /** Teams that submitted a non-empty answer (current question on the public screen only). */
  answeredCount?: number;
  /** Teams that scored on this question; present only after the reveal, on the public screen. */
  correctTeams?: { name: string; points: number }[];
  /** Present only after the answer was revealed. */
  answer?: string | null;
  bonusAnswer?: string | null;
}

export interface PublicSection {
  id: number;
  roundId: number;
  name: string;
  subtitle: string | null;
  letter: string | null;
  jokerAllowed: boolean;
}

export interface PublicView {
  code: string;
  editionTitle: string;
  joinUrl: string;
  rounds: { id: number; kind: RoundKind; title: string; sectionIds: number[] }[];
  sections: PublicSection[];
  view: ScreenView;
  /** Example/explanation slides of the current section already shown, kept for teams as a reference. */
  examples: PublicQuestion[];
  /** Questions referenced by the current view (and already shown). */
  questions: Record<string, PublicQuestion>;
  /** Original title slide of the current section (only while the section view is shown). */
  sectionIntro: SlideLayout | null;
  windows: Record<string, SectionWindow>;
  media: MediaCommand | null;
  timer: RoomState["timer"];
  scoreboard: ScoreboardSnapshot | null;
  teams: { id: number; name: string; connected: boolean }[];
  rules: GameRules;
  serverNow: number;
}

export interface TeamAnswer {
  questionId: number;
  text: string;
  bonusText: string;
  revision: number;
  updatedAt: string;
}

export interface TeamView extends PublicView {
  team: { id: number; name: string };
  /** Questions this team may currently answer or review (shown questions of open or locked sections). */
  answerable: PublicQuestion[];
  answers: Record<string, TeamAnswer>;
  jokers: number[];
  /** Own scores, only for revealed questions. */
  scores: Record<string, { base: number | null; bonus: number | null }>;
}

export interface HostAnswerRow {
  teamId: number;
  questionId: number;
  text: string;
  bonusText: string;
  revision: number;
  updatedAt: string;
}

export interface HostScore {
  teamId: number;
  questionId: number;
  base: number | null;
  bonus: number | null;
  source: "auto" | "host";
}

export interface Suggestion {
  teamId: number;
  questionId: number;
  level: "exact" | "likely" | "none" | "empty";
  base: number | null;
  bonusLevel: "exact" | "likely" | "none" | "empty" | null;
  why: string;
}

export interface HostView {
  code: string;
  editionId: number;
  joinUrl: string;
  screenUrl: string;
  state: RoomState;
  steps: Step[];
  teams: { id: number; name: string; connected: boolean; createdAt: string }[];
  answers: HostAnswerRow[];
  scores: HostScore[];
  jokers: { teamId: number; sectionId: number; setBy: string }[];
  suggestions: Suggestion[];
  standings: ScoreboardSnapshot;
  serverNow: number;
  /** What the open TV pages report, so the host sees whether a play command lands. */
  tv?: TvStatus;
}

export interface TvStatus {
  /** TV pages open for this room. */
  open: number;
  /** At least one was clicked ("Uključi ekran"), so it may play sound. */
  armed: boolean;
  /** The clip on a TV and whether it is playing. */
  media: { mediaId: number; playing: boolean } | null;
}
