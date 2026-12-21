import type { SqlViewName } from "./personal/contracts.js";

/**
 * The data surface (plugin data surface, Phase B; docs/ui-plugins.md "The
 * record, through SQL"): a read-only SQL query over VERSIONED VIEWS of the
 * app's own record. The views are the published contract - the tables keep
 * migrating underneath, and only `src/core/storage/views.ts` writes view
 * SQL - and a plugin names them exactly (`v_usage_v1`): there is no plain
 * name and no aliasing (captain's B5 b). A view whose shape has to break
 * ships as the next `_vN` beside the old one, which stays published for two
 * releases; an additive change keeps the name and bumps `v_version_v1`'s
 * minor.
 *
 * This file is the wire half both sides agree on: the names, the caps, the
 * request and answer schemas, the refusal codes. The engine that enforces
 * them - read-only connection, authorizer, caps - is the core's
 * (`src/core/sql/`), and the public types are the personal contract's
 * (`src/shared/personal/contracts.ts`), which is what an extension author
 * reads.
 */

/** Every view this version publishes, in the order the docs list them. */
export const SQL_VIEWS = [
  "v_version_v1",
  "v_tasks_v1",
  "v_task_events_v1",
  "v_usage_v1",
  "v_feed_v1",
  "v_quota_windows_v1",
  "v_routing_v1",
  "v_placements_v1",
  "v_projects_v1",
  "v_repos_v1",
  "v_task_time_v1",
] as const satisfies readonly SqlViewName[];

export function isPublishedView(name: string): name is SqlViewName {
  return (SQL_VIEWS as readonly string[]).includes(name);
}
