import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

export type AckResult<T = Record<string, unknown>> = ({ ok: true } & T) | { ok: false; error: string };

let shared: Socket | null = null;

export function getSocket(): Socket {
  // tryAllTransports: fall back to HTTP polling where a proxy blocks WebSocket (e.g. shared cPanel hosting).
  if (!shared) shared = io({ transports: ["websocket", "polling"], tryAllTransports: true, reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  return shared;
}

/**
 * The server checks the host cookie once, at handshake. After logging in or out the connection
 * must be re-established so the new cookie is seen; listeners stay attached to the same socket.
 */
export function reconnectSocket(): void {
  if (!shared) return;
  shared.disconnect();
  shared.connect();
}

export function emit<T = Record<string, unknown>>(event: string, payload: unknown): Promise<AckResult<T>> {
  return new Promise((resolve) => {
    getSocket()
      .timeout(8000)
      .emit(event, payload, (err: Error | null, res: AckResult<T>) => {
        if (err) resolve({ ok: false, error: "Server ne odgovara. Proverite vezu." });
        else resolve(res);
      });
  });
}

/**
 * Subscribes to role-specific views. `join` runs on every (re)connect, so a refresh or a dropped
 * connection puts the client back in the same room.
 */
export function useRoomView<V>(join: (() => Promise<AckResult>) | null): {
  view: V | null;
  connected: boolean;
  error: string | null;
  kicked: string | null;
  closed: boolean;
} {
  const [view, setView] = useState<V | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kicked, setKicked] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const joinRef = useRef(join);
  joinRef.current = join;

  useEffect(() => {
    if (!join) return;
    const s = getSocket();
    const doJoin = async () => {
      setConnected(true);
      const res = await joinRef.current?.();
      if (res && !res.ok) setError(res.error);
      else setError(null);
    };
    const onView = (v: V) => setView(v);
    const onDisconnect = () => setConnected(false);
    const onKicked = (msg: string) => setKicked(msg);
    const onClosed = () => setClosed(true);
    s.on("connect", doJoin);
    s.on("disconnect", onDisconnect);
    s.on("view", onView);
    s.on("kicked", onKicked);
    s.on("closed", onClosed);
    if (s.connected) void doJoin();
    return () => {
      s.off("connect", doJoin);
      s.off("disconnect", onDisconnect);
      s.off("view", onView);
      s.off("kicked", onKicked);
      s.off("closed", onClosed);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [join === null]);

  return { view, connected, error, kicked, closed };
}

/** Server clock offset so timers agree across devices. */
export function useNow(serverNow: number | undefined, tickMs = 250): number {
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (serverNow) offset.current = serverNow - Date.now();
  }, [serverNow]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}
