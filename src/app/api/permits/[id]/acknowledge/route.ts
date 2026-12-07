import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { acknowledgeCancellationSchema } from "@/lib/validation";
import { getClientIp } from "@/lib/audit";
import { acknowledgeCancellationWorkflow } from "@/lib/permit-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = acknowledgeCancellationSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || "Confirmation is required.",
      400
    );
  }

  const result = await acknowledgeCancellationWorkflow({
    permitId: id,
    actorId: auth.user.id,
    ip: getClientIp(req),
    userAgent: req.headers.get("user-agent"),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status);
  }

  return NextResponse.json({ acknowledgement: result.acknowledgement });
}
