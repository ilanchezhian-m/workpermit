import { prisma } from "./prisma";
import { sendMail } from "./email";
import { recordAuditLog } from "./audit";

export interface BackupPayload {
  exportedAt: string;
  version: string;
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    isActive: boolean;
    mobile: string | null;
    employeeId: string | null;
    managerId: string | null;
    mustChangePassword: boolean;
    createdAt: Date;
  }>;
  areas: Array<{
    id: string;
    name: string;
    isActive: boolean;
    createdAt: Date;
  }>;
  permits: unknown[];
  permitPersons: unknown[];
  approvals: unknown[];
  extensions: unknown[];
  permitVersions: unknown[];
  auditLogs: unknown[];
}

export async function buildFullBackupPayload(): Promise<BackupPayload> {
  const [users, areas, permits, permitPersons, approvals, extensions, permitVersions, auditLogs] =
    await Promise.all([
      // Explicitly omit passwordHash from backup exports
      prisma.user.findMany({
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          mobile: true,
          employeeId: true,
          managerId: true,
          mustChangePassword: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.area.findMany({ orderBy: { name: "asc" } }),
      prisma.permit.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.permitPerson.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.approval.findMany({ orderBy: { signedAt: "asc" } }),
      prisma.extension.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.permitVersion.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } }),
    ]);

  return {
    exportedAt: new Date().toISOString(),
    version: "1.0",
    users,
    areas,
    permits,
    permitPersons,
    approvals,
    extensions,
    permitVersions,
    auditLogs,
  };
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = value instanceof Date ? value.toISOString() : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return lines.join("\n");
}

export async function runDailyBackupJob() {
  const backupEmail = process.env.ADMIN_BACKUP_EMAIL?.trim();
  if (!backupEmail) {
    console.log("[BACKUP] ADMIN_BACKUP_EMAIL not configured; skipping email backup.");
    return { ok: false, reason: "ADMIN_BACKUP_EMAIL not set" };
  }

  const payload = await buildFullBackupPayload();
  const dateStamp = new Date().toISOString().slice(0, 10);

  const permitsCsv = rowsToCsv(
    [
      "id",
      "permitNo",
      "status",
      "areaOfWork",
      "createdById",
      "assignedManagerId",
      "validFrom",
      "validTo",
      "submittedAt",
      "managerApprovedAt",
      "safetyApprovedAt",
      "closedAt",
      "expiredAt",
    ],
    payload.permits as Array<Record<string, unknown>>
  );

  const approvalsCsv = rowsToCsv(
    ["id", "permitId", "stage", "action", "userId", "comment", "signedAt", "ip"],
    payload.approvals as Array<Record<string, unknown>>
  );

  const usersCsv = rowsToCsv(
    ["id", "name", "email", "role", "isActive", "mobile", "employeeId", "managerId"],
    payload.users as unknown as Array<Record<string, unknown>>
  );

  await sendMail({
    to: backupEmail,
    subject: `Daily Safe Work Permit Backup - ${dateStamp}`,
    text: `Attached is the daily backup for HL Mando / Anand Digital Safe Work Permit System (${dateStamp}).\nCounts: ${payload.users.length} users, ${payload.permits.length} permits, ${payload.approvals.length} approvals.`,
    html: `<p>Attached is the daily backup for <strong>HL Mando / Anand Digital Safe Work Permit System</strong> (${dateStamp}).</p><ul><li>Users: ${payload.users.length}</li><li>Permits: ${payload.permits.length}</li><li>Approvals: ${payload.approvals.length}</li></ul>`,
    attachments: [
      {
        filename: `swp-backup-${dateStamp}.json`,
        content: JSON.stringify(payload, null, 2),
        contentType: "application/json",
      },
      {
        filename: `swp-permits-${dateStamp}.csv`,
        content: permitsCsv,
        contentType: "text/csv",
      },
      {
        filename: `swp-approvals-${dateStamp}.csv`,
        content: approvalsCsv,
        contentType: "text/csv",
      },
      {
        filename: `swp-users-${dateStamp}.csv`,
        content: usersCsv,
        contentType: "text/csv",
      },
    ],
  });

  await recordAuditLog({
    action: "DAILY_BACKUP_EMAILED",
    details: {
      to: backupEmail,
      permits: payload.permits.length,
      approvals: payload.approvals.length,
      users: payload.users.length,
    },
  });

  return { ok: true, permits: payload.permits.length };
}
