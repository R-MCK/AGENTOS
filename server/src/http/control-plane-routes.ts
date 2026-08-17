import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ControlPlaneProjector } from "../control-plane/control-plane-projector.js";
import {
  CONTROL_PLANE_EVENT_PAGE_LIMIT,
  CONTROL_PLANE_MEDIA_TYPE,
  type ControlPlaneEventPageV1,
  type ControlPlaneEventV1,
  type ControlPlaneSnapshotV1,
} from "../domain/control-plane-read-model.js";
import type { ControlPlaneEvent } from "../domain/factory-records.js";
import type { FactoryStore } from "../store/factory-store.js";
import type { FactoryRoutesOptions } from "./factory-routes.js";

type EventQuery = Readonly<{ after?: string; limit?: string }>;

/**
 * A deliberately unauthenticated, local-development inspection channel.
 * Bootstrap owns whether this is registered; the route itself never widens it.
 */
export function registerControlPlaneRoutes(app: FastifyInstance, options: FactoryRoutesOptions): void {
  const now = options.now ?? (() => new Date().toISOString());

  app.get("/v1/control-plane/snapshot", { exposeHeadRoute: false }, async (request, reply) => {
    if (rejectUnsupportedVendorVersion(request, reply)) return;
    const snapshot: ControlPlaneSnapshotV1 = ControlPlaneProjector.project(
      await options.store.readControlPlaneSource(),
      now(),
    );
    return sendControlPlane(reply, snapshot);
  });

  app.get<{ Querystring: EventQuery }>("/v1/control-plane/events", { exposeHeadRoute: false }, async (request, reply) => {
    if (rejectUnsupportedVendorVersion(request, reply)) return;
    const after = parseAfter(request.query.after);
    if (after === null) return reply.code(400).send({ error: "after_must_be_non_negative_integer" });
    const limit = parseLimit(request.query.limit);
    if (limit === null) return reply.code(400).send({ error: "limit_must_be_between_1_and_250" });

    const ordered = await orderedUniqueEvents(options.store, after, limit + 1);
    const pageEvents = ordered.slice(0, limit);
    const nextAfter = pageEvents.at(-1)?.sequence ?? after;
    const gapDetected = hasGap(pageEvents, after);
    const page: ControlPlaneEventPageV1 = {
      schema: "agentos.control-plane.events",
      version: 1,
      events: pageEvents.map(invalidation),
      after,
      nextAfter,
      hasMore: ordered.length > limit,
      gapDetected,
      reconnectRequired: gapDetected,
    };
    return sendControlPlane(reply, page);
  });
}

function sendControlPlane<T>(reply: FastifyReply, body: T): T {
  reply
    .header("Cache-Control", "no-store")
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Type", CONTROL_PLANE_MEDIA_TYPE);
  return reply.send(body) as T;
}

function rejectUnsupportedVendorVersion(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!unsupportedVendorVersion(request.headers.accept)) return false;
  void reply.code(406).send({ error: "unsupported_control_plane_version" });
  return true;
}

function unsupportedVendorVersion(accept: string | undefined): boolean {
  if (accept === undefined) return false;
  return accept.split(",").some((entry) => {
    const [rawMediaType, ...parameters] = entry.split(";");
    const mediaType = rawMediaType.trim().toLowerCase();
    if (mediaType !== "application/vnd.agentos.control-plane+json") return false;
    const version = parameters
      .map(parseAcceptParameter)
      .find((parameter): parameter is Readonly<{ key: "v"; value: string }> => parameter?.key === "v")?.value;
    return version !== undefined && version !== "1";
  });
}

function parseAcceptParameter(parameter: string): Readonly<{ key: string; value: string }> | null {
  const separator = parameter.indexOf("=");
  if (separator === -1) return null;
  const key = parameter.slice(0, separator).trim().toLowerCase();
  const rawValue = parameter.slice(separator + 1).trim();
  const value = rawValue.startsWith('"') && rawValue.endsWith('"')
    ? rawValue.slice(1, -1).trim()
    : rawValue;
  return { key, value };
}

function parseAfter(value: string | undefined): number | null {
  if (value === undefined || value === "") return 0;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseLimit(value: string | undefined): number | null {
  if (value === undefined || value === "") return CONTROL_PLANE_EVENT_PAGE_LIMIT;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= CONTROL_PLANE_EVENT_PAGE_LIMIT ? parsed : null;
}

/**
 * Store implementations normally enforce unique event sequences. This bounded
 * defensive scan keeps an adapter's duplicate raw records from concealing a
 * later invalidation when the transport page is smaller than the raw page.
 */
async function orderedUniqueEvents(
  store: FactoryStore,
  after: number,
  requiredUniqueEvents: number,
): Promise<readonly ControlPlaneEvent[]> {
  const unique = new Map<number, ControlPlaneEvent>();
  let scanAfter = after;

  for (let request = 0; request < requiredUniqueEvents && unique.size < requiredUniqueEvents; request += 1) {
    const batch = [...await store.eventsAfter(scanAfter, requiredUniqueEvents)]
      .filter(event => event.sequence > scanAfter)
      .sort((left, right) => left.sequence - right.sequence);
    const lastSequence = batch.at(-1)?.sequence;
    if (lastSequence === undefined || lastSequence <= scanAfter) break;
    for (const event of batch) {
      if (!unique.has(event.sequence)) unique.set(event.sequence, event);
    }
    scanAfter = lastSequence;
  }
  return [...unique.values()].sort((left, right) => left.sequence - right.sequence);
}

function invalidation(event: ControlPlaneEvent): ControlPlaneEventV1 {
  return {
    sequence: event.sequence,
    occurredAt: event.occurredAt,
    kind: "projection_invalidated",
  };
}

function hasGap(events: readonly ControlPlaneEvent[], after: number): boolean {
  let expected = after + 1;
  for (const event of events) {
    if (event.sequence !== expected) return true;
    expected += 1;
  }
  return false;
}
