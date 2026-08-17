import type { Pool, PoolClient } from "pg";
import { canonicalEvidenceDigest } from "../domain/admission-reviewer.js";
import type {
  AdmissionSnapshot,
  ControlPlaneEvent,
  EligibilityEpisode,
  FactorySourcePoll,
  JSONValue,
  LinearIssueObservation,
  ShadowDecision,
  ShadowEvaluation,
} from "../domain/factory-records.js";
import {
  controlPlaneEventID,
  isoTimestamp,
  type AdmissionSnapshotID,
  type ISOTimestamp,
  type LinearIssueID,
  type ShadowDecisionID,
  type ShadowEvaluationID,
} from "../domain/ids.js";
import { trackEpisode, type EpisodeTransition, type PollResult } from "../factory/episode-tracker.js";
import {
  MAX_OBSERVATION_ISSUES,
  MAX_STORE_EVENT_READ,
  type CanonicalRecord,
  type ControlPlaneJoinFailure,
  type ControlPlaneProjectionSource,
  type ControlPlaneProjectionSourceRow,
  type FactoryStore,
  type FactorySnapshotRead,
  type ObserveIssueResult,
  type PollExecutionLease,
} from "./factory-store.js";

type PayloadRow<T> = Readonly<{ payload: T; payload_digest: string }>;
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

const FACTORY_POLL_LOCK_KEY_1 = 1_635_776_253;
const FACTORY_POLL_LOCK_KEY_2 = -915_274_631;

// The PostgreSQL advisory lock fences other processes. This synchronous gate
// prevents a second poll in this process from ever entering pg-pool's wait
// queue while the first poll owns its dedicated advisory-lock session.
let pollLeaseAcquisitionOrHoldInProgress = false;

function poolCannotProvidePollLeaseImmediately(pool: Pool): boolean {
  return pool.waitingCount > 0 || (pool.idleCount === 0 && pool.totalCount >= pool.options.max);
}

/** PostgreSQL implementation of the canonical, shadow-only state boundary. */
export class PostgresFactoryStore implements FactoryStore {
  constructor(private readonly pool: Pool) {}

  async tryAcquirePollExecutionLease(): Promise<PollExecutionLease | null> {
    if (pollLeaseAcquisitionOrHoldInProgress) return null;
    pollLeaseAcquisitionOrHoldInProgress = true;

    if (poolCannotProvidePollLeaseImmediately(this.pool)) {
      pollLeaseAcquisitionOrHoldInProgress = false;
      return null;
    }

    let client: PoolClient | undefined;
    try {
      client = await this.pool.connect();
      const result = await client.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock($1::integer, $2::integer) AS acquired",
        [FACTORY_POLL_LOCK_KEY_1, FACTORY_POLL_LOCK_KEY_2],
      );
      const acquired = result.rows[0]?.acquired;
      if (acquired !== true) {
        client.release();
        pollLeaseAcquisitionOrHoldInProgress = false;
        return null;
      }
    } catch (error) {
      client?.release(error instanceof Error ? error : new Error("poll execution lease acquisition failed"));
      pollLeaseAcquisitionOrHoldInProgress = false;
      throw error;
    }

    if (client === undefined) {
      pollLeaseAcquisitionOrHoldInProgress = false;
      throw new Error("poll execution lease client was not acquired");
    }
    const leaseClient = client;

    let released = false;
    return {
      release: async () => {
        if (released) return;
        released = true;
        try {
          const result = await leaseClient.query<{ released: boolean }>(
            "SELECT pg_advisory_unlock($1::integer, $2::integer) AS released",
            [FACTORY_POLL_LOCK_KEY_1, FACTORY_POLL_LOCK_KEY_2],
          );
          if (result.rows[0]?.released !== true) {
            throw new Error("poll execution lease was not held by its owning session");
          }
          leaseClient.release();
        } catch (error) {
          leaseClient.release(error instanceof Error ? error : new Error("poll execution lease release failed"));
          throw error;
        } finally {
          pollLeaseAcquisitionOrHoldInProgress = false;
        }
      },
    };
  }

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

      const observationDigest = digest(observation);
      const inserted = await client.query<PayloadRow<LinearIssueObservation>>(
        `INSERT INTO linear_issue_observations
          (issue_id, source_revision, observed_at, payload, payload_digest)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (issue_id, source_revision) DO NOTHING
         RETURNING payload, payload_digest`,
        [
          observation.issueID,
          observation.sourceRevision,
          observation.observedAt,
          JSON.stringify(observation),
          observationDigest,
        ],
      );

      if (inserted.rowCount === 0) {
        const canonical = await this.observationFor(client, observation.issueID, observation.sourceRevision);
        if (canonical.payloadDigest !== observationDigest) {
          throw new Error("canonical observation identifier was reused with a different payload digest");
        }
        const active = await this.currentEpisodeForUpdate(client, canonical.value.issueID);
        const previous = active ?? await this.latestEpisodeForUpdate(client, canonical.value.issueID);
        const transition = trackEpisode(canonical.value, previous?.value ?? null, poll);
        const episode = await this.applyEpisodeTransition(client, canonical.value, previous, transition);
        await client.query("COMMIT");
        return {
          observation: canonical,
          episode,
          transition,
        };
      }

      const active = await this.currentEpisodeForUpdate(client, observation.issueID);
      const previous = active ?? await this.latestEpisodeForUpdate(client, observation.issueID);
      const transition = trackEpisode(observation, previous?.value ?? null, poll);
      const episode = await this.applyEpisodeTransition(client, observation, previous, transition);
      await client.query("COMMIT");
      const canonicalObservation = inserted.rows[0];
      if (canonicalObservation === undefined) throw new Error("canonical observation was not returned after insert");
      return { observation: canonicalFromRow(canonicalObservation), episode, transition };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async reconcileCompletePoll(
    presentIssueIDs: readonly LinearIssueID[],
    completedAt: ISOTimestamp,
  ): Promise<void> {
    const present = new Set(presentIssueIDs);
    if (present.size !== presentIssueIDs.length || [...present].some((issueID) => issueID.length === 0)) {
      throw new Error("complete poll reconciliation requires unique non-empty issue IDs");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const open = await client.query<PayloadRow<EligibilityEpisode>>(
        `SELECT payload, payload_digest
         FROM eligibility_episodes
         WHERE ended_at IS NULL
         ORDER BY issue_id ASC, id ASC
         FOR UPDATE`,
      );
      for (const row of open.rows) {
        const episode = canonicalFromRow(row).value;
        if (present.has(episode.issueID)) continue;
        const closed: EligibilityEpisode = { ...episode, endedAt: completedAt };
        const updated = await client.query(
          `UPDATE eligibility_episodes
           SET ended_at = $1, payload = $2::jsonb, payload_digest = $3
           WHERE issue_id = $4 AND id = $5 AND ended_at IS NULL`,
          [closed.endedAt, JSON.stringify(closed), digest(closed), closed.issueID, closed.id],
        );
        if (updated.rowCount !== 1) throw new Error("open eligibility episode changed during complete poll reconciliation");
        await this.appendEvent(client, "eligibility_episode_closed", "eligibility_episode", `${closed.issueID}:${closed.id}`, {
          episodeID: closed.id,
          issueID: closed.issueID,
          sourceRevision: closed.sourceRevision,
          reason: "absent_from_complete_poll",
        });
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]> {
    const result = await this.pool.query<PayloadRow<EligibilityEpisode>>(
      "SELECT payload, payload_digest FROM eligibility_episodes WHERE ended_at IS NULL ORDER BY issue_id, id",
    );
    return result.rows.map(canonicalFromRow);
  }

  async openEpisodeCount(): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM eligibility_episodes WHERE ended_at IS NULL",
    );
    const raw = result.rows[0]?.count;
    return parseSafeCount(raw, "database returned an invalid open episode count");
  }

  async readSnapshot(): Promise<FactorySnapshotRead> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const evaluationResult = await client.query<PayloadRow<ShadowEvaluation>>(
        "SELECT payload, payload_digest FROM shadow_evaluations ORDER BY materialization_sequence DESC LIMIT 1",
      );
      const evaluationRow = evaluationResult.rows[0];
      const evaluation = evaluationRow === undefined ? null : canonicalFromRow(evaluationRow);
      const decisions = evaluation === null
        ? []
        : (await client.query<PayloadRow<ShadowDecision>>(
          "SELECT payload, payload_digest FROM shadow_decisions WHERE evaluation_id = $1 ORDER BY evaluation_position ASC",
          [evaluation.value.id],
        )).rows.map(canonicalFromRow);
      const openCountResult = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM eligibility_episodes WHERE ended_at IS NULL",
      );
      const openCount = parseSafeCount(openCountResult.rows[0]?.count, "database returned an invalid open episode count");
      const cursorResult = await client.query<{ sequence: string | null }>(
        "SELECT max(sequence)::text AS sequence FROM control_plane_events",
      );
      const lastSequence = parseSafeCount(cursorResult.rows[0]?.sequence ?? "0", "database returned an invalid event sequence");
      await client.query("COMMIT");
      return { evaluation, decisions, openEpisodeCount: openCount, lastSequence };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async readControlPlaneSource(): Promise<ControlPlaneProjectionSource> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const sourcePollResult = await client.query<PayloadRow<FactorySourcePoll>>(
        "SELECT payload, payload_digest FROM factory_source_polls ORDER BY created_at DESC, id DESC LIMIT 1",
      );
      const sourcePollRow = sourcePollResult.rows[0];
      const sourcePoll = sourcePollRow === undefined ? null : canonicalFromRow(sourcePollRow);
      const completeSourcePollResult = await client.query<PayloadRow<FactorySourcePoll>>(
        "SELECT payload, payload_digest FROM factory_source_polls WHERE complete = true ORDER BY created_at DESC, id DESC LIMIT 1",
      );
      const completeSourcePollRow = completeSourcePollResult.rows[0];
      const completeSourcePoll = completeSourcePollRow === undefined ? null : canonicalFromRow(completeSourcePollRow);

      const evaluation = completeSourcePoll?.value.evaluationID === null || completeSourcePoll === null
        ? null
        : await this.readCanonicalWithClient<ShadowEvaluation>(client, "shadow_evaluations", completeSourcePoll.value.evaluationID);
      const decisions = evaluation === null
        ? []
        : (await client.query<PayloadRow<ShadowDecision>>(
          "SELECT payload, payload_digest FROM shadow_decisions WHERE evaluation_id = $1 ORDER BY evaluation_position ASC",
          [evaluation.value.id],
        )).rows.map(canonicalFromRow);

      const rows: ControlPlaneProjectionSourceRow[] = [];
      for (const decision of decisions) {
        const admissionSnapshot = await this.readCanonicalWithClient<AdmissionSnapshot>(
          client,
          "admission_snapshots",
          decision.value.admissionSnapshotID,
        );
        if (admissionSnapshot === null) {
          rows.push({
            decision,
            admissionSnapshot: null,
            observation: null,
            joinFailure: controlPlaneJoinFailure("missing_admission_snapshot", {
              evaluationID: decision.value.evaluationID,
              decisionID: decision.value.id,
              admissionSnapshotID: decision.value.admissionSnapshotID,
            }),
          });
          continue;
        }

        const observation = await this.readObservationWithClient(
          client,
          admissionSnapshot.value.issueID,
          admissionSnapshot.value.sourceRevision,
        );
        rows.push({
          decision,
          admissionSnapshot,
          observation,
          joinFailure: observation === null
            ? controlPlaneJoinFailure("missing_observation", {
              evaluationID: decision.value.evaluationID,
              decisionID: decision.value.id,
              admissionSnapshotID: admissionSnapshot.value.id,
              issueID: admissionSnapshot.value.issueID,
              sourceRevision: admissionSnapshot.value.sourceRevision,
            })
            : null,
        });
      }

      const openCountResult = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM eligibility_episodes WHERE ended_at IS NULL",
      );
      const openEpisodeCount = parseSafeCount(
        openCountResult.rows[0]?.count,
        "database returned an invalid open episode count",
      );
      const cursorResult = await client.query<{ sequence: string | null }>(
        "SELECT max(sequence)::text AS sequence FROM control_plane_events",
      );
      const asOfSequence = parseSafeCount(
        cursorResult.rows[0]?.sequence ?? "0",
        "database returned an invalid event sequence",
      );
      await client.query("COMMIT");
      return { sourcePoll, completeSourcePoll, evaluation, rows, openEpisodeCount, asOfSequence };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>> {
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

  async admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null> {
    return this.readCanonical("admission_snapshots", id);
  }

  async recordIncompleteSourcePoll(poll: FactorySourcePoll): Promise<CanonicalRecord<FactorySourcePoll>> {
    assertSourcePoll(poll, false);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<PayloadRow<FactorySourcePoll>>(
        `INSERT INTO factory_source_polls
          (id, observed_at, complete, evaluation_id, payload, payload_digest)
         VALUES ($1, $2, false, NULL, $3::jsonb, $4)
         ON CONFLICT (id) DO NOTHING
         RETURNING payload, payload_digest`,
        [poll.id, poll.observedAt, JSON.stringify(poll), digest(poll)],
      );
      const canonical = inserted.rowCount === 1
        ? canonicalFromRow(inserted.rows[0]!)
        : await this.requireMatchingCanonical<FactorySourcePoll>(client, "factory_source_polls", poll.id, digest(poll));
      if (inserted.rowCount === 1) {
        await this.appendEvent(client, "factory_source_poll_recorded", "factory_source_poll", poll.id, {
          pollID: poll.id,
          complete: false,
          observedAt: poll.observedAt,
          observedIssueCount: poll.observedIssueCount,
        });
      }
      await client.query("COMMIT");
      return canonical;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async recordShadowEvaluation(
    evaluation: ShadowEvaluation,
    decisions: readonly ShadowDecision[],
    poll: FactorySourcePoll,
  ): Promise<CanonicalRecord<ShadowEvaluation>> {
    if (decisions.length !== evaluation.admissionSnapshotIDs.length) {
      throw new Error("a complete shadow evaluation must contain exactly one decision for every admission snapshot");
    }
    assertSourcePoll(poll, true);
    if (poll.evaluationID !== evaluation.id) {
      throw new Error("complete source poll must reference its shadow evaluation");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await this.assertEvaluationSnapshotsExist(client, evaluation.admissionSnapshotIDs);
      const inserted = await client.query<PayloadRow<ShadowEvaluation>>(
        `INSERT INTO shadow_evaluations (id, evaluated_at, capacity, payload, payload_digest)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (id) DO NOTHING
         RETURNING payload, payload_digest`,
        [evaluation.id, evaluation.evaluatedAt, evaluation.capacity, JSON.stringify(evaluation), digest(evaluation)],
      );
      const canonical = inserted.rowCount === 1
        ? canonicalFromRow(inserted.rows[0]!)
        : await this.requireMatchingCanonical<ShadowEvaluation>(client, "shadow_evaluations", evaluation.id, digest(evaluation));
      if (inserted.rowCount === 1) {
        await this.appendEvent(client, "shadow_evaluation_recorded", "shadow_evaluation", evaluation.id, {
          evaluationID: evaluation.id,
          capacity: evaluation.capacity,
        });
      }
      const pollInserted = await client.query<PayloadRow<FactorySourcePoll>>(
          `INSERT INTO factory_source_polls
            (id, observed_at, complete, evaluation_id, payload, payload_digest)
           VALUES ($1, $2, true, $3, $4::jsonb, $5)
           ON CONFLICT (id) DO NOTHING
           RETURNING payload, payload_digest`,
          [poll.id, poll.observedAt, poll.evaluationID, JSON.stringify(poll), digest(poll)],
        );
      if (pollInserted.rowCount === 0) {
        await this.requireMatchingCanonical<FactorySourcePoll>(client, "factory_source_polls", poll.id, digest(poll));
      } else {
        await this.appendEvent(client, "factory_source_poll_recorded", "factory_source_poll", poll.id, {
          pollID: poll.id,
          complete: true,
          observedAt: poll.observedAt,
          observedIssueCount: poll.observedIssueCount,
          evaluationID: evaluation.id,
        });
      }
      for (const [position, decision] of decisions.entries()) {
        this.assertDecisionMatchesEvaluation(evaluation, decision, position);
        const result = await client.query<PayloadRow<ShadowDecision>>(
          `INSERT INTO shadow_decisions
            (id, evaluation_id, admission_snapshot_id, evaluation_position, issue_id, episode_id, created_at, payload, payload_digest)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
           ON CONFLICT (id) DO NOTHING
           RETURNING payload, payload_digest`,
          [decision.id, decision.evaluationID, decision.admissionSnapshotID, position, decision.issueID, decision.episodeID, decision.createdAt, JSON.stringify(decision), digest(decision)],
        );
        if (result.rowCount === 0) {
          await this.requireMatchingCanonical<ShadowDecision>(client, "shadow_decisions", decision.id, digest(decision));
        } else {
          await this.appendEvent(client, "shadow_decision_recorded", "shadow_decision", decision.id, {
            evaluationID: decision.evaluationID,
            decisionID: decision.id,
            snapshotID: decision.admissionSnapshotID,
            issueID: decision.issueID,
            episodeID: decision.episodeID,
          });
        }
      }
      await client.query("COMMIT");
      return canonical;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async latestSourcePoll(): Promise<CanonicalRecord<FactorySourcePoll> | null> {
    const result = await this.pool.query<PayloadRow<FactorySourcePoll>>(
      "SELECT payload, payload_digest FROM factory_source_polls ORDER BY created_at DESC, id DESC LIMIT 1",
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  async latestCompleteShadowEvaluation(): Promise<CanonicalRecord<ShadowEvaluation> | null> {
    const result = await this.pool.query<PayloadRow<ShadowEvaluation>>(
      "SELECT payload, payload_digest FROM shadow_evaluations ORDER BY materialization_sequence DESC LIMIT 1",
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  async shadowDecisionsForEvaluation(evaluationID: ShadowEvaluationID): Promise<readonly CanonicalRecord<ShadowDecision>[]> {
    const result = await this.pool.query<PayloadRow<ShadowDecision>>(
      "SELECT payload, payload_digest FROM shadow_decisions WHERE evaluation_id = $1 ORDER BY evaluation_position ASC",
      [evaluationID],
    );
    return result.rows.map(canonicalFromRow);
  }

  async shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null> {
    return this.readCanonical("shadow_decisions", id);
  }

  async issueObservation(issueID: LinearIssueID, sourceRevision: string): Promise<CanonicalRecord<LinearIssueObservation> | null> {
    const result = await this.pool.query<PayloadRow<LinearIssueObservation>>(
      "SELECT payload, payload_digest FROM linear_issue_observations WHERE issue_id = $1 AND source_revision = $2",
      [issueID, sourceRevision],
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  async latestIssueObservations(issueIDs: readonly LinearIssueID[]): Promise<readonly CanonicalRecord<LinearIssueObservation>[]> {
    if (issueIDs.length > MAX_OBSERVATION_ISSUES) {
      throw new Error(`observation issue query exceeds ${MAX_OBSERVATION_ISSUES} issues`);
    }
    if (issueIDs.length === 0) return [];
    const result = await this.pool.query<PayloadRow<LinearIssueObservation>>(
      `SELECT DISTINCT ON (issue_id) payload, payload_digest
       FROM linear_issue_observations
       WHERE issue_id = ANY($1::text[])
       ORDER BY issue_id, observed_at DESC, source_revision DESC`,
      [issueIDs],
    );
    return result.rows.map(canonicalFromRow);
  }

  async eventsAfter(sequence: number, limit = MAX_STORE_EVENT_READ): Promise<readonly ControlPlaneEvent[]> {
    if (!Number.isSafeInteger(sequence) || sequence < 0) {
      throw new Error("event sequence must be a non-negative safe integer");
    }
    assertEventReadLimit(limit);
    const result = await this.pool.query<EventRow>(
      `SELECT id, sequence, occurred_at, kind, aggregate_type, aggregate_id, payload, payload_digest
       FROM control_plane_events
       WHERE sequence > $1
       ORDER BY sequence ASC
       LIMIT $2`,
      [sequence, limit],
    );
    return result.rows.map(eventFromRow);
  }

  async recentEvents(limit = MAX_STORE_EVENT_READ): Promise<readonly ControlPlaneEvent[]> {
    assertEventReadLimit(limit);
    const result = await this.pool.query<EventRow>(
      `SELECT id, sequence, occurred_at, kind, aggregate_type, aggregate_id, payload, payload_digest
       FROM control_plane_events
       ORDER BY sequence DESC
       LIMIT $1`,
      [limit],
    );
    return result.rows.map(eventFromRow).reverse();
  }

  private async recordCanonical<T extends AdmissionSnapshot | ShadowDecision>(
    table: "admission_snapshots" | "shadow_decisions",
    record: T,
    eventKind: string,
    aggregateType: string,
    aggregateID: string,
    occurredAt: string,
    eventPayload: JSONValue,
  ): Promise<CanonicalRecord<T>> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<PayloadRow<T>>(
        `INSERT INTO ${table} (id, issue_id, episode_id, ${table === "admission_snapshots" ? "frozen_at" : "created_at"}, payload, payload_digest)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING payload, payload_digest`,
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
        const canonical = inserted.rows[0];
        if (canonical === undefined) throw new Error(`canonical ${table} record was not returned after insert`);
        return canonicalFromRow(canonical);
      }

      const canonical = await this.requireMatchingCanonical<T>(client, table, record.id, digest(record));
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
    table: "admission_snapshots" | "shadow_decisions" | "factory_source_polls",
    id: string,
  ): Promise<CanonicalRecord<T> | null> {
    return this.readCanonicalWithClient<T>(this.pool, table, id);
  }

  private async readCanonicalWithClient<T>(
    client: Pool | PoolClient,
    table: "admission_snapshots" | "shadow_decisions" | "shadow_evaluations" | "factory_source_polls",
    id: string,
  ): Promise<CanonicalRecord<T> | null> {
    const result = await client.query<PayloadRow<T>>(`SELECT payload, payload_digest FROM ${table} WHERE id = $1`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  private async requireMatchingCanonical<T>(
    client: Pool | PoolClient,
    table: "admission_snapshots" | "shadow_decisions" | "shadow_evaluations" | "factory_source_polls",
    id: string,
    expectedDigest: string,
  ): Promise<CanonicalRecord<T>> {
    const canonical = await this.readCanonicalWithClient<T>(client, table, id);
    if (canonical === null) throw new Error(`canonical ${table} record was not found after conflict`);
    if (canonical.payloadDigest !== expectedDigest) {
      throw new Error(`canonical ${table} ID conflict has a different payload digest`);
    }
    return canonical;
  }

  private async assertEvaluationSnapshotsExist(client: PoolClient, snapshotIDs: readonly string[]): Promise<void> {
    if (new Set(snapshotIDs).size !== snapshotIDs.length) throw new Error("shadow evaluation admission snapshots must be unique");
    const result = await client.query<{ id: string }>(
      "SELECT id FROM admission_snapshots WHERE id = ANY($1::text[])",
      [snapshotIDs],
    );
    if (result.rowCount !== snapshotIDs.length) throw new Error("shadow evaluation references a missing admission snapshot");
  }

  private assertDecisionMatchesEvaluation(evaluation: ShadowEvaluation, decision: ShadowDecision, position: number): void {
    if (decision.evaluationID !== evaluation.id || evaluation.admissionSnapshotIDs[position] !== decision.admissionSnapshotID) {
      throw new Error("shadow decision does not match its evaluation's exact ordered admission snapshot");
    }
  }

  private async observationFor(
    client: PoolClient,
    issueID: string,
    sourceRevision: string,
  ): Promise<CanonicalRecord<LinearIssueObservation>> {
    const result = await client.query<PayloadRow<LinearIssueObservation>>(
      "SELECT payload, payload_digest FROM linear_issue_observations WHERE issue_id = $1 AND source_revision = $2",
      [issueID, sourceRevision],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error("canonical observation was not found after conflict");
    return canonicalFromRow(row);
  }

  private async readObservationWithClient(
    client: Pool | PoolClient,
    issueID: string,
    sourceRevision: string,
  ): Promise<CanonicalRecord<LinearIssueObservation> | null> {
    const result = await client.query<PayloadRow<LinearIssueObservation>>(
      "SELECT payload, payload_digest FROM linear_issue_observations WHERE issue_id = $1 AND source_revision = $2",
      [issueID, sourceRevision],
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  private async currentEpisodeForUpdate(
    client: PoolClient,
    issueID: string,
  ): Promise<CanonicalRecord<EligibilityEpisode> | null> {
    const result = await client.query<PayloadRow<EligibilityEpisode>>(
      `SELECT payload, payload_digest
       FROM eligibility_episodes
       WHERE issue_id = $1 AND ended_at IS NULL
       FOR UPDATE`,
      [issueID],
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  private async latestEpisodeForUpdate(
    client: PoolClient,
    issueID: string,
  ): Promise<CanonicalRecord<EligibilityEpisode> | null> {
    const result = await client.query<PayloadRow<EligibilityEpisode>>(
      `SELECT payload, payload_digest
       FROM eligibility_episodes
       WHERE issue_id = $1
       ORDER BY id DESC
       LIMIT 1
       FOR UPDATE`,
      [issueID],
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  private async episodeForUpdate(
    client: PoolClient,
    issueID: string,
    id: number,
  ): Promise<CanonicalRecord<EligibilityEpisode> | null> {
    const result = await client.query<PayloadRow<EligibilityEpisode>>(
      "SELECT payload, payload_digest FROM eligibility_episodes WHERE issue_id = $1 AND id = $2 FOR UPDATE",
      [issueID, id],
    );
    const row = result.rows[0];
    return row === undefined ? null : canonicalFromRow(row);
  }

  private async applyEpisodeTransition(
    client: PoolClient,
    observation: LinearIssueObservation,
    previous: CanonicalRecord<EligibilityEpisode> | null,
    transition: EpisodeTransition,
  ): Promise<CanonicalRecord<EligibilityEpisode> | null> {
    switch (transition.kind) {
      case "open": {
        const inserted = await client.query<PayloadRow<EligibilityEpisode>>(
          `INSERT INTO eligibility_episodes
            (issue_id, id, source_revision, started_at, ended_at, admission_key, payload, payload_digest)
           VALUES ($1, $2, $3, $4, NULL, $5, $6::jsonb, $7)
           ON CONFLICT (issue_id, id) DO NOTHING
           RETURNING payload, payload_digest`,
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
        const row = inserted.rows[0];
        const episode = row === undefined
          ? await this.episodeForUpdate(client, observation.issueID, transition.episode.id)
          : canonicalFromRow(row);
        if (episode === null) throw new Error("canonical episode was not found after conflict");
        if (inserted.rowCount === 1) {
          await this.appendEvent(client, "eligibility_episode_opened", "eligibility_episode", `${episode.value.issueID}:${episode.value.id}`, {
            episodeID: episode.value.id,
            issueID: episode.value.issueID,
            sourceRevision: episode.value.sourceRevision,
          });
        }
        return episode;
      }
      case "continue":
        return previous ?? { value: transition.episode, payloadDigest: digest(transition.episode) };
      case "close": {
        if (previous === null) throw new Error("cannot close an absent eligibility episode");
        const closed: EligibilityEpisode = { ...previous.value, endedAt: isoTimestamp(transition.endedAt) };
        const payloadDigest = digest(closed);
        await client.query(
          `UPDATE eligibility_episodes
           SET ended_at = $1, payload = $2::jsonb, payload_digest = $3
           WHERE issue_id = $4 AND id = $5 AND ended_at IS NULL`,
          [closed.endedAt, JSON.stringify(closed), payloadDigest, closed.issueID, closed.id],
        );
        await this.appendEvent(client, "eligibility_episode_closed", "eligibility_episode", `${closed.issueID}:${closed.id}`, {
          episodeID: closed.id,
          issueID: closed.issueID,
          sourceRevision: observation.sourceRevision,
        });
        return { value: closed, payloadDigest };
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
      `UPDATE control_plane_event_cursor_metadata
       SET next_sequence = next_sequence + 1
       WHERE singleton = true
       RETURNING (next_sequence - 1)::text AS sequence`,
    );
    const sequence = sequenceResult.rows[0]?.sequence;
    if (sequence === undefined) throw new Error("database did not return a transactional event cursor");
    await client.query(
      `INSERT INTO control_plane_events
        (sequence, id, occurred_at, kind, aggregate_type, aggregate_id, payload, payload_digest)
       VALUES ($1, $2, now(), $3, $4, $5, $6::jsonb, $7)`,
      [sequence, controlPlaneEventID(`event-${sequence}`), kind, aggregateType, aggregateID, JSON.stringify(payload), digest(payload)],
    );
  }
}

function assertSourcePoll(poll: FactorySourcePoll, expectedComplete: boolean): void {
  if (poll.scope !== "filecopia") throw new Error("source poll scope must be filecopia");
  if (poll.complete !== expectedComplete) throw new Error("source poll completeness does not match its persistence path");
  if (poll.complete !== (poll.evaluationID !== null)) {
    throw new Error("source poll completeness must match its evaluation link");
  }
  if (poll.id.trim().length === 0) throw new Error("source poll ID must not be empty");
  if (!Number.isSafeInteger(poll.observedIssueCount) || poll.observedIssueCount < 0) {
    throw new Error("source poll issue count must be a non-negative safe integer");
  }
  if (!/^[a-f0-9]{64}$/.test(poll.observationSetDigest)) {
    throw new Error("source poll observation-set digest must be lowercase SHA-256 hex");
  }
}

function digest(value: unknown): string {
  return canonicalEvidenceDigest(value);
}

function controlPlaneJoinFailure(
  kind: ControlPlaneJoinFailure["kind"],
  canonicalJoinIdentity: object,
): ControlPlaneJoinFailure {
  return { kind, digest: digest({ kind, ...canonicalJoinIdentity }) };
}

function canonicalFromRow<T>(row: PayloadRow<T>): CanonicalRecord<T> {
  return { value: row.payload, payloadDigest: row.payload_digest };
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

function assertEventReadLimit(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_STORE_EVENT_READ) {
    throw new Error(`event read limit must be between 1 and ${MAX_STORE_EVENT_READ}`);
  }
}

function parseSafeCount(raw: string | undefined, message: string): number {
  const value = raw === undefined ? NaN : Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(message);
  return value;
}
