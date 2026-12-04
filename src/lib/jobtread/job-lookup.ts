/**
 * Resolve a job from how people say it in Slack ("the Kelley job", "Kelly", "L01-25036").
 * Pure: callers pass the candidate list (the synced jt_jobs cache, or a live JobTread list).
 */

export type JobCandidate = {
  id: string;
  name: string;
  number: string | null;
  closedOn: string | null;
  address?: string | null;
};

export type JobMatch =
  | { status: "found"; job: JobCandidate }
  | { status: "ambiguous"; matches: JobCandidate[] }
  | { status: "not_found" };

const FILLER = /\b(the|job|project|jobs|projects|adu|for|on)\b/g;

export function normalizeJobQuery(q: string, stripFiller = true): string {
  const lower = q.toLowerCase().replace(/['’]s\b/g, "");
  return (stripFiller ? lower.replace(FILLER, " ") : lower)
    .replace(/[^a-z0-9-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

/** Prefer open jobs when the same name matches an open and a closed job. */
function narrow(list: JobCandidate[]): JobMatch | null {
  if (list.length === 1) return { status: "found", job: list[0]! };
  if (list.length > 1) {
    const open = list.filter((j) => !j.closedOn);
    if (open.length === 1) return { status: "found", job: open[0]! };
    return { status: "ambiguous", matches: list.slice(0, 10) };
  }
  return null;
}

export function matchJob(query: string, jobs: JobCandidate[]): JobMatch {
  const raw = query.trim().toLowerCase();
  const byNumber = jobs.filter((j) => j.number && j.number.toLowerCase() === raw);
  if (byNumber.length) return narrow(byNumber)!;
  const byId = jobs.filter((j) => j.id.toLowerCase() === raw);
  if (byId.length === 1) return { status: "found", job: byId[0]! };

  // Job names keep words like "ADU" ("Smith ADU" ≠ "Smith"); only the question is trimmed.
  const name = (j: JobCandidate) => normalizeJobQuery(j.name, false);
  const full = normalizeJobQuery(query, false);
  const fullExact = narrow(jobs.filter((j) => name(j) === full));
  if (fullExact) return fullExact;

  const q = normalizeJobQuery(query);
  if (!q) return { status: "not_found" };
  const exact = narrow(jobs.filter((j) => name(j) === q));
  if (exact) return exact;
  // Spelling slips ("Kelly" for "Kelley"): one edit for short names, two for longer ones.
  const limit = q.length >= 7 ? 2 : 1;
  const near = jobs.filter((j) => editDistance(name(j), q) <= limit);
  // A loose match must not hide a near-exact one: "Kelly" could mean "Kelly, Dana and Greg"
  // or "Kelley", so ask rather than answer about the wrong job.
  const withNear = (list: JobCandidate[]): JobMatch | null => {
    const found = narrow(list);
    if (found?.status !== "found") return found;
    const others = near.filter((j) => j.id !== found.job.id && !j.closedOn);
    return others.length
      ? { status: "ambiguous", matches: [found.job, ...others].slice(0, 10) }
      : found;
  };
  // Whole-word match ("kelley" in "Kelley Garage").
  const word = new RegExp(`(^| )${q.replace(/[-]/g, "\\-")}( |$)`);
  const words = withNear(jobs.filter((j) => word.test(name(j))));
  if (words) return words;
  const partial = withNear(jobs.filter((j) => q.length >= 3 && name(j).includes(q)));
  if (partial) return partial;
  const fuzzy = jobs.filter((j) =>
    name(j)
      .split(" ")
      .some((t) => editDistance(t, q) <= limit),
  );
  return narrow(fuzzy) ?? { status: "not_found" };
}
