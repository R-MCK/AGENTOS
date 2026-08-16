import type { Pool, PoolClient } from "pg";
import { canonicalEvidenceDigest } from "../domain/admission-reviewer.js";
import type {
  AdmissionSnapshot,
  ControlPlaneEvent,
  EligibilityEpisode,
  JSONValue,
  LinearIssueObservation,
  ShadowDecision,
} from "../domain/factory-records.js";
import {
  controlPlaneEventID,
  episodeID,
  isoTimestamp,
  type AdmissionSnapshotID,
  type ShadowDecisionID,
} from "../domain/ids.js";
import { trackEpisode, type EpisodeTransition, type PollResult } from "../factory/episode-tracker.js";
import type { FactoryStore, ObserveIssueResult } from "./factory-store.js";

type PayloadRow<T> = Readonly<{ payload: T }>;
type EventRow = Readonly<{
  id: string;
  sequence: string;
  occurred_at: Date;
  kind: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: JSONValue;
  payload_digest: string;
}>;

/** PostgreSQL implementation of the canonical, shadow-only state boundary. */
export class PostgresFactoryStore implements FactoryStore {
  constructor(private readonly pool: Pool) {}

  async observeIssue(
    observation: LinearIssueObservation,
    poll: PollResult = { complete: true },
  ): Promise<ObserveIssueResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // A per-issue transaction lock also fences the no-open-row case, where
      // FOR UPDATE alone has no row to lock.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [observation.issueID]);

      const inserted = await client.query<PayloadRow<LinearIssueObservation>>(
        `INSERT INTO linear_issue_observations
          (issue_id, source_revision, observed_at, payload, payload_digest)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (issue_id, source_revision) DO NOTHING
         RETURNING payload`,
        [
          observation.issueID,
          observation.sourceRevision,
          observation.observedAt,
          JSON.stringify(observation),
          digest(observation),
        ],
      );

      if (inserted.rowCount === 0) {
        const canonical = await this.observationFor(client, observation.issueID, observation.sourceRevision);
        const episode = await this.currentEpisodeForUpdate(client, observation.issueID);
        await client.query("COMMIT");
        return {
          observation: canonical,
          episode,
          transition: episode === null
            ? { kind: "none", reason: "ineligible" }
            : { kind: "continue", episode },
        };
      }

      const active = await this.currentEpisodeForUpdate(client, observation.issueID);
      const previous = active ?? await this.latestEpisodeForUpdate(client, observation.issueID);
      const transition = trackEpisode(observation, previous, poll);
      const episode = await this.applyEpisodeTransition(client, observation, previous, transition);
      await client.query("COMMIT");
      return { observation, episode, transition };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async openEpisodes(): Promise<readonly EligibilityEpisode[]> {
    const result = await this.pool.query<PayloadRow<EligibilityEpisode>>(
      "SELECT payload FROM eligibility_episodes WHERE ended_at IS NULL ORDER BY issue_id, id",
    );
    return result.rows.map((row) => row.payload);
  }

  async recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<AdmissionSnapshot> {
    return this.recordCanonical(
      "admission_snapshots",
      snapshot,
      "admission_snapshot_recorded",
      "admission_snapshot",
      snapshot.id,
      snapshot.frozenAt,
      { snapshotID: snapshot.id, issueID: snapshot.issueID, episodeID: snapshot.episodeID },
    );
  }

  async admissionSnapshot(id: AdmissionSnapshotID): Promise<AdmissionSnapshot | null> {
    return this.readCanonical("admission_snapshots", id);
  }

  async recordShadowDecision(decision: ShadowDecision): Promise<ShadowDecision> {
    return this.recordCanonical(
      "shadow_decisions",
      decision,
      "shadow_decision_recorded",
      "shadow_decision",
      decision.id,
      decision.createdAt,
      { decisionID: decision.id, issueID: decision.issueID, episodeID: decision.episodeID },
    );
  }

  async shadowDecision(id: ShadowDecisionID): Promise<ShadowDecision | null> {
    return this.readCanonical("shadow_decisions", id);
  }

  async eventsAfter(sequence: number): Promise<readonly ControlPlaneEvent[]> {
    if (!Number.isSafeInteger(sequence) || sequence < 0) {
      throw new Error("event sequence must be a non-negative safe integer");
    }
    const result = await this.pool.query<EventRow>(
      `SELECT id, sequence, occurred_at, kind, aggregate_type, aggregate_id, payload, payload_digest
       FROM control_plane_events
       WHERE sequence > $1
       ORDER BY sequence ASC`,
      [sequence],
    );
    return result.rows.map(eventFromRow);
  }

  private async recordCanonical<T extends AdmissionSnapshot | ShadowDecision>(
    table: "admission_snapshots" | "shadow_decisions",
    record: T,
    eventKind: string,
    aggregateType: string,
    aggregateID: string,
    occurredAt: string,
    eventPayload: JSONValue,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<PayloadRow<T>>(
        `INSERT INTO ${table} (id, issue_id, episode_id, ${table === "admission_snapshots" ? "frozen_at" : "created_at"}, payload, payload_digest)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING payload`,
        [
          record.id,
          record.issueID,
          record.episodeID,
          occurredAt,
          JSON.stringify(record),
          digest(record),
        ],
      );
      if (inserted.rowCount === 1) {
        await this.appendEvent(client, eventKind, aggregateType, aggregateID, eventPayload);
        await client.query("COMMIT");
        return record;
      }

      const canonical = await this.readCanonicalWithClient<T>(client, table, record.id);
      await client.query("COMMIT");
      if (canonical === null) throw new Error(`canonical ${table} record was not found after conflict`);
      return canonical;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async readCanonical<T>(
    table: "admission_snapshots" | "shadow_decisions",
    id: string,
  ): Promise<T | null> {
    return this.readCanonicalWithClient<T>(this.pool, table, id);
  }

  private async readCanonicalWithClient<T>(
    client: Pool | PoolClient,
    table: "admission_snapshots" | "shadow_decisions",
    id: string,
  ): Promise<T | null> {
    const result = await client.query<PayloadRow<T>>(`SELECT payload FROM ${table} WHERE id = $1`, [id]);
    return result.rows[0]?.payload ?? null;
  }

  private async observationFor(
    client: PoolClient,
    issueID: string,
    sourceRevision: string,
  ): Promise<LinearIssueObservation> {
    const result = await client.query<PayloadRow<LinearIssueObservation>>(
      "SELECT payload FROM linear_issue_observations WHERE issue_id = $1 AND source_revision = $2",
      [issueID, sourceRevision],
    );
    const observation = result.rows[0]?.payload;
    if (observation === undefined) throw new Error("canonical observation was not found after conflict");
    return observation;
  }

  private async currentEpisodeForUpdate(
    client: PoolClient,
    issueID: string,
  ): Promise<EligibilityEpisode | null> {
    const result = await client.query<PayloadRow<EligibilityEpisode>>(
      `SELECT payload
       FROM eligibility_episodes
       WHERE issue_id = $1 AND ended_at IS NULL
       FOR UPDATE`,
      [issueID],
    );
    return result.rows[0]?.payload ?? null;
  }

  private async latestEpisodeForUpdate(
    client: PoolClient,
    issueID: string,
  ): Promise<EligibilityEpisode | null> {
    const result = await client.query<PayloadRow<EligibilityEpisode>>(
      `SELECT payload
       FROM eligibility_episodes
       WHERE issue_id = $1
       ORDER BY id DESC
       LIMIT 1
       FOR UPDATE`,
      [issueID],
    );
    return result.rows[0]?.payload ?? null;
  }

  private async episodeForUpdate(
    client: PoolClient,
    issueID: string,
    id: number,
  ): Promise<EligibilityEpisode | null> {
    const result = await client.query<PayloadRow<EligibilityEpisode>>(
      "SELECT payload FROM eligibility_episodes WHERE issue_id = $1 AND id = $2 FOR UPDATE",
      [issueID, id],
    );
    return result.rows[0]?.payload ?? null;
  }

  private async applyEpisodeTransition(
    client: PoolClient,
    observation: LinearIssueObservation,
    previous: EligibilityEpisode | null,
    transition: EpisodeTransition,
  ): Promise<EligibilityEpisode | null> {
    switch (transition.kind) {
      case "open": {
        const inserted = await client.query<PayloadRow<EligibilityEpisode>>(
          `INSERT INTO eligibility_episodes
            (issue_id, id, source_revision, started_at, ended_at, admission_key, payload, payload_digest)
           VALUES ($1, $2, $3, $4, NULL, $5, $6::jsonb, $7)
           ON CONFLICT (issue_id, id) DO NOTHING
           RETURNING payload`,
          [
            transition.episode.issueID,
            transition.episode.id,
            transition.episode.sourceRevision,
            transition.episode.startedAt,
            transition.episode.admissionKey,
            JSON.stringify(transition.episode),
            digest(transition.episode),
          ],
        );
        const episode = inserted.rows[0]?.payload
          ?? await this.episodeForUpdate(client, observation.issueID, transition.episode.id);
        if (episode === null) throw new Error("canonical episode was not found after conflict");
        if (inserted.rowCount === 1) {
          await this.appendEvent(client, "eligibility_episode_opened", "eligibility_episode", `${episode.issueID}:${episode.id}`, {
            episodeID: episode.id,
            issueID: episode.issueID,
            sourceRevision: episode.sourceRevision,
          });
        }
        return episode;
      }
      case "continue":
        return transition.episode;
      case "close": {
        if (previous === null) throw new Error("cannot close an absent eligibility episode");
        const closed: EligibilityEpisode = { ...previous, endedAt: isoTimestamp(transition.endedAt) };
        await client.query(
          `UPDATE eligibility_episodes
           SET ended_at = $1, payload = $2::jsonb, payload_digest = $3
           WHERE issue_id = $4 AND id = $5 AND ended_at IS NULL`,
          [closed.endedAt, JSON.stringify(closed), digest(closed), closed.issueID, closed.id],
        );
        await this.appendEvent(client, "eligibility_episode_closed", "eligibility_episode", `${closed.issueID}:${closed.id}`, {
          episodeID: closed.id,
          issueID: closed.issueID,
          sourceRevision: observation.sourceRevision,
        });
        return closed;
      }
      case "none":
        return previous;
    }
  }

  private async appendEvent(
    client: PoolClient,
    kind: string,
    aggregateType: string,
    aggregateID: string,
    payload: JSONValue,
  ): Promise<void> {
    const sequenceResult = await client.query<{ sequence: string }>(
      "SELECT nextval('control_plane_event_sequence')::text AS sequence",
    );
    const sequence = sequenceResult.rows[0]?.sequence;
    if (sequence === undefined) throw new Error("database did not return an event sequence");
    await client.query(
      `INSERT INTO control_plane_events
        (sequence, id, occurred_at, kind, aggregate_type, aggregate_id, payload, payload_digest)
       VALUES ($1, $2, now(), $3, $4, $5, $6::jsonb, $7)`,
      [sequence, controlPlaneEventID(`event-${sequence}`), kind, aggregateType, aggregateID, JSON.stringify(payload), digest(payload)],
    );
  }
}

function digest(value: unknown): string {
  return canonicalEvidenceDigest(value);
}

function eventFromRow(row: EventRow): ControlPlaneEvent {
  const sequence = Number(row.sequence);
  if (!Number.isSafeInteger(sequence)) throw new Error("database event sequence exceeds safe integer range");
  return {
    id: controlPlaneEventID(row.id),
    sequence,
    occurredAt: isoTimestamp(row.occurred_at.toISOString()),
    kind: row.kind,
    aggregateType: row.aggregate_type,
    aggregateID: row.aggregate_id,
    payload: row.payload,
    payloadDigest: row.payload_digest,
  };
}
