import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { getClientIp } from "@/lib/audit";
import { sendManualCancellationReminder } from "@/lib/permit-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["SAFETY", "ADMIN"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const result = await sendManualCancellationReminder({
    permitId: id,
    actorId: auth.user.id,
    actorRole: auth.user.role,
    ip: getClientIp(req),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status);
  }

  return NextResponse.json({ ok: true, pendingCount: result.pendingCount });
}
