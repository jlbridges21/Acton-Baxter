import { jsonError, jsonOk } from "@/lib/api";
import { requireAiContext } from "@/lib/agents/http";
import { loadKitState, runKitCommand } from "@/lib/hr-kit/commands";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Sam package state: register, QA flags, task tables, facts, cases, reports. */
export async function GET(request: Request) {
  try {
    const ctx = await requireAiContext();
    const caseId = new URL(request.url).searchParams.get("case");
    return jsonOk(await loadKitState(ctx, { caseId }));
  } catch (error) {
    return jsonError(error, "GET /api/ops/kit");
  }
}

/** Validated Package & QA commands; each re-checks authorization server-side. */
export async function POST(request: Request) {
  try {
    const ctx = await requireAiContext();
    const result = await runKitCommand(ctx, await request.json());
    return jsonOk({ result: result ?? null });
  } catch (error) {
    return jsonError(error, "POST /api/ops/kit");
  }
}
