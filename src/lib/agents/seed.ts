/**
 * Idempotent bootstrap for the AI organization (Baxter, Sam, Dexter).
 *
 * Only creates what is missing; never overwrites admin edits. Safe to call from any
 * request path — the first call per server instance does the work.
 */

import "server-only";

import {
  BAXTER_AVATAR_PATH,
  BAXTER_DEFAULT_CONFIG,
  BAXTER_DELEGATION_GUIDELINES,
  BAXTER_DELEGATION_GUIDELINES_V1,
  BAXTER_DELEGATION_GUIDELINES_V2,
  BAXTER_SLUG,
  DEFAULT_DEPARTMENTS,
  DEXTER_AVATAR_PATH,
  DEXTER_DATA_SYNC_TOOLS,
  DEXTER_ENGINE_TOOLS,
  DEXTER_PRESENTATION_TOOLS,
  DEXTER_FINANCIAL_TOOLS,
  DEXTER_JOB_EXAMPLES,
  DEXTER_JOB_KEYWORDS,
  DEXTER_JOB_TOOLS,
  DEXTER_GROUP_TOOLS,
  DEXTER_DEFAULT_CONFIG,
  DEXTER_LIMITS_V1,
  DEXTER_RESPONSIBILITIES,
  DEXTER_RESPONSIBILITIES_V1,
  DEXTER_RULES_V1,
  DEXTER_TOOLS,
  DEXTER_SLUG,
  PLACEHOLDER_ONBOARDING_TEMPLATE,
  SAM_DEFAULT_CONFIG,
  SAM_DEFAULT_CONFIG_V1,
  SAM_DEFAULT_CONFIG_V2,
  SAM_DEFAULT_CONFIG_V3,
  SAM_KIT_TOOLS,
  SAM_LIFECYCLE_TOOLS,
  SAM_DESCRIPTION,
  SAM_DESCRIPTION_V1,
  SAM_BAMBOOHR_TOOLS,
  SAM_OPS_TOOLS,
  SAM_SLUG,
  SAM_TITLE,
  SAM_TITLE_V1,
} from "./defaults";
import { agentDb, callRpc, eq, isUniqueViolation, selectOne, usesAgentMemoryStore } from "./store";
import {
  agentConfigSchema,
  type AccessLevel,
  type AgentConfig,
  type AgentRow,
  type ConfigVersionRow,
  type DepartmentRow,
} from "./types";

let seedPromise: Promise<void> | null = null;

export function resetSeedForTests(): void {
  seedPromise = null;
}

export function ensureWorkforceSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

async function insertIgnoringDuplicate(table: string, row: Record<string, unknown>) {
  try {
    await agentDb().insert(table, row);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

async function ensureDepartments(): Promise<Map<string, DepartmentRow>> {
  for (const dept of DEFAULT_DEPARTMENTS) {
    const existing = await selectOne<DepartmentRow>("ai_departments", {
      filters: [eq("slug", dept.slug)],
    });
    if (!existing) await insertIgnoringDuplicate("ai_departments", { ...dept, is_visible: true });
  }
  const rows = await agentDb().select<DepartmentRow>("ai_departments");
  return new Map(rows.map((r) => [r.slug, r]));
}

async function ensureAgent(input: {
  slug: string;
  row: Partial<AgentRow>;
  config: AgentConfig;
  policies: Array<{ principal_type: "role"; principal_value: string; access_level: AccessLevel }>;
}): Promise<AgentRow> {
  const db = agentDb();
  let agent = await selectOne<AgentRow>("ai_agents", { filters: [eq("slug", input.slug)] });
  const isNew = !agent;
  if (!agent) {
    await insertIgnoringDuplicate("ai_agents", { slug: input.slug, ...input.row });
    agent = await selectOne<AgentRow>("ai_agents", { filters: [eq("slug", input.slug)] });
    if (!agent) throw new Error(`Failed to seed agent ${input.slug}`);
  }

  const versions = await db.select<{ id: string }>("ai_agent_config_versions", {
    filters: [eq("agent_id", agent.id)],
    limit: 1,
  });
  if (versions.length === 0) {
    try {
      const [version] = await db.insert<{ id: string }>("ai_agent_config_versions", {
        agent_id: agent.id,
        version_number: 1,
        status: "published",
        config: input.config,
        change_summary: "Initial configuration",
        published_at: new Date().toISOString(),
      });
      if (version) {
        const [updated] = await db.update<AgentRow>("ai_agents", [eq("id", agent.id)], {
          published_version_id: version.id,
        });
        if (updated) agent = updated;
      }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }

  // Default policies only on first creation so admins can later remove them.
  if (isNew) {
    for (const p of input.policies) {
      await insertIgnoringDuplicate("ai_agent_access_policies", { agent_id: agent!.id, ...p });
    }
  }

  await insertIgnoringDuplicate("ai_agent_runtime_status", {
    agent_id: agent!.id,
    state: "idle",
    active_task_count: 0,
    updated_at: new Date().toISOString(),
  });
  return agent!;
}

async function ensurePlaceholderOnboardingTemplate() {
  const db = agentDb();
  const any = await db.select<{ id: string }>("ai_onboarding_templates", { limit: 1 });
  if (any.length > 0) return;
  const [template] = await db.insert<{ id: string }>("ai_onboarding_templates", {
    name: PLACEHOLDER_ONBOARDING_TEMPLATE.name,
    description: PLACEHOLDER_ONBOARDING_TEMPLATE.description,
    status: "draft",
    is_placeholder: true,
  });
  if (!template) return;
  await db.insert(
    "ai_onboarding_template_steps",
    PLACEHOLDER_ONBOARDING_TEMPLATE.steps.map((step, index) => ({
      template_id: template.id,
      position: index + 1,
      title: step.title,
      description: null,
      responsible_label: step.responsible_label ?? null,
      due_offset_days: step.due_offset_days ?? 0,
      required_document: "required_document" in step ? step.required_document : null,
      completion_requirement: "completion_requirement" in step ? step.completion_requirement : null,
      depends_on_step_id: null,
      notification_template: "notification_template" in step ? step.notification_template : null,
    })),
  );
}

async function runSeed(): Promise<void> {
  const departments = await ensureDepartments();
  const baxter = await ensureAgent({
    slug: BAXTER_SLUG,
    row: {
      display_name: "Baxter",
      title: "AI CEO",
      description:
        "Acton ADU's primary AI assistant and executive orchestrator. Answers employees directly and delegates specialist work.",
      kind: "orchestrator",
      department_id: departments.get("executive")?.id ?? null,
      manager_agent_id: null,
      status: "active",
      avatar_url: BAXTER_AVATAR_PATH,
      desk: { area: "executive", slot: 0 },
    },
    config: BAXTER_DEFAULT_CONFIG,
    policies: [
      { principal_type: "role", principal_value: "user", access_level: "use_via_baxter" },
      { principal_type: "role", principal_value: "user", access_level: "direct_chat" },
    ],
  });
  await ensureAgent({
    slug: SAM_SLUG,
    row: {
      display_name: "Sam",
      title: SAM_TITLE,
      description: SAM_DESCRIPTION,
      kind: "specialist",
      department_id: departments.get("hr-admin-legal")?.id ?? null,
      manager_agent_id: baxter.id,
      status: "active",
      avatar_url: null,
      desk: { area: "hr-admin-legal", slot: 0 },
    },
    config: SAM_DEFAULT_CONFIG,
    // Restricted by default: admins (implicit) only. Admins grant HR staff access in the Access tab.
    policies: [],
  });
  await ensureAgent({
    slug: DEXTER_SLUG,
    row: {
      display_name: "Dexter",
      title: "AI Reporting & Data Analytics Specialist",
      description:
        "Turns authorized Acton ADU business data — JobTread first — into accurate, interactive reports and dashboards. Reports to Baxter.",
      kind: "specialist",
      department_id: departments.get("business-intelligence")?.id ?? null,
      manager_agent_id: baxter.id,
      status: "active",
      avatar_url: DEXTER_AVATAR_PATH,
      desk: { area: "business-intelligence", slot: 0 },
    },
    config: DEXTER_DEFAULT_CONFIG,
    // Every approved employee can use Reports with project information; customer and
    // financial fields need the extra grants on Dexter's Access tab.
    policies: [
      { principal_type: "role", principal_value: "user", access_level: "use_via_baxter" },
      { principal_type: "role", principal_value: "user", access_level: "direct_chat" },
    ],
  });
  await upgradeBaxterGuidelines(baxter.id);
  const dexter = await selectOne<{ id: string }>("ai_agents", {
    filters: [eq("slug", DEXTER_SLUG)],
  });
  if (dexter) {
    await upgradeDexterConfig(dexter.id);
    await addDexterGroupTools(dexter.id);
    await addDexterDataSyncTools(dexter.id);
    await addDexterSourceRegistryTool(dexter.id);
    await addDexterEngineTools(dexter.id);
    await addDexterFieldCatalogTools(dexter.id);
    await addDexterPresentationTools(dexter.id);
    await addDexterFinancialTools(dexter.id);
    await addDexterJobTools(dexter.id);
  }
  const sam = await selectOne<AgentRow>("ai_agents", { filters: [eq("slug", SAM_SLUG)] });
  if (sam) {
    await upgradeSamConfig(sam);
    await addSamBambooTools(sam.id);
    await upgradeSamLifecycle(sam.id);
    await upgradeSamKit(sam.id);
  }
  await ensurePlaceholderOnboardingTemplate();
}

/**
 * Baxter's shipped delegation guidelines said "handle JobTread yourself", which would steer
 * reporting requests away from Dexter. Publish an updated version only if the live text is
 * still exactly the original default — any admin edit is left alone.
 */
async function upgradeBaxterGuidelines(baxterId: string) {
  const db = agentDb();
  const versions = await db.select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", baxterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (
    !parsed.success ||
    ![BAXTER_DELEGATION_GUIDELINES_V1, BAXTER_DELEGATION_GUIDELINES_V2].includes(
      parsed.data.instructions.delegationGuidelines,
    )
  )
    return;
  const config = {
    ...parsed.data,
    instructions: {
      ...parsed.data.instructions,
      delegationGuidelines: BAXTER_DELEGATION_GUIDELINES,
    },
  };
  const nextVersion = Math.max(...versions.map((v) => v.version_number)) + 1;
  try {
    const [created] = await db.insert<ConfigVersionRow>("ai_agent_config_versions", {
      agent_id: baxterId,
      version_number: nextVersion,
      status: "draft",
      config,
      change_summary:
        "System: updated Baxter's delegation guidelines for Dexter and Sam Operations",
      published_by: null,
      published_at: null,
    });
    if (usesAgentMemoryStore()) {
      await db.update("ai_agent_config_versions", [eq("id", published.id)], {
        status: "superseded",
      });
      await db.update("ai_agent_config_versions", [eq("id", created!.id)], {
        status: "published",
        published_at: new Date().toISOString(),
      });
      await db.update("ai_agents", [eq("id", baxterId)], { published_version_id: created!.id });
    } else {
      await callRpc("publish_ai_agent_config", {
        p_agent_id: baxterId,
        p_version_id: created!.id,
        p_published_by: null,
      });
    }
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

const DEXTER_UPGRADE_MARKER = "System: Dexter intelligence upgrade";

/**
 * One-time upgrade of Dexter's published config for the intelligence release: enable the new
 * tools, and replace instructions/limits only where they still equal the shipped V1 defaults.
 * Anything an admin customized in AI Studio is kept.
 */
async function upgradeDexterConfig(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_UPGRADE_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const current = parsed.data;
  const enabled = [
    ...new Set([
      ...current.tools.enabled,
      ...DEXTER_TOOLS.filter((t) => !current.tools.enabled.includes(t)),
    ]),
  ];
  const sameLimits =
    JSON.stringify(current.limits) ===
    JSON.stringify(agentConfigSchema.shape.limits.parse(DEXTER_LIMITS_V1));
  const config = {
    ...current,
    instructions: {
      ...current.instructions,
      responsibilities:
        current.instructions.responsibilities === DEXTER_RESPONSIBILITIES_V1
          ? DEXTER_RESPONSIBILITIES
          : current.instructions.responsibilities,
      rules:
        current.instructions.rules === DEXTER_RULES_V1
          ? DEXTER_DEFAULT_CONFIG.instructions.rules
          : current.instructions.rules,
    },
    tools: { ...current.tools, enabled },
    limits: sameLimits ? DEXTER_DEFAULT_CONFIG.limits : current.limits,
    delegation:
      JSON.stringify(current.delegation.keywords) ===
      JSON.stringify(
        DEXTER_DEFAULT_CONFIG.delegation.keywords.filter(
          (k) => !["commission", "commissions", "what data"].includes(k),
        ),
      )
        ? { ...current.delegation, keywords: DEXTER_DEFAULT_CONFIG.delegation.keywords }
        : current.delegation,
  };
  if (JSON.stringify(config) === JSON.stringify(current)) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    config,
    `${DEXTER_UPGRADE_MARKER}: data catalog, feasibility, planning, attachments, and business-rule tools`,
  );
}

const DEXTER_GROUPS_MARKER = "System: Dexter report organization tools";

/** One-time: enable report-group tools on Dexter's published config (admin edits kept). */
async function addDexterGroupTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_GROUPS_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [...new Set([...parsed.data.tools.enabled, ...DEXTER_GROUP_TOOLS])];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_GROUPS_MARKER}: create, rename, and file reports into groups`,
  );
}

const DEXTER_DATA_SYNC_MARKER = "System: Dexter data pipeline tools";

/** One-time: enable the Sync Manager tools on Dexter's published config (admin edits kept). */
async function addDexterDataSyncTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_DATA_SYNC_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [...new Set([...parsed.data.tools.enabled, ...DEXTER_DATA_SYNC_TOOLS])];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_DATA_SYNC_MARKER}: dataset status, freshness, dependencies, and admin-confirmed syncs`,
  );
}

const DEXTER_SOURCES_MARKER = "System: Dexter source registry";

/** One-time: enable reports_sources (registry discovery) on Dexter's published config. */
async function addDexterSourceRegistryTool(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_SOURCES_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [...new Set([...parsed.data.tools.enabled, "reports_sources"])];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_SOURCES_MARKER}: discover report sources (cost items, models, jobs) from metadata`,
  );
}

const DEXTER_ENGINE_MARKER = "System: Dexter reporting engine 2.0";

/** One-time: enable the report-engineering tools (calculations, metrics, relationships). */
async function addDexterEngineTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_ENGINE_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [...new Set([...parsed.data.tools.enabled, ...DEXTER_ENGINE_TOOLS])];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_ENGINE_MARKER}: calculated fields, Metric Library, grouping, viewer controls, and relationships`,
  );
}

const DEXTER_FIELD_CATALOG_MARKER = "System: Dexter field catalog and styling";

/** One-time: enable the field catalog / audit / repair tools (after the 2.0 marker ran). */
async function addDexterFieldCatalogTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_FIELD_CATALOG_MARKER)))
    return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [
    ...new Set([
      ...parsed.data.tools.enabled,
      "reports_fields",
      "reports_catalog_audit",
      "reports_field_impact",
      "reports_field_repair",
    ]),
  ];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_FIELD_CATALOG_MARKER}: native JobTread field catalog, field audit/repair, report styling`,
  );
}

const DEXTER_PRESENTATION_MARKER = "System: Dexter field mappings, column formatting, drill-downs";

/** One-time: enable the field mapping / column format / drill tools (admin edits kept). */
async function addDexterPresentationTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_PRESENTATION_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [...new Set([...parsed.data.tools.enabled, ...DEXTER_PRESENTATION_TOOLS])];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_PRESENTATION_MARKER}: id-keyed field mapping health, column formatting by stable column id, grouped-table drill-downs`,
  );
}

const DEXTER_FINANCIAL_MARKER = "System: Dexter financial reporting tools";

/** One-time: enable the invoice / payment / PP# / snapshot / alert tools (admin edits kept). */
async function addDexterFinancialTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  // Each financial tool is added once: a tool an admin later turned off stays off.
  const offered = new Set(
    versions
      .filter((v) => (v.change_summary ?? "").startsWith(DEXTER_FINANCIAL_MARKER))
      .flatMap((v) => /tools: (.*)$/.exec(v.change_summary ?? "")?.[1]?.split(", ") ?? []),
  );
  const missing = DEXTER_FINANCIAL_TOOLS.filter(
    (t) => !offered.has(t) && !parsed.data.tools.enabled.includes(t),
  );
  if (!missing.length) return;
  const enabled = [...parsed.data.tools.enabled, ...missing];
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${DEXTER_FINANCIAL_MARKER}: invoices, payments, tasks, PP# milestones, weekly snapshots, alerts — tools: ${missing.join(", ")}`,
  );
}

const SAM_UPGRADE_MARKER = "System: Sam operations upgrade";
const SAM_BAMBOO_MARKER = "System: Sam BambooHR tools";

/** One-time: enable the read-only BambooHR tools on Sam's published config (admin edits kept). */
async function addSamBambooTools(samId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", samId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(SAM_BAMBOO_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const enabled = [...new Set([...parsed.data.tools.enabled, ...SAM_BAMBOOHR_TOOLS])];
  if (enabled.length === parsed.data.tools.enabled.length) return;
  await publishSystemVersion(
    samId,
    versions,
    published,
    { ...parsed.data, tools: { ...parsed.data.tools, enabled } },
    `${SAM_BAMBOO_MARKER}: read-only BambooHR employee-record tools`,
  );
}

/**
 * One-time upgrade of Sam for Sam Operations Studio (leadership brief): new overview, operations
 * tools, and instructions/delegation text — each replaced only where it still equals the Phase 1
 * default, so anything an admin customized in AI Studio is kept.
 */
async function upgradeSamConfig(sam: AgentRow) {
  if (sam.title === SAM_TITLE_V1 && sam.description === SAM_DESCRIPTION_V1) {
    await agentDb().update("ai_agents", [eq("id", sam.id)], {
      title: SAM_TITLE,
      description: SAM_DESCRIPTION,
    });
  }
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", sam.id)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(SAM_UPGRADE_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const current = parsed.data;
  const v1 = SAM_DEFAULT_CONFIG_V1;
  const next = SAM_DEFAULT_CONFIG;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const instructions = { ...current.instructions };
  for (const key of Object.keys(instructions) as Array<keyof typeof instructions>) {
    if (instructions[key] === v1.instructions[key]) instructions[key] = next.instructions[key];
  }
  const delegation = { ...current.delegation };
  for (const key of [
    "specialization",
    "supportedTasks",
    "eligibilityCriteria",
    "positiveExamples",
    "negativeExamples",
    "keywords",
    "escalationRules",
    "requiredKnowledgeCategories",
  ] as const) {
    if (same(delegation[key], v1.delegation[key]))
      Object.assign(delegation, { [key]: next.delegation[key] });
  }
  const config = {
    ...current,
    instructions,
    delegation,
    tools: {
      ...current.tools,
      enabled: [...new Set([...current.tools.enabled, ...SAM_OPS_TOOLS, ...SAM_BAMBOOHR_TOOLS])],
    },
    knowledge: same(current.knowledge.categories, v1.knowledge.categories)
      ? next.knowledge
      : current.knowledge,
  };
  if (same(config, current)) return;
  await publishSystemVersion(
    sam.id,
    versions,
    published,
    config,
    `${SAM_UPGRADE_MARKER}: HR/admin/legal operations coordinator, operations tools, and leadership-brief instructions`,
  );
}

const SAM_LIFECYCLE_MARKER = "System: Sam HR lifecycle coordinator";

/**
 * One-time: Sam becomes the HR lifecycle coordinator (leadership Staff Lifecycle Checklist).
 * Instruction and delegation fields are replaced only where they still equal the Sam Operations
 * (V2) default — admin edits are kept — and the read-only lifecycle tools are enabled.
 */
async function upgradeSamLifecycle(samId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", samId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(SAM_LIFECYCLE_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const current = parsed.data;
  const v2 = SAM_DEFAULT_CONFIG_V2;
  const next = SAM_DEFAULT_CONFIG;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const instructions = { ...current.instructions };
  for (const key of Object.keys(instructions) as Array<keyof typeof instructions>) {
    if (instructions[key] === v2.instructions[key]) instructions[key] = next.instructions[key];
  }
  const delegation = { ...current.delegation };
  for (const key of ["specialization", "supportedTasks", "positiveExamples", "keywords"] as const) {
    if (same(delegation[key], v2.delegation[key]))
      Object.assign(delegation, { [key]: next.delegation[key] });
  }
  const config = {
    ...current,
    instructions,
    delegation,
    tools: {
      ...current.tools,
      enabled: [...new Set([...current.tools.enabled, ...SAM_LIFECYCLE_TOOLS])],
    },
  };
  if (same(config, current)) return;
  await publishSystemVersion(
    samId,
    versions,
    published,
    config,
    `${SAM_LIFECYCLE_MARKER}: staff lifecycle checklist instructions, task statuses, and read-only lifecycle tools`,
  );
}

const SAM_KIT_MARKER = "System: Sam package register and QA";

/**
 * Sam package (6 Nov 2026): register, QA, and task-table instructions plus the read-only kit
 * tools. Fields an admin customized after V3 are left alone; tools are always added.
 */
async function upgradeSamKit(samId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", samId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(SAM_KIT_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const current = parsed.data;
  const v3 = SAM_DEFAULT_CONFIG_V3;
  const next = SAM_DEFAULT_CONFIG;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const instructions = { ...current.instructions };
  for (const key of Object.keys(instructions) as Array<keyof typeof instructions>) {
    if (instructions[key] === v3.instructions[key]) instructions[key] = next.instructions[key];
  }
  const delegation = { ...current.delegation };
  for (const key of ["supportedTasks", "positiveExamples", "keywords"] as const) {
    if (same(delegation[key], v3.delegation[key]))
      Object.assign(delegation, { [key]: next.delegation[key] });
  }
  const config = {
    ...current,
    instructions,
    delegation,
    tools: {
      ...current.tools,
      enabled: [...new Set([...current.tools.enabled, ...SAM_KIT_TOOLS])],
    },
  };
  if (same(config, current)) return;
  await publishSystemVersion(
    samId,
    versions,
    published,
    config,
    `${SAM_KIT_MARKER}: document register, compliance QA flags, task tables, and read-only kit tools`,
  );
}

const DEXTER_JOB_MARKER = "System: Dexter live job tools";
const DEXTER_JOB_SPECIALIZATION =
  "live answers about one job's budget, costs, margin, what-if cost changes, and vendor bill payment status; team workload from JobTread timecards";

/**
 * One-time: enable the live job tools and teach routing about job budget / bill / timecard
 * questions. Also lets Dexter's answers post in public channels (owner decision 2026-12-04).
 * Runs once (marker); admin edits made afterwards are kept.
 */
async function addDexterJobTools(dexterId: string) {
  const versions = await agentDb().select<ConfigVersionRow>("ai_agent_config_versions", {
    filters: [eq("agent_id", dexterId)],
  });
  const published = versions.find((v) => v.status === "published");
  if (!published || versions.some((v) => v.status === "draft")) return;
  if (versions.some((v) => (v.change_summary ?? "").startsWith(DEXTER_JOB_MARKER))) return;
  const parsed = agentConfigSchema.safeParse(published.config);
  if (!parsed.success) return;
  const c = parsed.data;
  const d = c.delegation;
  // Stay inside the schema caps (60 keywords, 40 examples, 1500-char specialization) so a
  // long admin-edited list can't make the published config invalid.
  const next = agentConfigSchema.safeParse({
    ...c,
    tools: { ...c.tools, enabled: [...new Set([...c.tools.enabled, ...DEXTER_JOB_TOOLS])] },
    delegation: {
      ...d,
      specialization: (d.specialization.includes("vendor bill")
        ? d.specialization
        : `${d.specialization.replace(/\.$/, "")}; ${DEXTER_JOB_SPECIALIZATION}.`
      ).slice(0, 1500),
      keywords: [...new Set([...d.keywords, ...DEXTER_JOB_KEYWORDS])].slice(0, 60),
      positiveExamples: [...new Set([...d.positiveExamples, ...DEXTER_JOB_EXAMPLES])].slice(0, 40),
      allowPublicChannelResults: true,
    },
  });
  if (!next.success) return;
  await publishSystemVersion(
    dexterId,
    versions,
    published,
    next.data,
    `${DEXTER_JOB_MARKER}: job budget/margin, costs, what-if, vendor bills, team workload; job-question routing; public-channel answers — tools: ${DEXTER_JOB_TOOLS.join(", ")}`,
  );
}

async function publishSystemVersion(
  agentId: string,
  versions: ConfigVersionRow[],
  published: ConfigVersionRow,
  config: unknown,
  summary: string,
) {
  const db = agentDb();
  const nextVersion = Math.max(...versions.map((v) => v.version_number)) + 1;
  try {
    const [created] = await db.insert<ConfigVersionRow>("ai_agent_config_versions", {
      agent_id: agentId,
      version_number: nextVersion,
      status: "draft",
      config,
      change_summary: summary,
      published_by: null,
      published_at: null,
    });
    if (usesAgentMemoryStore()) {
      await db.update("ai_agent_config_versions", [eq("id", published.id)], {
        status: "superseded",
      });
      await db.update("ai_agent_config_versions", [eq("id", created!.id)], {
        status: "published",
        published_at: new Date().toISOString(),
      });
      await db.update("ai_agents", [eq("id", agentId)], { published_version_id: created!.id });
    } else {
      await callRpc("publish_ai_agent_config", {
        p_agent_id: agentId,
        p_version_id: created!.id,
        p_published_by: null,
      });
    }
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}
