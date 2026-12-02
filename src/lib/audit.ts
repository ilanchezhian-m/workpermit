import { prisma } from "./prisma";

export async function recordAuditLog(params: {
  userId?: string | null;
  action: string;
  permitId?: string | null;
  details?: Record<string, unknown>;
  ip?: string | null;
}) {
  await prisma.auditLog.create({
    data: {
      userId: params.userId ?? null,
      action: params.action,
      permitId: params.permitId ?? null,
      details: JSON.stringify(params.details ?? {}),
      ip: params.ip ?? null,
    },
  });
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    return xff.split(",")[0].trim();
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "127.0.0.1";
}
