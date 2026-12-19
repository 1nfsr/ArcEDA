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
  // MCP Live Watch sends workspace-wide events. Give its two clients a separate backend.
  webServer: [0, 1].flatMap((index) => {
    const api = 8001 + index;
    const web = 5174 + index;
    const prefix = index ? "e2e_mcp" : "e2e";
    const output = "node_modules/.cache/" + prefix;
    return [
      {
        command:
          `ARCEDA_AUTH_MODE=none ` +
          `ARCEDA_DATABASE_URL="sqlite:///${repoRoot}/data/${prefix}_test.db" ` +
          `ARCEDA_STORAGE_DIR="${repoRoot}/data/${prefix}_storage" ` +
          `ARCEDA_PLUGINS_DIRS='["${repoRoot}/plugins"]' ` +
          `ARCEDA_ALLOWED_ORIGINS='["http://127.0.0.1:${web}","http://localhost:${web}"]' ` +
          `uv run uvicorn arceda_server.api.app:app --host 127.0.0.1 --port ${api}`,
        cwd: repoRoot,
        url: `http://127.0.0.1:${api}/health`,
        reuseExistingServer: false,
        timeout: 30_000,
      },
      {
        // Serve an immutable test build without dev HMR or writes to the user's dist.
        command: `pnpm exec vite build --outDir ${output} && VITE_API_PROXY_TARGET=http://127.0.0.1:${api} pnpm exec vite preview --outDir ${output} --strictPort --port ${web} --host 127.0.0.1`,
        cwd: import.meta.dirname,
        url: `http://127.0.0.1:${web}`,
        reuseExistingServer: false,
        timeout: 30_000,
      },
    ];
  }),
});
