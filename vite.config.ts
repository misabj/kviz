import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiPort = Number(process.env.PORT ?? 3000);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": `http://localhost:${apiPort}`,
      "/socket.io": { target: `http://localhost:${apiPort}`, ws: true },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
