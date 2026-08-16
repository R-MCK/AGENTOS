import { describe, expect, it } from "vitest";
import { migrationDatabaseUrl } from "../src/store/migrate.js";

describe("migration CLI database target guard", () => {
  it("fails closed before connection when DATABASE_URL is absent", () => {
    expect(() => migrationDatabaseUrl({})).toThrow(/DATABASE_URL is required/i);
  });

  it("allows a guarded agentos_test target without non-test opt-in", () => {
    expect(migrationDatabaseUrl({
      DATABASE_URL: "postgresql://agentos:agentos@127.0.0.1:55432/agentos_test_migrate_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    })).toContain("agentos_test_migrate_");
  });

  it("rejects an explicit non-test target without the exact opt-in", () => {
    expect(() => migrationDatabaseUrl({
      DATABASE_URL: "postgresql://agentos:agentos@127.0.0.1:55432/agentos",
      AGENTOS_FACTORY_MIGRATION_NON_TEST_OPT_IN: "yes",
    })).toThrow(/non-test opt-in/i);
  });

  it("allows an explicit non-test target only with the exact opt-in", () => {
    expect(migrationDatabaseUrl({
      DATABASE_URL: "postgresql://agentos:agentos@127.0.0.1:55432/reviewed_factory_target",
      AGENTOS_FACTORY_MIGRATION_NON_TEST_OPT_IN: "I_UNDERSTAND_THIS_IS_A_NON_TEST_DATABASE",
    })).toContain("reviewed_factory_target");
  });
});
