import { jsonError, jsonOk } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireAiContext } from "@/lib/agents/http";
import { uploadKitFileFromForm } from "@/lib/hr-kit/commands";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Upload the package file for one register row (multipart: docId, file). Sam scans it and re-runs QA. */
export async function POST(request: Request) {
  try {
    const ctx = await requireAiContext();
    const rate = checkRateLimit(`ops-kit-upload:${ctx.user.id}`, { limit: 60, windowMs: 60_000 });
    if (!rate.allowed)
      throw new AppError("Too many uploads. Please wait a moment.", {
        code: "RATE_LIMITED",
        statusCode: 429,
        expose: true,
      });
    const result = await uploadKitFileFromForm(ctx, await request.formData());
    return jsonOk({ result });
  } catch (error) {
    return jsonError(error, "POST /api/ops/kit/files");
  }
}
