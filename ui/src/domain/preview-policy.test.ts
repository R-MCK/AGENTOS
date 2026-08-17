import { describe, expect, it } from "vitest";
import { createShadowControlPlaneFixture, createWorkMapBudgetFixture } from "@/data/control-plane-fixtures";
import { controlPlanePolicy } from "./preview-policy";

describe("control-plane preview policy", () => {
  it("keeps fixture labels distinct from a canonical read-only FileCopia shadow", () => {
    const fixture = createShadowControlPlaneFixture();
    const canonical = structuredClone(fixture);
    canonical.source.kind = "factory_shadow";

    expect(controlPlanePolicy(fixture).sourceLabel).toBe("Repository fixture — FileCopia shadow");
    expect(controlPlanePolicy(canonical).sourceLabel).toBe("Canonical FileCopia shadow — read-only");
    expect(controlPlanePolicy(canonical).authorityLabel).toBe("Read-only canonical shadow; mutations are disabled");
    expect(controlPlanePolicy(canonical).bannerCopy).toContain("declared canonical source");
    expect(controlPlanePolicy(createWorkMapBudgetFixture()).sourceLabel).toBe("Repository fixture — Work Map budget");
  });
});
