import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import { config, lanCandidates, publicBase, resolvePublicHost } from "./config.ts";
import { db } from "./db/db.ts";
import { initRooms } from "./game/room.ts";
import { api } from "./http/routes.ts";
import { attachRealtime } from "./realtime.ts";

// node:sqlite prints an experimental warning on every start; it is expected.
process.removeAllListeners("warning");

if (!config.hostPassword) {
  console.warn("UPOZORENJE: HOST_PASSWORD nije podešen u .env — prijava voditelja neće raditi.");
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", false);
app.use(express.json({ limit: "100kb" }));
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});
app.use("/api", api);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Nepoznata ruta." });
});

const dist = path.resolve("dist");
if (fs.existsSync(path.join(dist, "index.html"))) {
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  // Link previews need an absolute image URL; PUBLIC_URL (the tunnel) or the LAN address.
  const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  app.get("/{*splat}", (_req, res) => {
    res.type("html").setHeader("Cache-Control", "no-cache");
    // Read per request so a fresh `npm run build` shows up on F5 without restarting the server.
    const page = fs.readFileSync(path.join(dist, "index.html"), "utf8");
    res.send(page.replaceAll("__OG_BASE__", attr(publicBase())));
  });
}

const server = http.createServer(app);
const { notify } = attachRealtime(server);
initRooms(db(), notify);

server.listen(config.port, "0.0.0.0", async () => {
  config.publicHost = await resolvePublicHost(config.port);
  const base = publicBase();
  if (config.publicUrl) console.log(`Javna adresa (PUBLIC_URL): ${config.publicUrl} — lokalno: http://${config.publicHost}:${config.port}`);
  console.log(`To je samo igra radi na ${base}`);
  console.log(`  Voditelj:  ${base}/host`);
  console.log(`  TV ekran:  ${base}/tv/<KOD>`);
  console.log(`  Telefoni:  ${base}/p/<KOD>  (ili skenirajte QR kod)`);
  const others = lanCandidates().filter((a) => a !== config.publicHost);
  if (others.length && !process.env.PUBLIC_HOST) {
    console.log(`  Ostale adrese: ${others.join(", ")}  (izbor: PUBLIC_HOST u .env)`);
  }
});
