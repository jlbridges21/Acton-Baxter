/**
 * Day 7 acceptance test (Sam Agent Build Roadmap; Operating Brief "Opening QA backlog"):
 * "Sam must reproduce every open flag from the files in the package."
 *
 * The package's extracted features are kept as a fixture so the test runs anywhere. When the
 * package folder is present ("Sam HR Bot/"), the scan is re-run from the real files and must
 * match the fixture; set UPDATE_HR_KIT_SCAN=1 to rewrite the fixture after a package change.
 * EVAL_REPORT_PATH writes the full flag report as JSON.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LEVEL_RANK,
  parseBacklog,
  parseRegister,
  parseRules,
  parseTasks,
  type QaLevel,
} from "@/lib/hr-kit/model";
import { scanPackageFolder, type PackageScan } from "@/lib/hr-kit/package-scan";
import {
  BACKLOG_SUBJECTS,
  backlogClearances,
  DEFAULT_FACTS,
  evaluateAll,
  flagSubjects,
  type QaContext,
  type QaFlag,
} from "@/lib/hr-kit/qa";
import {
  SEED_BACKLOG,
  SEED_OFFBOARDING_TASKS,
  SEED_ONBOARDING_TASKS,
  SEED_REGISTER,
  SEED_RULES,
} from "@/lib/hr-kit/seed.generated";

const PACKAGE_ROOT = "Sam HR Bot";
const FIXTURE = "src/lib/hr-kit/seed-scan.json";

const register = parseRegister(SEED_REGISTER).rows;
const rules = parseRules(SEED_RULES).rules;
const backlog = parseBacklog(SEED_BACKLOG);
const tasks = [
  ...parseTasks(SEED_ONBOARDING_TASKS).tasks,
  ...parseTasks(SEED_OFFBOARDING_TASKS).tasks,
];

function loadFixture(): PackageScan {
  return JSON.parse(readFileSync(FIXTURE, "utf8")) as PackageScan;
}

function ctx(today: string, pkg: PackageScan): QaContext {
  return {
    today,
    register,
    rules,
    scans: pkg.scans,
    gaps: pkg.gaps,
    tasks,
    facts: DEFAULT_FACTS,
    clearances: backlogClearances(backlog),
  };
}

function maxLevel(flags: QaFlag[]): QaLevel | null {
  let best: QaLevel | null = null;
  for (const f of flags) if (!best || LEVEL_RANK[f.level] > LEVEL_RANK[best]) best = f.level;
  return best;
}

describe("Day 7: package scan is reproducible", () => {
  it.skipIf(!existsSync(PACKAGE_ROOT))(
    "re-scanning the real package matches the fixture",
    async () => {
      const fresh = await scanPackageFolder(PACKAGE_ROOT, register);
      if (process.env.UPDATE_HR_KIT_SCAN === "1" || !existsSync(FIXTURE)) {
        writeFileSync(FIXTURE, `${JSON.stringify(fresh, null, 2)}\n`);
      }
      expect(fresh).toEqual(loadFixture());
    },
    120_000,
  );
});

describe("Day 7: Sam reproduces every open backlog flag", () => {
  const pkg = existsSync(FIXTURE) ? loadFixture() : null;

  it("the fixture exists", () => {
    expect(pkg, `Run the scan once with the package present to create ${FIXTURE}`).not.toBeNull();
  });

  it.skipIf(!pkg)("every open row (as of 6 Nov 2026) is flagged at its level or stricter", () => {
    const flags = evaluateAll(ctx("2026-11-06", pkg!)).filter((f) => !f.cleared);
    const report: Array<Record<string, unknown>> = [];
    const missing: string[] = [];
    for (const row of backlog.filter((r) => r.open)) {
      const map = BACKLOG_SUBJECTS[row.id];
      expect(map, `backlog #${row.id} has no subject mapping`).toBeTruthy();
      for (const subject of map!.subjects) {
        const hits = flags.filter((f) => flagSubjects(f).includes(subject));
        const level = maxLevel(hits);
        report.push({
          backlog: row.id,
          status: row.status,
          subject,
          reproduced: level,
          flags: hits.map((h) => `${h.level} ${h.ruleId}: ${h.evidence}`),
        });
        if (!level || LEVEL_RANK[level] < LEVEL_RANK[row.level!])
          missing.push(
            `#${row.id} ${row.document} → ${subject}: expected ${row.level}, got ${level ?? "nothing"}`,
          );
      }
    }
    if (process.env.EVAL_REPORT_PATH)
      writeFileSync(
        process.env.EVAL_REPORT_PATH,
        JSON.stringify({ backlog: report, allFlags: flags }, null, 2),
      );
    expect(missing).toEqual([]);
  });

  it.skipIf(!pkg)("cleared rows stay cleared", () => {
    const flags = evaluateAll(ctx("2026-11-06", pkg!));
    for (const row of backlog.filter((r) => !r.open))
      for (const key of BACKLOG_SUBJECTS[row.id]?.clears ?? []) {
        const f = flags.find((x) => x.key === key);
        if (f) expect(f.cleared, `${key} should be cleared by backlog #${row.id}`).toBeTruthy();
      }
    // Superseded editions in the archive are never flagged as if they were in use.
    expect(flags.some((f) => /9_Archive/.test(f.subject))).toBe(false);
  });

  it.skipIf(!pkg)(
    "on 2 Dec 2026 the city notices and ACA notice are past re-verify (BLOCK)",
    () => {
      const flags = evaluateAll(ctx("2026-12-02", pkg!)).filter((f) => !f.cleared);
      for (const id of ["G20", "G21", "G15"])
        expect(
          flags.some((f) => f.key === `edition_match:${id}:reverify` && f.level === "BLOCK"),
          id,
        ).toBe(true);
    },
  );

  it.skipIf(!pkg)("the I-9 in the kit is current and DE 4 edition matches the register", () => {
    const flags = evaluateAll(ctx("2026-11-06", pkg!));
    expect(flags.some((f) => f.key.startsWith("expired_form:G01"))).toBe(false);
    expect(flags.some((f) => /^edition_match:G0[1-3]:file/.test(f.key))).toBe(false);
    // Verified-current government editions older than 2024 are not "stale" (DE 2515 Rev. 68).
    expect(flags.some((f) => f.key === "stale_date:G08")).toBe(false);
    const i9 = pkg!.scans.find((s) => s.docId === "G01");
    expect(i9?.expirations).toContain("2027-05-31");
  });
});
