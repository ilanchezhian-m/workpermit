import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { cancelPermitSchema } from "@/lib/validation";
import { getClientIp } from "@/lib/audit";
import { cancelPermitWorkflow } from "@/lib/permit-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["SAFETY", "ADMIN"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = cancelPermitSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || "Invalid cancellation request.",
      400
    );
  }

  const result = await cancelPermitWorkflow({
    permitId: id,
    actorId: auth.user.id,
    actorRole: auth.user.role,
    actorName: auth.user.name,
    reason: parsed.data.reason,
    category: parsed.data.category || null,
    password: parsed.data.password,
    otpCode: parsed.data.otpCode,
    ip: getClientIp(req),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status);
  }

  return NextResponse.json({ permit: result.permit });
}
