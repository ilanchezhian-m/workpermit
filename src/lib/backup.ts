import { prisma } from "./prisma";
import { sendMail } from "./email";
import { recordAuditLog } from "./audit";
import { generateDailySummaryPdf } from "./pdf";
import { DISPLAY_TIMEZONE, formatIST } from "./timezone";

export interface BackupPayload {
  exportedAt: string;
  version: string;
  users: Array<{
    id: string;
    name: string;
    loginId: string;
    loginIdLower: string;
    email: string | null;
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
  cancellationAcks: unknown[];
  systemSettings: unknown[];
  auditLogs: unknown[];
}

export async function buildFullBackupPayload(): Promise<BackupPayload> {
  const [
    users,
    areas,
    permits,
    permitPersons,
    approvals,
    extensions,
    permitVersions,
    cancellationAcks,
    systemSettings,
    auditLogs,
  ] = await Promise.all([
    // Explicitly omit passwordHash from backup exports
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        loginId: true,
        loginIdLower: true,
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
    prisma.permitCancellationAck.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.systemSetting.findMany({ orderBy: { key: "asc" } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } }),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    version: "1.1",
    users,
    areas,
    permits,
    permitPersons,
    approvals,
    extensions,
    permitVersions,
    cancellationAcks,
    systemSettings,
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

function getISTDateStamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DISPLAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "01";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export async function runDailyBackupJob(options?: {
  force?: boolean;
  now?: Date;
}) {
  const backupEmail =
    process.env.ADMIN_BACKUP_EMAIL?.trim() || "praveenjk241999@gmail.com";

  const now = options?.now ?? new Date();
  const istDateStamp = getISTDateStamp(now);
  // Start of current IST day in UTC (IST = UTC+05:30)
  const istDayStartUtc = new Date(`${istDateStamp}T00:00:00+05:30`);

  const todayPermits = await prisma.permit.findMany({
    where: {
      OR: [
        { createdAt: { gte: istDayStartUtc, lte: now } },
        { updatedAt: { gte: istDayStartUtc, lte: now } },
      ],
    },
    include: {
      createdBy: { select: { name: true } },
      assignedManager: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  if (todayPermits.length === 0 && !options?.force) {
    console.log(
      `[BACKUP] No permit activity on ${istDateStamp} IST; skipping daily backup email.`
    );
    return {
      ok: true,
      skipped: true,
      reason: `No permit activity on ${istDateStamp} IST`,
    };
  }

  const payload = await buildFullBackupPayload();

  const allPermits = payload.permits as Array<{ status: string }>;
  const statusCounts = {
    approvedActive: allPermits.filter((p) => p.status === "APPROVED").length,
    pendingManager: allPermits.filter((p) => p.status === "PENDING_MANAGER").length,
    pendingSafety: allPermits.filter((p) => p.status === "PENDING_SAFETY").length,
    cancelled: allPermits.filter((p) => p.status === "CANCELLED").length,
    closed: allPermits.filter((p) => p.status === "CLOSED").length,
    expired: allPermits.filter((p) => p.status === "EXPIRED").length,
  };

  const pdfBuffer = await generateDailySummaryPdf({
    dateLabelIST: formatIST(now, { dateOnly: true }),
    totalPermitsAllTime: payload.permits.length,
    todayPermits: todayPermits.map((p) => {
      let workTypes: string[] = [];
      try {
        const parsed = JSON.parse(p.workTypes);
        if (Array.isArray(parsed)) workTypes = parsed;
      } catch {
        workTypes = [];
      }
      return {
        permitNo: p.permitNo,
        status: p.status,
        areaOfWork: p.areaOfWork,
        workerName: p.createdBy.name,
        managerName: p.assignedManager.name,
        workTypes,
        cancellationReason: p.cancellationReason,
        updatedAt: p.updatedAt,
      };
    }),
    statusCounts,
  });

  await sendMail({
    to: backupEmail,
    subject: `Daily Safe Work Permit Report & Backup - ${istDateStamp} (${todayPermits.length} active/updated)`,
    text: [
      `HL Mando / Anand - Digital Safe Work Permit Daily Report (${istDateStamp} IST)`,
      `Permits created/updated today: ${todayPermits.length}`,
      `Totals across system: ${payload.permits.length} permits (${statusCounts.approvedActive} Active, ${statusCounts.cancelled} Cancelled, ${statusCounts.closed} Closed), ${payload.users.length} users.`,
      ``,
      `Attached:`,
      `1) SWP-Daily-Report-${istDateStamp}.pdf (Readable summary report)`,
      `2) swp-backup-${istDateStamp}.json (Full database restore file)`,
    ].join("\n"),
    html: `
    <div style="font-family: Arial, sans-serif; max-width: 580px; color: #1e293b;">
      <h2 style="margin: 0 0 8px 0; color: #0f172a;">Daily Safe Work Permit Report (${istDateStamp} IST)</h2>
      <p style="margin: 0 0 12px 0; font-size: 14px;">Attached is today&apos;s summary PDF and full JSON restore backup for <strong>HL Mando / Anand</strong>.</p>
      <ul style="font-size: 13px; line-height: 1.6;">
        <li><strong>Permits created/updated today:</strong> ${todayPermits.length}</li>
        <li><strong>Active now:</strong> ${statusCounts.approvedActive} | <strong>Cancelled:</strong> ${statusCounts.cancelled} | <strong>Closed:</strong> ${statusCounts.closed}</li>
        <li><strong>Total in system:</strong> ${payload.permits.length} permits, ${payload.users.length} users, ${payload.approvals.length} approvals</li>
      </ul>
    </div>`,
    attachments: [
      {
        filename: `SWP-Daily-Report-${istDateStamp}.pdf`,
        content: pdfBuffer,
        contentType: "application/pdf",
      },
      {
        filename: `swp-backup-${istDateStamp}.json`,
        content: JSON.stringify(payload, null, 2),
        contentType: "application/json",
      },
    ],
  });

  await recordAuditLog({
    action: "DAILY_BACKUP_EMAILED",
    details: {
      to: backupEmail,
      dateIST: istDateStamp,
      todayCount: todayPermits.length,
      permits: payload.permits.length,
      approvals: payload.approvals.length,
      users: payload.users.length,
    },
  });

  return {
    ok: true,
    skipped: false,
    todayCount: todayPermits.length,
    permits: payload.permits.length,
  };
}
