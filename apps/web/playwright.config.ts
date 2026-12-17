import path from "node:path";
import { defineConfig } from "@playwright/test";

const repoRoot = path.resolve(import.meta.dirname, "../..");

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:5174",
    channel: "chromium",
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
  webServer: [
    {
      command:
        `ARCEDA_AUTH_MODE=none ` +
        `ARCEDA_DATABASE_URL="sqlite:///${repoRoot}/data/e2e_test.db" ` +
        `ARCEDA_STORAGE_DIR="${repoRoot}/data/e2e_storage" ` +
        `ARCEDA_PLUGINS_DIRS='["${repoRoot}/plugins"]' ` +
        `ARCEDA_ALLOWED_ORIGINS='["http://127.0.0.1:5174","http://localhost:5174"]' ` +
        `uv run uvicorn arceda_server.api.app:app --host 127.0.0.1 --port 8001`,
      cwd: repoRoot,
      url: "http://127.0.0.1:8001/health",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: "VITE_API_PROXY_TARGET=http://127.0.0.1:8001 pnpm exec vite --port 5174 --host 127.0.0.1",
      cwd: import.meta.dirname,
      url: "http://127.0.0.1:5174",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
