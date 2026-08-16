import { describe, expect, it } from "vitest";
import { trackEpisode } from "../../src/factory/episode-tracker.js";
import { episodeID, isoTimestamp, issueID } from "../../src/domain/ids.js";
import { issue, poll } from "../support/factory-fixtures.js";

describe("eligibility episode tracker", () => {
  it("opens episode one on the first eligible observation", () => {
    const transition = trackEpisode(issue(), null, poll());

    expect(transition).toMatchObject({
      kind: "open",
      episode: {
        id: 1,
        issueID: issueID("issue-1"),
        sourceRevision: "rev-1",
        startedAt: isoTimestamp("2026-08-16T09:00:00.000Z"),
        endedAt: null,
        admissionKey: "linear:issue-1:1",
      },
    });
  });

  it("continues one active episode across repeated eligible polls", () => {
    const first = trackEpisode(issue(), null, poll());
    if (first.kind !== "open") throw new Error("expected open transition");

    const continued = trackEpisode(
      issue({ sourceRevision: "rev-2", observedAt: isoTimestamp("2026-08-16T09:01:00.000Z") }),
      first.episode,
      poll(),
    );

    expect(continued).toEqual({ kind: "continue", episode: first.episode });
  });

  it("closes an active episode when complete polling observes ineligibility", () => {
    const first = trackEpisode(issue(), null, poll());
    if (first.kind !== "open") throw new Error("expected open transition");

    expect(trackEpisode(
      issue({ labels: [], observedAt: isoTimestamp("2026-08-16T09:02:00.000Z") }),
      first.episode,
      poll(),
    )).toEqual({
      kind: "close",
      episodeID: first.episode.id,
      endedAt: isoTimestamp("2026-08-16T09:02:00.000Z"),
    });
  });

  it("opens episode two after a closed episode becomes eligible again", () => {
    const previous = {
      id: episodeID(1),
      issueID: issueID("issue-1"),
      sourceRevision: "rev-1",
      startedAt: isoTimestamp("2026-08-16T09:00:00.000Z"),
      endedAt: isoTimestamp("2026-08-16T09:02:00.000Z"),
      admissionKey: "linear:issue-1:1",
    } as const;

    const transition = trackEpisode(
      issue({ sourceRevision: "rev-3", observedAt: isoTimestamp("2026-08-16T09:03:00.000Z") }),
      previous,
      poll(),
    );

    expect(transition).toMatchObject({ kind: "open", episode: { id: 2 } });
  });

  it("does not close an episode after a failed or truncated poll", () => {
    const previous = trackEpisode(issue(), null, poll());
    if (previous.kind !== "open") throw new Error("expected open transition");

    expect(trackEpisode(
      issue({ labels: [], observedAt: isoTimestamp("2026-08-16T09:02:00.000Z") }),
      previous.episode,
      poll({ complete: false }),
    )).toEqual({ kind: "none", reason: "poll_incomplete" });
  });
});
