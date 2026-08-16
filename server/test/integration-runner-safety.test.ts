import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { assertIsolatedFactoryDatabaseName, assertLocalIntegrationDatabaseUrl } from "./support/postgres.js";

const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
const integrationConfigPath = fileURLToPath(new URL("../vitest.integration.config.ts", import.meta.url));

describe("integration test safety", () => {
  it("uses an integration-only Vitest config so a supplied file is the only target", async () => {
    const packageJson = JSON.parse(await readFile(packagePath, "utf8")) as { scripts: Record<string, string> };
    const config = await readFile(integrationConfigPath, "utf8");

    expect(packageJson.scripts["test:integration"]).toBe("vitest run --config vitest.integration.config.ts");
    expect(config).toContain('include: ["test/integration/**/*.test.ts", "test/acceptance/**/*.test.ts"]');
    expect(config).toContain("fileParallelism: false");
  });

  it("refuses the configured agentos database as an integration reset target", () => {
    expect(() => assertIsolatedFactoryDatabaseName("agentos")).toThrow(/isolated test database/);
    expect(() => assertIsolatedFactoryDatabaseName("agentos_test_postgres_0123456789abcdef0123456789abcdef")).not.toThrow();
    expect(() => assertLocalIntegrationDatabaseUrl("postgresql://agentos:agentos@127.0.0.1:55432/agentos")).not.toThrow();
    expect(() => assertLocalIntegrationDatabaseUrl("postgresql://agentos:agentos@example.com/agentos")).toThrow(/local compose/);
  });
});
