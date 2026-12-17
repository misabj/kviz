// Socket.IO: role-checked events; every change re-sends a role-specific view to each socket.
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import type { TvStatus } from "../shared/types.ts";
import { isHostHandshake } from "./http/auth.ts";
import {
  GameError,
  getRoom,
  hostAction,
  hostView,
  joinTeam,
  publicView,
  resumeTeam,
  submitAnswer,
  teamJoker,
  teamView,
  type HostAction,
} from "./game/room.ts";

interface SocketData {
  role?: "host" | "screen" | "team";
  /** Reported by a TV page. */
  tv?: { armed: boolean; mediaId: number | null; playing: boolean };
  code?: string;
  teamId?: number;
}

type Ack = (res: { ok: true; [k: string]: unknown } | { ok: false; error: string }) => void;

const codeSchema = z.string().trim().min(3).max(8).transform((s) => s.toUpperCase());

const hostActionSchema: z.ZodType<HostAction> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("next") }),
  z.object({ type: z.literal("prev") }),
  z.object({ type: z.literal("goto"), index: z.number().int().min(0) }),
  z.object({ type: z.literal("lock"), sectionId: z.number().int() }),
  z.object({ type: z.literal("unlock"), sectionId: z.number().int() }),
  z.object({ type: z.literal("reveal"), questionId: z.number().int(), on: z.boolean() }),
  z.object({ type: z.literal("blank") }),
  z.object({ type: z.literal("showScores"), label: z.string().max(60) }),
  z.object({ type: z.literal("hideScores") }),
  z.object({ type: z.literal("media"), mediaId: z.number().int(), action: z.enum(["play", "pause", "stop"]) }),
  z.object({ type: z.literal("timerAdd"), seconds: z.number().int().min(-600).max(600) }),
  z.object({ type: z.literal("timerStart"), seconds: z.number().min(5).max(3600), autoLock: z.boolean() }),
  z.object({ type: z.literal("timerStop") }),
  z.object({ type: z.literal("timerToggle") }),
  z.object({ type: z.literal("newGame") }),
  z.object({
    type: z.literal("score"),
    teamId: z.number().int(),
    questionId: z.number().int(),
    base: z.number().nullable().optional(),
    bonus: z.number().nullable().optional(),
  }),
  z.object({ type: z.literal("joker"), teamId: z.number().int(), sectionId: z.number().int(), on: z.boolean() }),
  z.object({ type: z.literal("autoScore"), sectionId: z.number().int() }),
  z.object({ type: z.literal("tiebreak"), on: z.boolean(), teamIds: z.array(z.number().int()).max(100) }),
  z.object({
    type: z.literal("rules"),
    rules: z
      .object({
        bonusValue: z.number(),
        jokerMultiplier: z.number(),
        bonusDoubledByJoker: z.boolean(),
        jokersPerGame: z.number(),
        questionSeconds: z.number(),
        autoAdvance: z.boolean(),
        showLetterToTeams: z.boolean(),
        revealMode: z.enum(["section", "round", "end"]),
        presenter: z.enum(["marisol", "rik", "none"]),
      })
      .partial(),
  }),
  z.object({ type: z.literal("renameTeam"), teamId: z.number().int(), name: z.string().max(60) }),
  z.object({ type: z.literal("removeTeam"), teamId: z.number().int() }),
]);

function fail(ack: Ack | undefined, err: unknown): void {
  const error = err instanceof GameError ? err.message : err instanceof z.ZodError ? "Neispravan zahtev." : "Greška na serveru.";
  if (!(err instanceof GameError) && !(err instanceof z.ZodError)) console.error(err);
  ack?.({ ok: false, error });
}

export function attachRealtime(http: HttpServer): { notify: (code: string) => void } {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(http, {
    cors: { origin: false },
    pingInterval: 10_000,
    pingTimeout: 8_000,
    maxHttpBufferSize: 64_000,
  });

  const pending = new Map<string, NodeJS.Timeout>();

  async function push(code: string): Promise<void> {
    const sockets = await io.in(`room:${code}`).fetchSockets();
    const connected = new Set<number>();
    for (const s of sockets) if (s.data.role === "team" && s.data.teamId) connected.add(s.data.teamId);
    if (!getRoom(code)) {
      for (const s of sockets) s.emit("closed" as never);
      return;
    }
    let pub: ReturnType<typeof publicView> | null = null;
    let host: (ReturnType<typeof hostView> & { tv: TvStatus }) | null = null;
    const screens = sockets.filter((s) => s.data.role === "screen");
    const playing = screens.find((s) => s.data.tv?.mediaId != null && s.data.tv.playing) ?? screens.find((s) => s.data.tv?.mediaId != null);
    const tv: TvStatus = {
      open: screens.length,
      armed: screens.some((s) => s.data.tv?.armed),
      media: playing?.data.tv?.mediaId != null ? { mediaId: playing.data.tv.mediaId, playing: playing.data.tv.playing } : null,
    };
    for (const s of sockets) {
      try {
        if (s.data.role === "host") s.emit("view" as never, (host ??= { ...hostView(code, connected), tv }) as never);
        else if (s.data.role === "screen") s.emit("view" as never, (pub ??= publicView(code, connected)) as never);
        else if (s.data.role === "team" && s.data.teamId) s.emit("view" as never, teamView(code, s.data.teamId, connected) as never);
      } catch (err) {
        if (err instanceof GameError && s.data.role === "team") {
          s.emit("kicked" as never, err.message as never);
          s.data.teamId = undefined;
          s.data.role = undefined;
          s.leave(`room:${code}`);
        } else console.error(err);
      }
    }
  }

  function notify(code: string): void {
    if (pending.has(code)) return;
    pending.set(
      code,
      setTimeout(() => {
        pending.delete(code);
        void push(code);
      }, 25),
    );
  }

  function enter(socket: Socket<never, never, never, SocketData>, code: string, role: SocketData["role"], teamId?: number) {
    if (socket.data.code && socket.data.code !== code) socket.leave(`room:${socket.data.code}`);
    socket.data.role = role;
    socket.data.code = code;
    socket.data.teamId = teamId;
    socket.join(`room:${code}`);
    notify(code);
  }

  io.on("connection", (socket) => {
    const s = socket as unknown as Socket<never, never, never, SocketData>;
    const on = (event: string, handler: (payload: unknown, ack?: Ack) => void) =>
      socket.on(event as never, ((payload: unknown, ack?: Ack) => {
        try {
          handler(payload, typeof ack === "function" ? ack : undefined);
        } catch (err) {
          fail(typeof ack === "function" ? ack : undefined, err);
        }
      }) as never);

    on("host:join", (p, ack) => {
      if (!isHostHandshake(socket.handshake)) throw new GameError("Potrebna je prijava voditelja.");
      const code = codeSchema.parse((p as { code: string }).code);
      if (!getRoom(code)) throw new GameError("Soba ne postoji ili je zatvorena.");
      enter(s, code, "host");
      ack?.({ ok: true });
    });

    on("screen:join", (p, ack) => {
      const code = codeSchema.parse((p as { code: string }).code);
      if (!getRoom(code)) throw new GameError("Soba ne postoji ili je zatvorena.");
      enter(s, code, "screen");
      ack?.({ ok: true });
    });

    on("team:join", (p, ack) => {
      const { code, name } = z.object({ code: codeSchema, name: z.string().max(80) }).parse(p);
      const t = joinTeam(code, name);
      enter(s, code, "team", t.teamId);
      ack?.({ ok: true, token: t.token, teamId: t.teamId, name: t.name });
    });

    on("team:resume", (p, ack) => {
      const { code, token } = z.object({ code: codeSchema, token: z.string().min(10).max(100) }).parse(p);
      const t = resumeTeam(code, token);
      enter(s, code, "team", t.teamId);
      ack?.({ ok: true, teamId: t.teamId, name: t.name });
    });

    on("team:answer", (p, ack) => {
      if (s.data.role !== "team" || !s.data.code || !s.data.teamId) throw new GameError("Niste prijavljeni kao ekipa.");
      const a = z.object({ questionId: z.number().int(), text: z.string().max(400), bonusText: z.string().max(400).default("") }).parse(p);
      const saved = submitAnswer(s.data.code, s.data.teamId, a.questionId, a.text, a.bonusText);
      ack?.({ ok: true, answer: saved });
    });

    on("team:joker", (p, ack) => {
      if (s.data.role !== "team" || !s.data.code || !s.data.teamId) throw new GameError("Niste prijavljeni kao ekipa.");
      const a = z.object({ sectionId: z.number().int(), on: z.boolean() }).parse(p);
      teamJoker(s.data.code, s.data.teamId, a.sectionId, a.on);
      ack?.({ ok: true });
    });

    on("host:action", (p, ack) => {
      if (s.data.role !== "host" || !s.data.code || !isHostHandshake(socket.handshake)) throw new GameError("Samo voditelj.");
      hostAction(s.data.code, hostActionSchema.parse(p));
      ack?.({ ok: true });
    });

    // The TV screen may step the flow with the arrow keys, but only in a browser where the host is signed in.
    on("screen:step", (p, ack) => {
      if (s.data.role !== "screen" || !s.data.code || !isHostHandshake(socket.handshake)) throw new GameError("Samo voditelj.");
      const { dir } = z.object({ dir: z.enum(["next", "prev", "timer"]) }).parse(p);
      hostAction(s.data.code, dir === "timer" ? { type: "timerToggle" } : { type: dir });
      ack?.({ ok: true });
    });

    on("screen:status", (p, ack) => {
      if (s.data.role !== "screen" || !s.data.code) throw new GameError("Niste TV ekran.");
      s.data.tv = z.object({ armed: z.boolean(), mediaId: z.number().int().nullable(), playing: z.boolean() }).parse(p);
      notify(s.data.code);
      ack?.({ ok: true });
    });

    // The TV plays the current question's clip itself (Enter), so the host need not leave it.
    on("screen:media", (p, ack) => {
      if (s.data.role !== "screen" || !s.data.code || !isHostHandshake(socket.handshake)) throw new GameError("Samo voditelj.");
      const { mediaId, action } = z.object({ mediaId: z.number().int(), action: z.enum(["play", "pause", "stop"]) }).parse(p);
      hostAction(s.data.code, { type: "media", mediaId, action });
      ack?.({ ok: true });
    });

    socket.on("disconnect", () => {
      if (s.data.code) notify(s.data.code);
    });
  });

  return { notify };
}
