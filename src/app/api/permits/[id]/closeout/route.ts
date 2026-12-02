import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { closeoutSchema } from "@/lib/validation";
import { getClientIp } from "@/lib/audit";
import { closeoutPermitWorkflow } from "@/lib/permit-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = closeoutSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid close-out payload.", 400);
  }

  const result = await closeoutPermitWorkflow({
    permitId: id,
    actorId: auth.user.id,
    actorRole: auth.user.role,
    engineerName: parsed.data.engineerName,
    signature: parsed.data.signature,
    ip: getClientIp(req),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status);
  }

  return NextResponse.json({ permit: result.permit });
}
