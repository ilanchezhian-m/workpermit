import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-helpers";
import { buildFullBackupPayload, runDailyBackupJob } from "@/lib/backup";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const payload = await buildFullBackupPayload();
  const stamp = new Date().toISOString().slice(0, 10);

  await recordAuditLog({
    userId: auth.user.id,
    action: "ADMIN_BACKUP_DOWNLOADED",
    details: { permits: payload.permits.length, users: payload.users.length },
    ip: getClientIp(req),
  });

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="swp-full-backup-${stamp}.json"`,
    },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const result = await runDailyBackupJob({ force: true });
  return NextResponse.json(result);
}
