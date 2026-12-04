/**
 * Team workload from JobTread time entries (pure).
 *
 * "Overworked" is a business rule that is expected to change, so it lives in one place:
 * WORKLOAD_POLICY below, overridable per deployment with environment variables and per
 * question through the tool's arguments.
 */

export type WorkloadPolicy = {
  /** Hours in one week above which the week counts as over the limit. */
  weeklyHoursLimit: number;
  /** Consecutive over-limit weeks that make someone "overworked". */
  consecutiveWeeks: number;
  /** Weeks run Monday–Sunday in this time zone. */
  timeZone: string;
};

export const DEFAULT_WORKLOAD_POLICY: WorkloadPolicy = {
  weeklyHoursLimit: 40,
  consecutiveWeeks: 2,
  timeZone: "America/Los_Angeles",
};

/** Policy with env overrides (BAXTER_OVERWORK_WEEKLY_HOURS / BAXTER_OVERWORK_CONSECUTIVE_WEEKS). */
export function workloadPolicy(
  env: Record<string, string | undefined> = process.env,
  overrides: Partial<WorkloadPolicy> = {},
): WorkloadPolicy {
  const num = (v: string | undefined) => {
    const n = Number(v);
    return v && Number.isFinite(n) && n > 0 ? n : undefined;
  };
  return {
    weeklyHoursLimit:
      overrides.weeklyHoursLimit ??
      num(env.BAXTER_OVERWORK_WEEKLY_HOURS) ??
      DEFAULT_WORKLOAD_POLICY.weeklyHoursLimit,
    consecutiveWeeks: Math.round(
      overrides.consecutiveWeeks ??
        num(env.BAXTER_OVERWORK_CONSECUTIVE_WEEKS) ??
        DEFAULT_WORKLOAD_POLICY.consecutiveWeeks,
    ),
    timeZone: overrides.timeZone ?? DEFAULT_WORKLOAD_POLICY.timeZone,
  };
}

export type TimeEntryInput = {
  minutes: number;
  startedAt: string;
  endedAt: string | null;
  userId: string | null;
  userName: string | null;
  jobName: string | null;
};

/** Local calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Monday (YYYY-MM-DD) of the week containing a local date. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/** First moment to fetch so `fullWeeks` complete weeks plus the current week are covered. */
export function windowStart(now: Date, fullWeeks: number, timeZone: string): string {
  const monday = weekStart(localDate(now.toISOString(), timeZone));
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7 * fullWeeks);
  // Start a day early so a time-zone offset can't drop Monday-morning entries.
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString();
}

export type PersonWorkload = {
  name: string;
  weeks: { weekStart: string; hours: number; partial: boolean; overLimit: boolean }[];
  totalHours: number;
  /** Longest run of consecutive over-limit weeks ending at the most recent full week. */
  currentOverLimitStreak: number;
  overworked: boolean;
  jobs: { job: string; hours: number }[];
  clockedInNow: boolean;
};

export type WorkloadReport = {
  policy: WorkloadPolicy;
  weeks: { weekStart: string; partial: boolean }[];
  people: PersonWorkload[];
  overworked: string[];
  entriesCounted: number;
};

const h = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

export function analyzeWorkload(input: {
  entries: TimeEntryInput[];
  now: Date;
  fullWeeks: number;
  policy: WorkloadPolicy;
}): WorkloadReport {
  const { policy, now } = input;
  const current = weekStart(localDate(now.toISOString(), policy.timeZone));
  const weeks: { weekStart: string; partial: boolean }[] = [];
  for (let i = input.fullWeeks; i >= 0; i--) {
    const d = new Date(`${current}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7 * i);
    weeks.push({ weekStart: d.toISOString().slice(0, 10), partial: i === 0 });
  }
  const weekSet = new Set(weeks.map((w) => w.weekStart));

  type Acc = {
    name: string;
    byWeek: Map<string, number>;
    byJob: Map<string, number>;
    open: boolean;
  };
  const people = new Map<string, Acc>();
  let counted = 0;
  for (const e of input.entries) {
    const key = e.userId ?? e.userName ?? "unknown";
    const wk = weekStart(localDate(e.startedAt, policy.timeZone));
    if (!weekSet.has(wk)) continue;
    const p =
      people.get(key) ??
      people
        .set(key, {
          name: e.userName ?? "Unknown",
          byWeek: new Map(),
          byJob: new Map(),
          open: false,
        })
        .get(key)!;
    if (!e.endedAt) p.open = true;
    const minutes = e.minutes || 0;
    if (!minutes) continue;
    counted++;
    p.byWeek.set(wk, (p.byWeek.get(wk) ?? 0) + minutes);
    const job = e.jobName ?? "No job";
    p.byJob.set(job, (p.byJob.get(job) ?? 0) + minutes);
  }

  const out: PersonWorkload[] = [...people.values()].map((p) => {
    const ws = weeks.map((w) => {
      const hours = h(p.byWeek.get(w.weekStart) ?? 0);
      return {
        weekStart: w.weekStart,
        hours,
        partial: w.partial,
        overLimit: hours > policy.weeklyHoursLimit,
      };
    });
    // Streak counts back from the latest full week; the current week extends it only once
    // it is already over the limit.
    let streak = 0;
    const full = ws.filter((w) => !w.partial);
    for (let i = full.length - 1; i >= 0 && full[i]!.overLimit; i--) streak++;
    const cur = ws.find((w) => w.partial);
    if (cur?.overLimit) streak++;
    return {
      name: p.name,
      weeks: ws,
      totalHours: h([...p.byWeek.values()].reduce((s, m) => s + m, 0)),
      currentOverLimitStreak: streak,
      overworked: streak >= policy.consecutiveWeeks,
      jobs: [...p.byJob.entries()]
        .map(([job, m]) => ({ job, hours: h(m) }))
        .sort((a, b) => b.hours - a.hours)
        .slice(0, 6),
      clockedInNow: p.open,
    };
  });
  out.sort(
    (a, b) =>
      Number(b.overworked) - Number(a.overworked) ||
      b.currentOverLimitStreak - a.currentOverLimitStreak ||
      b.totalHours - a.totalHours,
  );
  return {
    policy,
    weeks,
    people: out,
    overworked: out.filter((p) => p.overworked).map((p) => p.name),
    entriesCounted: counted,
  };
}
