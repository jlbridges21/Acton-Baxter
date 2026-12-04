"use client";

/**
 * Sam Operations → Package & QA: the Sam package (6 Nov 2026) as Sam runs it. Compliance QA
 * flags, the document register, the COO's task tables and their versions, leadership facts,
 * onboarding/offboarding cases on the task table, and the reports Sam posts.
 *
 * Sam prepares; people decide. Every send, record write, and signature request in a case is an
 * approval-bound action; BLOCK flags turn an approval into a logged CEO/COO override.
 */

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Field,
  Notice,
  aiFetch,
  errorMessage,
  formatDateTime,
  selectClass,
  textareaClass,
  useLoad,
} from "@/components/ai/ui";
import type { loadKitState } from "@/lib/hr-kit/commands";
import { cn } from "@/lib/utils";
import { ModePill, SectionHeader, Stat, TonePill, useFullOps } from "./shared";

type KitState = Awaited<ReturnType<typeof loadKitState>>;
type Full = Extract<KitState, { limited: false }>;
type Flag = Full["overview"]["flags"][number];
type CaseRow = Full["cases"][number];

const VIEWS = [
  { key: "qa", label: "QA flags" },
  { key: "register", label: "Register" },
  { key: "tasks", label: "Task tables" },
  { key: "facts", label: "Leadership facts" },
  { key: "cases", label: "Cases" },
  { key: "reports", label: "Reports" },
  { key: "versions", label: "Versions" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const LEVEL_TONE = { BLOCK: "red", ASK: "violet", WARN: "amber" } as const;

async function post<T = unknown>(body: unknown): Promise<T> {
  const res = await aiFetch<{ result: T }>("/api/ops/kit", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return res.result;
}

export function KitTab() {
  const router = useRouter();
  const params = useSearchParams();
  const view = (VIEWS.find((v) => v.key === params.get("view"))?.key ?? "qa") as View;
  const caseId = params.get("case");
  const [state, setState] = useState<KitState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await aiFetch<KitState>(`/api/ops/kit${caseId ? `?case=${caseId}` : ""}`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [caseId]);
  useLoad(load);

  const run = useCallback(
    async (body: unknown, done?: string) => {
      try {
        const result = await post(body);
        if (done) setToast(done);
        await load();
        return result;
      } catch (e) {
        setToast(errorMessage(e));
        return null;
      }
    },
    [load],
  );

  const go = (key: View, extra = "") =>
    router.replace(`/ai/operations?tab=kit&view=${key}${extra}`, { scroll: false });

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!state) return <p className="text-sm text-[var(--acton-muted)]">Loading the Sam package…</p>;
  if (state.limited)
    return <Notice tone="info">Package & QA is for HR administrators and leadership.</Notice>;
  const s = state as Full;

  return (
    <div className="space-y-4">
      {!s.overview.ready && (
        <Notice tone="warning">
          Migration 087 isn&apos;t applied yet. Sam shows the bundled 6 November package and its QA,
          but nothing is saved: flags can&apos;t be cleared, facts can&apos;t be stated, and cases
          can&apos;t start.
        </Notice>
      )}
      {toast && (
        <div className="flex items-start justify-between gap-3 rounded-md bg-[var(--acton-gray-100)] px-3 py-2 text-sm">
          <span>{toast}</span>
          <button className="text-xs underline" onClick={() => setToast(null)}>
            Dismiss
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="BLOCK" value={s.overview.counts.BLOCK} tone="red" onClick={() => go("qa")} />
        <Stat
          label="ASK (COO)"
          value={s.overview.counts.ASK}
          tone="amber"
          onClick={() => go("qa")}
        />
        <Stat label="WARN" value={s.overview.counts.WARN} onClick={() => go("qa")} />
        <Stat label="Cases" value={s.cases.length} onClick={() => go("cases")} />
      </div>
      <nav
        className="flex flex-wrap gap-1 border-b border-[var(--acton-gray-200)]"
        aria-label="Package sections"
      >
        {VIEWS.map((v) => (
          <button
            key={v.key}
            onClick={() => go(v.key)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              view === v.key
                ? "border-[var(--acton-navy)] font-medium text-[var(--acton-navy)]"
                : "border-transparent text-[var(--acton-muted)] hover:text-[var(--acton-navy)]",
            )}
          >
            {v.label}
          </button>
        ))}
      </nav>
      {view === "qa" && <QaView s={s} run={run} />}
      {view === "register" && <RegisterView s={s} reload={load} setToast={setToast} />}
      {view === "tasks" && <TasksView s={s} run={run} />}
      {view === "facts" && <FactsView s={s} run={run} />}
      {view === "cases" && <CasesView s={s} run={run} open={(id) => go("cases", `&case=${id}`)} />}
      {view === "reports" && <ReportsView s={s} run={run} />}
      {view === "versions" && <VersionsView s={s} run={run} />}
    </div>
  );
}

type Run = (body: unknown, done?: string) => Promise<unknown>;

// ---------------------------------------------------------------------------
// QA flags
// ---------------------------------------------------------------------------
function QaView({ s, run }: { s: Full; run: Run }) {
  const [level, setLevel] = useState<"all" | "BLOCK" | "ASK" | "WARN">("all");
  const [showCleared, setShowCleared] = useState(false);
  const flags = s.overview.flags
    .filter((f) => level === "all" || f.level === level)
    .filter((f) => showCleared || (!f.cleared && f.status !== "answered"));
  return (
    <section>
      <SectionHeader
        title="Compliance QA"
        description={`Sam asks one question of every document and step: is there a reason to doubt it is current and correct for California? Rules v${s.overview.rulesVersion}, as of ${s.overview.today}. Sam flags; people and counsel decide.`}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => run({ op: "qa_run" }, "QA re-run.")}>
              Re-run QA
            </Button>
            <Button
              variant="secondary"
              onClick={() => run({ op: "agency_check" }, "Agency pages checked.")}
            >
              Check agency pages
            </Button>
            <Button
              variant="secondary"
              onClick={() => run({ op: "qa_report" }, "QA register report saved.")}
            >
              Post QA report
            </Button>
          </div>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {(["all", "BLOCK", "ASK", "WARN"] as const).map((l) => (
          <button
            key={l}
            onClick={() => setLevel(l)}
            className={cn(
              "rounded-full px-3 py-1",
              level === l ? "bg-[var(--acton-navy)] text-white" : "bg-[var(--acton-gray-100)]",
            )}
          >
            {l === "all" ? "All" : l}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2">
          <input
            type="checkbox"
            checked={showCleared}
            onChange={(e) => setShowCleared(e.target.checked)}
          />
          Show cleared and answered
        </label>
      </div>
      {s.overview.issues.length > 0 && (
        <Notice tone="warning">
          <ul className="list-disc pl-5">
            {s.overview.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="space-y-2">
        {flags.map((f) => (
          <FlagCard key={f.key} f={f} s={s} run={run} />
        ))}
        {!flags.length && (
          <p className="text-sm text-[var(--acton-muted)]">No flags at this level.</p>
        )}
      </div>
    </section>
  );
}

function FlagCard({ f, s, run }: { f: Flag; s: Full; run: Run }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const canClear = f.level === "WARN" ? s.access.canConfigure : s.access.isLeadership;
  return (
    <Card className="p-3">
      <div className="flex flex-wrap items-center gap-2">
        <TonePill tone={LEVEL_TONE[f.level]}>{f.level}</TonePill>
        <span className="text-xs text-[var(--acton-muted)]">{f.ruleId.replace(/_/g, " ")}</span>
        <span className="font-medium text-[var(--acton-navy)]">{f.subject}</span>
        {f.cleared && <TonePill tone="green">Cleared by {f.cleared.by}</TonePill>}
        {f.status === "answered" && <TonePill tone="green">Answered</TonePill>}
      </div>
      <p className="mt-1 text-sm">{f.evidence}</p>
      <p className="mt-1 text-sm text-[var(--acton-muted)]">
        <strong>Fix:</strong> {f.fix} {f.clearsWhen && <span>· Clears when: {f.clearsWhen}</span>}
      </p>
      {f.cleared && <p className="mt-1 text-xs text-[var(--acton-muted)]">{f.cleared.note}</p>}
      {!f.cleared && s.overview.ready && canClear && (
        <div className="mt-2">
          {!open ? (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              {f.level === "ASK" ? "Answer" : "Record what clears it"}
            </Button>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  f.level === "ASK"
                    ? "Your answer (e.g. 23, or San Jose, Campbell)"
                    : "What was done (edition loaded, owner confirmation…)"
                }
              />
              <Button
                size="sm"
                onClick={async () => {
                  await run(
                    f.level === "ASK"
                      ? { op: "qa_answer", key: f.key, answer: text }
                      : { op: "qa_clear", key: f.key, note: text },
                    f.level === "ASK" ? "Answer recorded." : "Flag cleared.",
                  );
                  setOpen(false);
                }}
              >
                Save
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------
function RegisterView({
  s,
  reload,
  setToast,
}: {
  s: Full;
  reload: () => Promise<void>;
  setToast: (t: string) => void;
}) {
  const [q, setQ] = useState("");
  const rows = s.overview.register.filter((r) =>
    `${r.docId} ${r.document} ${r.status} ${r.recipientText}`
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const upload = async (docId: string, file: File) => {
    const form = new FormData();
    form.set("docId", docId);
    form.set("file", file);
    try {
      await aiFetch("/api/ops/kit/files", { method: "POST", body: form });
      setToast(`${file.name} scanned for ${docId}; QA re-run.`);
      await reload();
    } catch (e) {
      setToast(errorMessage(e));
    }
  };
  return (
    <section>
      <SectionHeader
        title={`Document register v${s.overview.versions.register.version}`}
        description="Sam reads this before assigning any packet. It never uses, sends, or files a document whose row is past its re-verify date or carries a BLOCK."
        actions={
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter"
            className="w-48"
          />
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="text-xs text-[var(--acton-muted)] uppercase">
            <tr>
              <th className="py-2 pr-3">Doc</th>
              <th className="pr-3">Edition</th>
              <th className="pr-3">Who gets it</th>
              <th className="pr-3">Re-verify</th>
              <th className="pr-3">Status</th>
              <th className="pr-3">Flags</th>
              <th className="pr-3">File Sam holds</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const past = r.reverifyBy && r.reverifyBy < s.overview.today;
              return (
                <tr key={r.docId} className="border-t border-[var(--acton-gray-100)] align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium text-[var(--acton-navy)]">
                      {r.docId} · {r.document}
                    </div>
                    <div className="text-xs text-[var(--acton-muted)]">{r.folder}</div>
                    {r.sourceUrl.startsWith("http") && (
                      <a
                        className="text-xs underline"
                        href={r.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Agency source
                      </a>
                    )}
                  </td>
                  <td className="pr-3">
                    {r.edition || "—"}
                    {r.scanned.length > 0 && (
                      <div className="text-xs text-[var(--acton-muted)]">
                        File: {r.scanned.join("; ")}
                      </div>
                    )}
                  </td>
                  <td className="pr-3">{r.recipientText}</td>
                  <td className={cn("pr-3", past && "font-medium text-red-700")}>
                    {r.reverifyText}
                  </td>
                  <td className="pr-3">{r.status}</td>
                  <td className="pr-3">
                    <div className="flex flex-wrap gap-1">
                      {r.flags.map((f) => (
                        <TonePill key={f.key} tone={LEVEL_TONE[f.level]}>
                          {f.level} {f.ruleId.replace(/_/g, " ")}
                        </TonePill>
                      ))}
                    </div>
                  </td>
                  <td className="pr-3 text-xs">
                    {r.uploaded
                      ? `${r.uploaded.filename} (${formatDateTime(r.uploaded.at)})`
                      : "6 Nov package scan"}
                    {s.access.canConfigure && s.overview.ready && (
                      <label className="mt-1 block cursor-pointer underline">
                        Upload current file
                        <input
                          type="file"
                          className="sr-only"
                          accept=".pdf,.docx"
                          onChange={(e) =>
                            e.target.files?.[0] && upload(r.docId, e.target.files[0])
                          }
                        />
                      </label>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {s.access.canConfigure && s.overview.ready && (
        <p className="mt-3 text-xs text-[var(--acton-muted)]">
          The package gaps list (&quot;What Is Not In This Package Yet&quot;) is read from its
          .docx:{" "}
          <label className="cursor-pointer underline">
            upload a reissued gaps list
            <input
              type="file"
              className="sr-only"
              accept=".docx"
              onChange={(e) => e.target.files?.[0] && upload("gaps", e.target.files[0])}
            />
          </label>
          .
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Task tables
// ---------------------------------------------------------------------------
function TasksView({ s, run }: { s: Full; run: Run }) {
  const [phase, setPhase] = useState<"onboarding" | "offboarding">("onboarding");
  const tasks = phase === "onboarding" ? s.overview.onboarding : s.overview.offboarding;
  const v = s.overview.versions[phase === "onboarding" ? "onboarding_tasks" : "offboarding_tasks"];
  const stages = [...new Set(tasks.map((t) => t.phase))];
  return (
    <section>
      <SectionHeader
        title={`${phase === "onboarding" ? "Onboarding" : "Offboarding"} task table v${v.version}`}
        description="The COO edits this in a spreadsheet and uploads it under Versions; it is never edited here. Each task becomes a workflow step: Sam opens, reminds, and closes it only when a person confirms with evidence."
        actions={
          <div className="flex gap-2">
            <select
              className={selectClass}
              value={phase}
              onChange={(e) => setPhase(e.target.value as typeof phase)}
            >
              <option value="onboarding">Onboarding</option>
              <option value="offboarding">Offboarding</option>
            </select>
            {s.access.isLeadership && s.overview.ready && (
              <Button
                variant="secondary"
                onClick={() => run({ op: "template_publish", phase }, "Publish requested.")}
              >
                Publish workflow
              </Button>
            )}
          </div>
        }
      />
      {phase === "offboarding" && !s.overview.offboardingActive && (
        <Notice tone="warning">
          This table is Sam&apos;s draft, built from the Operating Brief&apos;s offboarding workflow
          and the Staff Lifecycle Checklist (the package has no offboarding task file). The COO
          reviews it and requests activation under Versions before offboarding cases can start.
        </Notice>
      )}
      {stages.map((stage) => (
        <div key={stage} className="mb-4">
          <h3 className="mb-2 text-sm font-semibold text-[var(--acton-navy)]">{stage}</h3>
          <div className="space-y-1">
            {tasks
              .filter((t) => t.phase === stage)
              .map((t) => (
                <div
                  key={t.id}
                  className="grid gap-1 rounded-md border border-[var(--acton-gray-100)] p-2 text-sm sm:grid-cols-[4rem_1fr_14rem]"
                >
                  <div className="font-mono text-xs">{t.id}</div>
                  <div>
                    <div>{t.task}</div>
                    <div className="text-xs text-[var(--acton-muted)]">
                      {t.ownerText} · {t.system || "—"} · {t.kind}
                      {t.dependsOn.length > 0 && ` · after ${t.dependsOn.join(", ")}`}
                    </div>
                    <div className="text-xs text-[var(--acton-muted)]">Sam: {t.samRole}</div>
                  </div>
                  <div className="text-xs">
                    <div>{t.deadlineText}</div>
                    {t.approvalText !== "No" && (
                      <TonePill tone="amber">Approval: {t.approvalText}</TonePill>
                    )}
                    {t.legal && <TonePill tone="blue">Law</TonePill>}
                  </div>
                </div>
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Leadership facts
// ---------------------------------------------------------------------------
function FactsView({ s, run }: { s: Full; run: Run }) {
  const f = s.overview.facts;
  const [headcount, setHeadcount] = useState(String(f.headcount.exact ?? ""));
  const [cities, setCities] = useState(f.staffCities.join(", "));
  const [employer, setEmployer] = useState(f.employer);
  const [carrier, setCarrier] = useState(f.carrier ?? { name: "", policyNumber: "", phone: "" });
  const lead = s.access.isLeadership && s.overview.ready;
  const conf = s.access.canConfigure && s.overview.ready;
  return (
    <section className="grid gap-4 md:grid-cols-2">
      <Card className="p-4">
        <CardTitle>Headcount</CardTitle>
        <CardDescription>
          Thresholds 5, 15, 20 and 75 switch CFRA, pay scale, federal COBRA, and Cal-WARN. Now:{" "}
          {f.headcount.exact ?? `at least ${f.headcount.atLeast ?? "?"}`} ({f.headcount.source}).
        </CardDescription>
        <div className="mt-3 flex gap-2">
          <Input
            value={headcount}
            onChange={(e) => setHeadcount(e.target.value)}
            disabled={!lead}
            placeholder="Exact headcount"
          />
          <Button
            disabled={!lead}
            onClick={() =>
              run(
                { op: "fact_set", key: "headcount", value: { exact: headcount } },
                "Headcount saved.",
              )
            }
          >
            Save
          </Button>
        </div>
      </Card>
      <Card className="p-4">
        <CardTitle>Work cities</CardTitle>
        <CardDescription>
          Where staff physically work decides San Jose and LA City notices.{" "}
          {f.workCitiesConfirmed
            ? `Stated: ${f.staffCities.join(", ") || "none"}`
            : "Not stated yet."}
        </CardDescription>
        <div className="mt-3 flex gap-2">
          <Input
            value={cities}
            onChange={(e) => setCities(e.target.value)}
            disabled={!lead}
            placeholder="Campbell, San Jose"
          />
          <Button
            disabled={!lead}
            onClick={() =>
              run({ op: "fact_set", key: "work_cities", value: { cities } }, "Work cities saved.")
            }
          >
            Save
          </Button>
        </div>
      </Card>
      <Card className="p-4">
        <CardTitle>Legal entities</CardTitle>
        <CardDescription>
          Package forms say &quot;Acton Construction, Inc. dba Acton ADU&quot;; the brief treats
          Acton ADU as a subsidiary. Now: {f.entityRelationship ?? "not stated"}.
        </CardDescription>
        <div className="mt-3 flex gap-2">
          <Button
            variant="secondary"
            disabled={!lead}
            onClick={() =>
              run({ op: "fact_set", key: "entity_relationship", value: "dba" }, "Saved.")
            }
          >
            One employer (dba)
          </Button>
          <Button
            variant="secondary"
            disabled={!lead}
            onClick={() =>
              run({ op: "fact_set", key: "entity_relationship", value: "subsidiary" }, "Saved.")
            }
          >
            Two employers (subsidiary)
          </Button>
        </div>
      </Card>
      <Card className="p-4">
        <CardTitle>Retired systems</CardTitle>
        <CardDescription>Names the legacy checklists still mention.</CardDescription>
        <div className="mt-3 space-y-1 text-sm">
          {Object.entries(f.retiredSystemsConfirmed).map(([name, yes]) => (
            <label key={name} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={yes}
                disabled={!lead}
                onChange={(e) =>
                  run(
                    {
                      op: "fact_set",
                      key: "retired_systems",
                      value: { ...f.retiredSystemsConfirmed, [name]: e.target.checked },
                    },
                    "Saved.",
                  )
                }
              />
              {name} is retired
            </label>
          ))}
        </div>
      </Card>
      <Card className="p-4">
        <CardTitle>Employer details (Wage Theft notice)</CardTitle>
        <div className="mt-3 space-y-2">
          {(["legalName", "address", "phone"] as const).map((k) => (
            <Input
              key={k}
              value={employer[k]}
              disabled={!conf}
              placeholder={k}
              onChange={(e) => setEmployer({ ...employer, [k]: e.target.value })}
            />
          ))}
          <Button
            disabled={!conf}
            onClick={() =>
              run({ op: "fact_set", key: "employer", value: employer }, "Employer details saved.")
            }
          >
            Save
          </Button>
        </div>
      </Card>
      <Card className="p-4">
        <CardTitle>Workers&apos; comp carrier</CardTitle>
        <CardDescription>
          HR gets these once from the carrier; Sam fills them on every Wage Theft notice.
        </CardDescription>
        <div className="mt-3 space-y-2">
          {(["name", "policyNumber", "phone"] as const).map((k) => (
            <Input
              key={k}
              value={carrier[k]}
              disabled={!conf}
              placeholder={k}
              onChange={(e) => setCarrier({ ...carrier, [k]: e.target.value })}
            />
          ))}
          <Button
            disabled={!conf}
            onClick={() =>
              run({ op: "fact_set", key: "carrier", value: carrier }, "Carrier saved.")
            }
          >
            Save
          </Button>
        </div>
      </Card>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------
type Tri = "unknown" | "yes" | "no";
const tri = (v: Tri) => (v === "unknown" ? null : v === "yes");

function CasesView({ s, run, open }: { s: Full; run: Run; open: (id: string) => void }) {
  const { full } = useFullOps();
  const people = full?.people ?? [];
  const [phase, setPhase] = useState<"onboarding" | "offboarding">("onboarding");
  const [personId, setPersonId] = useState("");
  const [start, setStart] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [notice, setNotice] = useState("");
  const [separation, setSeparation] = useState("resignation_with_notice");
  const [exempt, setExempt] = useState<Tri>("unknown");
  const [workCity, setWorkCity] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [equipment, setEquipment] = useState<Tri>("unknown");
  const [card, setCard] = useState<Tri>("unknown");
  const [benefits, setBenefits] = useState<Tri>("unknown");
  const [groupHealth, setGroupHealth] = useState<Tri>("unknown");
  const [stipend, setStipend] = useState<"" | "none" | "40" | "70">("");
  const [mode, setMode] = useState<"test" | "live">("test");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Awaited<
    ReturnType<typeof import("@/lib/hr-kit/service").previewKitCase>
  > | null>(null);

  const input = useMemo(
    () => ({
      phase,
      personId,
      facts: {
        exempt: tri(exempt),
        workCity: workCity.trim() || null,
        roles,
        issuedEquipment: tri(equipment),
        companyCard: tri(card),
        stipend: stipend || null,
        benefitsEligible: tri(benefits),
        headcount: null,
        onGroupHealth: tri(groupHealth),
      },
      dates:
        phase === "onboarding"
          ? { start_date: start || null }
          : { last_day: lastDay || null, notice_date: notice || null },
      separationType: phase === "offboarding" ? separation : null,
    }),
    [
      phase,
      personId,
      exempt,
      workCity,
      roles,
      equipment,
      card,
      stipend,
      benefits,
      groupHealth,
      start,
      lastDay,
      notice,
      separation,
    ],
  );

  const detail = s.caseDetail;
  return (
    <section className="space-y-6">
      {detail && <CaseDetail s={s} run={run} />}
      <div>
        <SectionHeader
          title="Cases on the task table"
          description="Each case is pinned to the task table and register versions it started with."
        />
        <div className="space-y-2">
          {s.cases.map((c: CaseRow) => (
            <button
              key={c.id}
              onClick={() => open(c.id)}
              className="flex w-full flex-wrap items-center gap-2 rounded-md border border-[var(--acton-gray-100)] p-3 text-left text-sm hover:bg-[var(--acton-gray-50)]"
            >
              <span className="font-mono">{c.reference}</span>
              <span>{c.phase}</span>
              <TonePill
                tone={
                  c.status === "active"
                    ? "blue"
                    : c.status === "pending_approval"
                      ? "amber"
                      : "gray"
                }
              >
                {c.status.replace(/_/g, " ")}
              </TonePill>
              {(c.evaluation.tasks ?? []).some((t) => t.blocked) && (
                <TonePill tone="red">Blocked tasks</TonePill>
              )}
              {(c.evaluation.flags ?? []).length > 0 && (
                <TonePill tone="amber">{(c.evaluation.flags ?? []).length} flags</TonePill>
              )}
              <span className="ml-auto text-xs text-[var(--acton-muted)]">
                {formatDateTime(c.created_at)}
              </span>
            </button>
          ))}
          {!s.cases.length && <p className="text-sm text-[var(--acton-muted)]">No cases yet.</p>}
        </div>
      </div>
      {s.access.canConfigure && (
        <Card className="p-4">
          <CardTitle>Start a case</CardTitle>
          <CardDescription>
            Sam builds the packet from the register, runs QA on every document, applies the task
            table, and asks the CEO or COO to approve the start. Unknown facts stay unknown and
            become questions.
          </CardDescription>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <Field label="Phase">
              <select
                className={selectClass}
                value={phase}
                onChange={(e) => setPhase(e.target.value as typeof phase)}
              >
                <option value="onboarding">Onboarding</option>
                <option value="offboarding">Offboarding</option>
              </select>
            </Field>
            <Field label="Employee record">
              <select
                className={selectClass}
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
              >
                <option value="">Choose…</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                    {p.test_record ? " (test)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            {phase === "onboarding" ? (
              <Field label="Start date (Day 1)">
                <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </Field>
            ) : (
              <>
                <Field label="Last day">
                  <Input type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
                </Field>
                <Field label="Notice date">
                  <Input type="date" value={notice} onChange={(e) => setNotice(e.target.value)} />
                </Field>
                <Field label="Separation">
                  <select
                    className={selectClass}
                    value={separation}
                    onChange={(e) => setSeparation(e.target.value)}
                  >
                    <option value="resignation_with_notice">
                      Resignation, 72+ hours&apos; notice
                    </option>
                    <option value="resignation_without_notice">Resignation, less notice</option>
                    <option value="involuntary">Involuntary</option>
                    <option value="layoff">Layoff</option>
                  </select>
                </Field>
              </>
            )}
            <TriField label="Exempt" v={exempt} set={setExempt} />
            <Field label="Work city">
              <Input
                value={workCity}
                onChange={(e) => setWorkCity(e.target.value)}
                placeholder="e.g. Campbell, San Jose"
              />
            </Field>
            <Field label="Role track">
              <div className="flex flex-wrap gap-2 text-sm">
                {["design", "sales", "marketing", "field"].map((r) => (
                  <label key={r} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={roles.includes(r)}
                      onChange={(e) =>
                        setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))
                      }
                    />
                    {r}
                  </label>
                ))}
              </div>
            </Field>
            <TriField label="Issued equipment" v={equipment} set={setEquipment} />
            <TriField label="Company card" v={card} set={setCard} />
            <TriField label="Benefit-eligible" v={benefits} set={setBenefits} />
            {phase === "offboarding" && (
              <TriField label="On group health" v={groupHealth} set={setGroupHealth} />
            )}
            <Field label="Phone stipend">
              <select
                className={selectClass}
                value={stipend}
                onChange={(e) => setStipend(e.target.value as typeof stipend)}
              >
                <option value="">Unknown</option>
                <option value="none">None</option>
                <option value="40">$40 (personal phone)</option>
                <option value="70">$70 (remote)</option>
              </select>
            </Field>
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              variant="secondary"
              disabled={!personId}
              onClick={async () =>
                setPreview((await run({ op: "case_preview", input })) as typeof preview)
              }
            >
              Preview packet and tasks
            </Button>
          </div>
          {preview && (
            <div className="mt-4 space-y-3 text-sm">
              {preview.missing.length > 0 && (
                <Notice tone="warning">Missing: {preview.missing.join(", ")}</Notice>
              )}
              <div>
                <h4 className="font-semibold">
                  Packet ({preview.packet.included.length} documents)
                </h4>
                <ul className="mt-1 space-y-1">
                  {preview.packet.included.map((d) => (
                    <li key={d.docId}>
                      <span className="font-mono text-xs">{d.docId}</span> {d.document}{" "}
                      <span className="text-xs text-[var(--acton-muted)]">— {d.reason}</span>
                      {d.needsFill && <TonePill tone="blue">Fill per hire</TonePill>}
                      {d.flags.map((f) => (
                        <TonePill key={f.key} tone={LEVEL_TONE[f.level]}>
                          {f.level} {f.ruleId.replace(/_/g, " ")}
                        </TonePill>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
              {preview.packet.flags
                .filter((f) => !f.docId || f.ruleId === "local_ordinance")
                .map((f) => (
                  <Notice key={f.key} tone={f.level === "BLOCK" ? "error" : "warning"}>
                    {f.message}
                  </Notice>
                ))}
              <div>
                <h4 className="font-semibold">Tasks</h4>
                <p className="text-xs text-[var(--acton-muted)]">
                  {preview.tasks.filter((t) => t.applies).length} apply;{" "}
                  {preview.tasks.filter((t) => !t.applies).length} don&apos;t (
                  {preview.tasks
                    .filter((t) => !t.applies)
                    .map((t) => t.id)
                    .join(", ") || "none"}
                  ).
                </p>
                {preview.finalPay && (
                  <p className="text-xs">
                    Final pay: {preview.finalPay.due ?? "—"} ({preview.finalPay.rule})
                  </p>
                )}
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="Mode">
                  <select
                    className={selectClass}
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                  >
                    <option value="test">Test (nothing external happens)</option>
                    <option value="live">Live</option>
                  </select>
                </Field>
                <div className="md:col-span-2">
                  <Field label="Approved event (shown to leadership)">
                    <textarea
                      className={textareaClass}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="e.g. Offer accepted 11/20; hire approved by the COO"
                    />
                  </Field>
                </div>
              </div>
              {preview.blocking && (
                <Notice tone="error">
                  The packet carries a BLOCK. Leadership can only approve the start as a logged
                  override.
                </Notice>
              )}
              <Button
                onClick={async () => {
                  const r = await run(
                    {
                      op: "case_start",
                      input,
                      mode,
                      reason,
                      idempotencyKey: `${personId}:${phase}:${start || lastDay}`,
                    },
                    "Case requested; waiting for CEO/COO approval.",
                  );
                  if (r) setPreview(null);
                }}
              >
                Request CEO/COO approval to start
              </Button>
            </div>
          )}
        </Card>
      )}
    </section>
  );
}

function TriField({ label, v, set }: { label: string; v: Tri; set: (v: Tri) => void }) {
  return (
    <Field label={label}>
      <select className={selectClass} value={v} onChange={(e) => set(e.target.value as Tri)}>
        <option value="unknown">Unknown</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </Field>
  );
}

const ACTION_TASKS: Record<
  string,
  { label: string; fields: Array<{ key: string; label: string; type?: string }> }
> = {
  P04: { label: "Propose the BambooHR record", fields: [] },
  P05: { label: "Propose packet assignment", fields: [] },
  P06: {
    label: "Draft the welcome email",
    fields: [
      { key: "arrivalTime", label: "Arrival time" },
      { key: "address", label: "Address" },
      { key: "parking", label: "Parking" },
      { key: "dressCode", label: "Dress code" },
      { key: "signature", label: "Signed by" },
    ],
  },
  P07: {
    label: "Send the filled Wage Theft notice",
    fields: [{ key: "category", label: "BambooHR file category" }],
  },
  P09: {
    label: "Send the filled Equipment Loan Agreement",
    fields: [{ key: "category", label: "BambooHR file category" }],
  },
  D02: { label: "Chase through Baxter", fields: [{ key: "items", label: "Open items" }] },
  D03: { label: "Chase through Baxter", fields: [{ key: "items", label: "Open items" }] },
  D04: { label: "Chase through Baxter", fields: [{ key: "items", label: "Open items" }] },
  D05: { label: "Chase through Baxter", fields: [{ key: "items", label: "Open items" }] },
  D08: {
    label: "Record IIPP training",
    fields: [
      { key: "completed", label: "Date HR confirmed", type: "date" },
      { key: "instructor", label: "Trainer" },
    ],
  },
  D09: {
    label: "Record WVPP training",
    fields: [
      { key: "completed", label: "Date HR confirmed", type: "date" },
      { key: "instructor", label: "Trainer" },
    ],
  },
  D10: {
    label: "Record Heat Illness training",
    fields: [
      { key: "completed", label: "Date HR confirmed", type: "date" },
      { key: "instructor", label: "Trainer" },
    ],
  },
  M04: {
    label: "Record harassment training",
    fields: [{ key: "completed", label: "Certificate date", type: "date" }],
  },
  M07: { label: "Ask to launch the survey", fields: [] },
  O13: { label: "Propose the BambooHR separation record", fields: [] },
};

function CaseDetail({ s, run }: { s: Full; run: Run }) {
  const d = s.caseDetail!;
  const c = d.case;
  const [active, setActive] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [wt, setWt] = useState({
    payRate: "",
    payBasis: "hour",
    overtimeRate: "",
    regularPayday: "",
  });
  const [items, setItems] = useState([
    { item: "", description: "", serialNumber: "", replacementCost: "" },
  ]);
  const evalTasks = new Map((c.evaluation.tasks ?? []).map((t) => [t.taskId, t]));
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <CardTitle>
          {c.reference} · {c.phase}
        </CardTitle>
        <ModePill mode={d.instance.mode} />
        <TonePill tone="gray">
          Task table v{c.task_version} · register v{c.register_version}
        </TonePill>
        {c.evaluation.outdoorBlocked && (
          <TonePill tone="red">Outdoor work blocked until heat illness training (D10)</TonePill>
        )}
        <Button
          size="sm"
          variant="secondary"
          className="ml-auto"
          onClick={() => run({ op: "case_evaluate", caseId: c.id }, "Re-evaluated.")}
        >
          Re-check deadlines
        </Button>
      </div>
      {d.instance.status === "pending_approval" && (
        <Notice tone="warning">
          Waiting for the CEO or COO to approve the start (Approvals tab or the leadership Slack
          channel).
        </Notice>
      )}
      {d.flags
        .filter((f) => f.status === "open")
        .map((f) => (
          <Notice key={f.key} tone={f.level === "BLOCK" ? "error" : "warning"}>
            {f.level}: {f.message}
          </Notice>
        ))}
      {c.phase === "onboarding" && s.access.canConfigure && (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-[var(--acton-gray-100)] p-3 text-sm">
            <h4 className="font-semibold">
              Wage Theft notice (non-exempt){c.filled.G04 ? " — prepared" : ""}
            </h4>
            <p className="text-xs text-[var(--acton-muted)]">
              Employer and carrier come from Leadership facts. HR spot-checks the figures before P07
              sends it.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(Object.keys(wt) as Array<keyof typeof wt>).map((k) => (
                <Input
                  key={k}
                  value={wt[k]}
                  placeholder={k}
                  onChange={(e) => setWt({ ...wt, [k]: e.target.value })}
                />
              ))}
            </div>
            <Button
              size="sm"
              className="mt-2"
              onClick={() =>
                run(
                  { op: "case_fill", caseId: c.id, kind: "wage_theft", values: wt },
                  "Wage Theft notice prepared.",
                )
              }
            >
              Prepare notice
            </Button>
          </div>
          <div className="rounded-md border border-[var(--acton-gray-100)] p-3 text-sm">
            <h4 className="font-semibold">
              Equipment Loan Agreement{c.filled.A06 ? " — prepared" : ""}
            </h4>
            <p className="text-xs text-[var(--acton-muted)]">
              Tech Ops supplies serials and replacement costs. No wage-deduction language is ever
              added.
            </p>
            {items.map((it, i) => (
              <div key={i} className="mt-2 grid grid-cols-2 gap-2">
                {(Object.keys(it) as Array<keyof typeof it>).map((k) => (
                  <Input
                    key={k}
                    value={it[k]}
                    placeholder={k}
                    onChange={(e) =>
                      setItems(items.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))
                    }
                  />
                ))}
              </div>
            ))}
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setItems([
                    ...items,
                    { item: "", description: "", serialNumber: "", replacementCost: "" },
                  ])
                }
              >
                Add item
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  run(
                    { op: "case_fill", caseId: c.id, kind: "equipment_loan", values: { items } },
                    "Equipment Loan Agreement prepared.",
                  )
                }
              >
                Prepare agreement
              </Button>
            </div>
          </div>
        </div>
      )}
      <div className="mt-4 space-y-1">
        {d.steps.map((st) => {
          const id = st.step_key.toUpperCase();
          const ev = evalTasks.get(id);
          const action = ACTION_TASKS[id];
          return (
            <div
              key={st.id}
              className="rounded-md border border-[var(--acton-gray-100)] p-2 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{id}</span>
                <span className="min-w-0 flex-1">{st.title.replace(/^[A-Z]+\d+ · /, "")}</span>
                <TonePill
                  tone={
                    st.status === "completed"
                      ? "green"
                      : st.status === "not_applicable"
                        ? "gray"
                        : ev?.blocked
                          ? "red"
                          : "blue"
                  }
                >
                  {ev?.blocked ? "BLOCKED" : st.status.replace(/_/g, " ")}
                </TonePill>
                {ev?.due && <span className="text-xs text-[var(--acton-muted)]">due {ev.due}</span>}
                {action &&
                  s.access.canConfigure &&
                  d.instance.status === "active" &&
                  !["completed", "not_applicable"].includes(st.status) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setActive(active === id ? null : id)}
                    >
                      {action.label}
                    </Button>
                  )}
              </div>
              {ev && ev.reminders.length > 0 && (
                <div className="text-xs text-[var(--acton-muted)]">{ev.reminders.join(" · ")}</div>
              )}
              {st.last_error && <div className="text-xs text-red-700">{st.last_error}</div>}
              {active === id && action && (
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {action.fields.map((f) => (
                    <Input
                      key={f.key}
                      type={f.type ?? "text"}
                      placeholder={f.label}
                      value={values[f.key] ?? ""}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                      className="sm:w-48"
                    />
                  ))}
                  {id === "D06" ? null : (
                    <Button
                      size="sm"
                      onClick={async () => {
                        await run(
                          { op: "case_action", caseId: c.id, taskId: id, values },
                          "Sent to the CEO/COO for approval.",
                        );
                        setActive(null);
                        setValues({});
                      }}
                    >
                      Request approval
                    </Button>
                  )}
                </div>
              )}
              {id === "D06" && s.access.canConfigure && (
                <div className="mt-1 flex items-center gap-2 text-xs">
                  Enrollment deadline:
                  <input
                    type="date"
                    defaultValue={c.windows.D06 ?? ""}
                    onChange={(e) =>
                      e.target.value &&
                      run(
                        { op: "case_window", caseId: c.id, taskId: "D06", date: e.target.value },
                        "Deadline recorded; Sam reminds at 50% of the window.",
                      )
                    }
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-[var(--acton-muted)]">
        Tasks are completed with evidence in My tasks or Active workflows. Sam never marks a Form or
        Other-system task done on its own evidence.
      </p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Reports and versions
// ---------------------------------------------------------------------------
function ReportsView({ s, run }: { s: Full; run: Run }) {
  return (
    <section>
      <SectionHeader
        title="Reports"
        description="Onboarding status (Day 1, 3, 20, 90), offboarding status (last day and Day 7), the QA register report (1 January and on every BLOCK), and annual compliance tasks. Posted to the leadership channel when SAM_LEADERSHIP_SLACK_CHANNEL is set."
        actions={
          <Button
            variant="secondary"
            onClick={() => run({ op: "qa_report" }, "QA register report saved.")}
          >
            Post QA report now
          </Button>
        }
      />
      <div className="space-y-2">
        {s.reports.map((r) => (
          <Card key={r.id} className="p-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-medium">{r.title}</span>
              <span className="ml-auto text-xs text-[var(--acton-muted)]">
                {formatDateTime(r.created_at)}
              </span>
            </div>
            <pre className="mt-2 font-sans text-xs whitespace-pre-wrap">
              {String((r.content as { text?: string }).text ?? "")}
            </pre>
          </Card>
        ))}
        {!s.reports.length && <p className="text-sm text-[var(--acton-muted)]">No reports yet.</p>}
      </div>
    </section>
  );
}

const KIND_LABELS: Record<string, string> = {
  onboarding_tasks: "Onboarding task table (CSV)",
  offboarding_tasks: "Offboarding task table (CSV)",
  register: "Document register (CSV)",
  rules: "QA rules (JSON)",
  backlog: "QA backlog (CSV)",
};

function VersionsView({ s, run }: { s: Full; run: Run }) {
  const [kind, setKind] = useState("onboarding_tasks");
  const [note, setNote] = useState("");
  const upload = async (file: File) => {
    const content = await file.text();
    await run(
      { op: "version_upload", kind, content, note },
      "Uploaded as a draft. Request activation when ready.",
    );
  };
  const download = (name: string, content: string) => {
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="space-y-4">
      <SectionHeader
        title="Package file versions"
        description="The CSV and JSON files are the ones that change. The COO edits them in a spreadsheet and uploads them here; a new version becomes active only after a CEO or COO approval. Running cases keep the version they started with."
      />
      {s.access.canConfigure && s.overview.ready && (
        <Card className="p-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="File">
              <select
                className={selectClass}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                {Object.entries(KIND_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="What changed">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Manual revised 1 Dec: adds M09"
              />
            </Field>
            <Field label="Upload">
              <input
                type="file"
                accept=".csv,.json"
                onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              />
            </Field>
          </div>
        </Card>
      )}
      <div className="space-y-2">
        {s.versions.map((v) => (
          <div
            key={v.id}
            className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--acton-gray-100)] p-3 text-sm"
          >
            <span className="font-medium">{KIND_LABELS[v.kind]}</span>
            <span>v{v.version}</span>
            <TonePill
              tone={
                v.status === "active"
                  ? "green"
                  : v.status === "pending_approval"
                    ? "amber"
                    : v.status === "draft"
                      ? "blue"
                      : "gray"
              }
            >
              {v.status.replace(/_/g, " ")}
            </TonePill>
            <span className="text-xs text-[var(--acton-muted)]">{v.change_summary}</span>
            {v.issues.length > 0 && (
              <span className="text-xs text-amber-800">{v.issues.length} note(s)</span>
            )}
            <span className="ml-auto flex gap-2">
              {v.content && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    download(
                      `${v.kind}_v${v.version}.${v.kind === "rules" ? "json" : "csv"}`,
                      v.content,
                    )
                  }
                >
                  Download
                </Button>
              )}
              {s.access.canConfigure && (v.status === "draft" || v.status === "rejected") && (
                <Button
                  size="sm"
                  onClick={() =>
                    run(
                      { op: "version_activate", versionId: v.id },
                      "Activation requested from the CEO/COO.",
                    )
                  }
                >
                  Request activation
                </Button>
              )}
            </span>
          </div>
        ))}
        {!s.versions.length && (
          <p className="text-sm text-[var(--acton-muted)]">
            Version 1 of each file is the bundled 6 November package.
          </p>
        )}
      </div>
    </section>
  );
}
