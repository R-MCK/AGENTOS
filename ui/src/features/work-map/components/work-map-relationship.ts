import type { GraphEdge } from "../domain/graph"

export const workMapRelationshipLabel: Readonly<Record<GraphEdge["relationship"], string>> = {
  contains: "contains",
  executes: "executes",
  delegates_to: "delegates to",
  evaluates: "evaluates",
  produces: "produces",
  blocks: "blocks",
  waits_on: "waits on",
  hands_off_to: "hands off to",
}
