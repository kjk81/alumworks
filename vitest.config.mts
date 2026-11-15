import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const here = (p: string) => resolve(import.meta.dirname, p);

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/(.*)$/, replacement: `${here("src")}/$1` },
      { find: /^server-only$/, replacement: here("tests/setup/server-only.ts") },
    ],
  },
  test: {
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "src/app/actions/**", "src/app/api/**", "src/app/onboarding/actions.ts", "src/app/auth/**", "src/proxy.ts"],
      exclude: ["src/lib/supabase/client.ts", "src/lib/db.ts", "src/lib/types.ts", "src/lib/models.ts"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
          setupFiles: ["tests/setup/unit.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          environment: "node",
          globalSetup: ["tests/db/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
