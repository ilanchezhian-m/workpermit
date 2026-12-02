import { NextResponse } from "next/server";
import { runMaintenanceTick } from "@/lib/scheduler";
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

  const results = await runMaintenanceTick();
  return NextResponse.json({ ok: true, results });
}
