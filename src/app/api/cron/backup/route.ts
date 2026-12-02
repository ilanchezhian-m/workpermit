import { NextResponse } from "next/server";
import { runDailyBackupJob } from "@/lib/backup";
import { getCurrentUser } from "@/lib/auth";

export async function POST(req: Request) {
  const secret = req.headers.get("x-cron-secret");
  const expected = process.env.CRON_SECRET;
  const user = await getCurrentUser(req);

  const authorizedBySecret = Boolean(expected && secret === expected);
  const authorizedByAdmin = user?.role === "ADMIN";

  if (!authorizedBySecret && !authorizedByAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runDailyBackupJob();
  return NextResponse.json(result);
}
