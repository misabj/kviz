import { defineConfig, devices } from "@playwright/test";

const PILOT = process.env.PILOT_DIR ?? "C:/Users/Milos/Downloads/Kvizovi/Kviz na slovo - 5. mart 2020";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure" },
  // No WebGL in the test browser: the 3D presenters fall back to the drawn ones. Software-rendered
  // 3D on every TV and host preview slows the run enough to break the timer-driven steps.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--disable-3d-apis"] } } }],
  webServer: {
    command: `npx tsx server/import/cli.ts "${PILOT}" && npx tsx server/index.ts`,
    url: "http://localhost:3100/api/host/me",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: "3100",
      DATA_DIR: "./data-test",
      HOST_PASSWORD: "test-lozinka",
      ARCHIVE_DIR: "C:/Users/Milos/Downloads/Kvizovi",
      PUBLIC_HOST: "localhost",
    },
  },
});
