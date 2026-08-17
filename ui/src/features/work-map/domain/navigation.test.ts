import { describe, expect, it } from "vitest";
import { keyboardDestination } from "./navigation";

describe("keyboardDestination", () => {
  it("chooses the nearest connected node in the requested direction with stable-ID ties", () => {
    const positions = { selected: { x: 0, y: 0 }, zeta: { x: 30, y: 0 }, alpha: { x: 30, y: 999 }, behind: { x: -1, y: 0 }, disconnected: { x: 1, y: 0 } };
    const edges = [{ sourceID: "selected", targetID: "zeta" }, { sourceID: "alpha", targetID: "selected" }, { sourceID: "selected", targetID: "behind" }];

    expect(keyboardDestination("selected", "right", positions, edges)).toBe("alpha");
    expect(keyboardDestination("selected", "left", positions, edges)).toBe("behind");
    expect(keyboardDestination("selected", "down", positions, edges)).toBe("alpha");
    expect(keyboardDestination("missing", "right", positions, edges)).toBeNull();
  });
});
