import "server-only";

import { agentDb } from "@/lib/agents/store";
import type { MonitoringCheck } from "./types";
import type { FindingCandidate, MonitoringContext } from "../types";

/**
 * JobTread sync health: flags enabled datasets that have failed or gone stale so a broken
 * grant key can't silently freeze Baxter's JobTread data (it did for 11 days in Nov 2026).
 */

export type SyncEntityState = {
  entity: string;
  enabled: boolean;
  status: string | null;
  last_success_at: string | null;
  last_error: string | null;
};

/** Datasets nearly every JobTread answer depends on. */
const CORE = new Set(["jobs", "documents", "cost_items", "custom_fields"]);
export const STALE_HOURS = 30;

/** Errors that mean JobTread returned nothing for the organization — usually a dead grant. */
const ACCESS_LOST =
  /returned no |reading '(jobs|documents|costGroups|customFields)'|AUTH_FAILED|grant/i;

export function evaluateJobTreadSync(rows: SyncEntityState[], now: Date): FindingCandidate | null {
  const problems = rows
    .filter((r) => r.enabled)
    .map((r) => {
      const ageHours = r.last_success_at
        ? (now.getTime() - new Date(r.last_success_at).getTime()) / 3_600_000
        : null;
      const failing = r.status === "failed" || r.status === "permission_blocked";
      const stale = ageHours === null || ageHours > STALE_HOURS;
      return failing || stale
        ? {
            entity: r.entity,
            status: r.status,
            lastSuccessAt: r.last_success_at,
            hoursSinceSuccess: ageHours === null ? null : Math.round(ageHours),
            error: r.last_error?.slice(0, 160) ?? null,
          }
        : null;
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);
  if (!problems.length) return null;

  const coreDown = problems.some((p) => CORE.has(p.entity));
  const accessLost = problems.some((p) => p.error && ACCESS_LOST.test(p.error));
  const oldest = Math.max(...problems.map((p) => p.hoursSinceSuccess ?? 0));
  return {
    checkKey: "jobtread-sync-health",
    dedupeKey: "jobtread_sync:unhealthy",
    severity: coreDown ? "critical" : "warning",
    entityType: "feed",
    title: `JobTread sync failing for ${problems.length} dataset${problems.length === 1 ? "" : "s"}${
      oldest
        ? ` (last success ${Math.round(oldest / 24)} day${Math.round(oldest / 24) === 1 ? "" : "s"} ago)`
        : ""
    }`,
    evidence: { problems },
    recommendation: accessLost
      ? "JobTread returned no data for the organization, which usually means the grant key lost access (its user left the organization, or it expired after 3 months unused). A JobTread admin creates a new grant under Settings → API and updates JOBTREAD_GRANT_KEY in Vercel."
      : "Open Reports → Data settings → Sync to see the error, then run the dataset again.",
  };
}

export const jobTreadSyncHealthCheck: MonitoringCheck = {
  key: "jobtread-sync-health",
  description: "Alert when the JobTread data sync fails or goes stale",

  async run(_ctx: MonitoringContext) {
    const rows = await agentDb()
      .select<SyncEntityState>("jt_sync_entities", {
        columns: "entity, enabled, status, last_success_at, last_error",
      })
      .catch(() => null);
    if (!rows)
      return { candidates: [], incomplete: true, incompleteReason: "jt_sync_entities unreadable" };
    const finding = evaluateJobTreadSync(rows, new Date());
    return { candidates: finding ? [finding] : [], recordsEvaluated: rows.length };
  },
};
