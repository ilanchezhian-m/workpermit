import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { getClientIp } from "@/lib/audit";
import { submitPermitWorkflow } from "@/lib/permit-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["WORKER"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const result = await submitPermitWorkflow({
    permitId: id,
    actorId: auth.user.id,
    ip: getClientIp(req),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status, {
      validationErrors: "validationErrors" in result ? result.validationErrors : undefined,
    });
  }

  return NextResponse.json({ permit: result.permit });
}
