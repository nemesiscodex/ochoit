import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import alchemy from "alchemy/cloudflare/tanstack-start";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// `alchemy dev` and `alchemy deploy` write this file. Without it, plain `vite dev` still runs on a fresh clone.
const hasAlchemyConfig = existsSync(fileURLToPath(new URL(".alchemy/local/wrangler.jsonc", import.meta.url)));

export default defineConfig(({ mode }) => {
  const usesAlchemy = mode !== "test" && hasAlchemyConfig;

  return {
    plugins: [
      tsconfigPaths(),
      tailwindcss(),
      tanstackStart(),
      viteReact(),
      ...(usesAlchemy ? [alchemy()] : []),
    ],
    server: {
      port: 3001,
    },
    worker: {
      format: "es",
    },
    test: {
      environment: "jsdom",
      globals: true,
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
      setupFiles: ["./src/test-setup.ts"],
    },
  };
});
