import { NextResponse } from "next/server";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import {
  getCommonManagerAuthConfig,
  upsertCommonManagerAuthConfig,
} from "@/lib/common-manager";
import { commonManagerConfigSchema } from "@/lib/validation";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const cfg = await getCommonManagerAuthConfig();
  return NextResponse.json({
    config: cfg
      ? { enabled: cfg.enabled, email: cfg.email }
      : { enabled: false, email: "manager@hlmando.local" },
  });
}

export async function PATCH(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const body = await req.json().catch(() => null);
  const parsed = commonManagerConfigSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid common manager config.", 400);
  }

  const saved = await upsertCommonManagerAuthConfig({
    enabled: parsed.data.enabled,
    email: parsed.data.email,
    password: parsed.data.password || undefined,
  });

  await recordAuditLog({
    userId: auth.user.id,
    action: "ADMIN_COMMON_MANAGER_UPDATED",
    details: {
      enabled: saved.enabled,
      email: saved.email,
      passwordUpdated: Boolean(parsed.data.password),
    },
    ip: getClientIp(req),
  });

  return NextResponse.json({ config: saved });
}
