import { NextResponse } from "next/server";
import { runDailyBackupJob } from "@/lib/backup";
import { getCurrentUser } from "@/lib/auth";

async function handleBackup(req: Request) {
  const secret = req.headers.get("x-cron-secret");
  const authHeader = req.headers.get("authorization");
  const expected = process.env.CRON_SECRET;
  const user = await getCurrentUser(req);

  const authorizedBySecret = Boolean(
    expected && (secret === expected || authHeader === `Bearer ${expected}`)
  );
  const authorizedByAdmin = user?.role === "ADMIN";

  if (!authorizedBySecret && !authorizedByAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runDailyBackupJob();
  return NextResponse.json(result);
}

export async function GET(req: Request) {
  return handleBackup(req);
}

export async function POST(req: Request) {
  return handleBackup(req);
}
