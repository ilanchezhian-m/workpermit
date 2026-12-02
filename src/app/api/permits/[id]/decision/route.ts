import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { approvalActionSchema } from "@/lib/validation";
import { getClientIp } from "@/lib/audit";
import { processPermitDecision } from "@/lib/permit-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["MANAGER", "SAFETY", "ADMIN"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = approvalActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid decision payload.", 400);
  }

  const result = await processPermitDecision({
    permitId: id,
    actorId: auth.user.id,
    actorRole: auth.user.role,
    actorName: auth.user.name,
    action: parsed.data.action,
    comment: parsed.data.comment,
    password: parsed.data.password,
    otpCode: parsed.data.otpCode,
    electricalChecklistConfirmed: parsed.data.electricalChecklistConfirmed,
    extraSafetyNotes: parsed.data.extraSafetyNotes,
    ip: getClientIp(req),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status);
  }

  return NextResponse.json({ permit: result.permit });
}
