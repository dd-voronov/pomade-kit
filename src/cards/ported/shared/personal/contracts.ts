// --- the app's own record, through SQL -------------------------------------

/**
 * The published views of the app's own record: what `manifest.json` `sql`
 * may name, and the only names a query can reach. Each name carries its
 * version, and a query names it exactly - there is no plain `v_usage`. A
 * view whose shape has to break ships as the next `_vN` beside the old one,
 * which stays for two releases; adding a column never changes the name.
 */
export type SqlViewName =
  | "v_version_v1"
  | "v_tasks_v1"
  | "v_task_events_v1"
  | "v_usage_v1"
  | "v_feed_v1"
  | "v_quota_windows_v1"
  | "v_routing_v1"
  | "v_placements_v1"
  | "v_projects_v1"
  | "v_repos_v1"
  | "v_task_time_v1";
