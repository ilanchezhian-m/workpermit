import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import {
  generateBaseLoginId,
  normalizeLoginIdForLookup,
  resolveUniqueLoginIdFromSet,
} from "../src/lib/login-id";

const prisma = new PrismaClient();

interface RestoreBackupFile {
  users?: Array<{
    id: string;
    name: string;
    loginId?: string;
    loginIdLower?: string;
    email?: string | null;
    role: string;
    isActive: boolean;
    mobile?: string | null;
    employeeId?: string | null;
    managerId?: string | null;
    mustChangePassword?: boolean;
  }>;
  areas?: Array<{ id: string; name: string; isActive: boolean }>;
  permits?: Array<Record<string, unknown>>;
  permitPersons?: Array<Record<string, unknown>>;
  approvals?: Array<Record<string, unknown>>;
  extensions?: Array<Record<string, unknown>>;
  permitVersions?: Array<Record<string, unknown>>;
  cancellationAcks?: Array<Record<string, unknown>>;
  systemSettings?: Array<Record<string, unknown>>;
  auditLogs?: Array<Record<string, unknown>>;
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error("Usage: npm run restore -- <path-to-backup.json>");
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    console.error(`Backup file not found: ${resolved}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(resolved, "utf-8");
  const data = JSON.parse(raw) as RestoreBackupFile;
  const tempPasswordHash = await bcrypt.hash("TempReset@123", 10);

  console.log(`Restoring backup from ${resolved}...`);

  if (data.areas) {
    for (const area of data.areas) {
      await prisma.area.upsert({
        where: { id: area.id },
        update: { name: area.name, isActive: area.isActive },
        create: { id: area.id, name: area.name, isActive: area.isActive },
      });
    }
  }

  if (data.users) {
    const takenLoginIds = new Set<string>();
    // First pass without managerId to avoid FK ordering issues
    for (const u of data.users) {
      const base = u.loginId?.trim() || generateBaseLoginId(u.name);
      const loginId = resolveUniqueLoginIdFromSet(base, takenLoginIds);
      const loginIdLower = normalizeLoginIdForLookup(loginId);
      takenLoginIds.add(loginIdLower);
      const email =
        u.email && !u.email.endsWith(".local") && u.email.trim().length > 0
          ? u.email.trim().toLowerCase()
          : null;

      await prisma.user.upsert({
        where: { id: u.id },
        update: {
          name: u.name,
          loginId,
          loginIdLower,
          email,
          role: u.role,
          isActive: u.isActive,
          mobile: u.mobile ?? null,
          employeeId: u.employeeId ?? null,
        },
        create: {
          id: u.id,
          name: u.name,
          loginId,
          loginIdLower,
          email,
          passwordHash: tempPasswordHash,
          role: u.role,
          isActive: u.isActive,
          mobile: u.mobile ?? null,
          employeeId: u.employeeId ?? null,
          mustChangePassword: true,
        },
      });
    }
    // Second pass for managerId
    for (const u of data.users) {
      if (u.managerId) {
        await prisma.user.update({
          where: { id: u.id },
          data: { managerId: u.managerId },
        });
      }
    }
  }

  if (data.permits) {
    for (const p of data.permits) {
      const id = String(p.id);
      await prisma.permit.upsert({
        where: { id },
        update: {
          status: String(p.status),
          areaOfWork: String(p.areaOfWork),
          validFrom: new Date(String(p.validFrom)),
          validTo: new Date(String(p.validTo)),
          workTypes: String(p.workTypes),
          formData: String(p.formData),
          version: Number(p.version ?? 1),
          lastActionComment: p.lastActionComment ? String(p.lastActionComment) : null,
        },
        create: {
          id,
          permitNo: String(p.permitNo),
          status: String(p.status),
          createdById: String(p.createdById),
          assignedManagerId: String(p.assignedManagerId),
          areaOfWork: String(p.areaOfWork),
          validFrom: new Date(String(p.validFrom)),
          validTo: new Date(String(p.validTo)),
          workTypes: String(p.workTypes),
          formData: String(p.formData),
          version: Number(p.version ?? 1),
          submittedAt: p.submittedAt ? new Date(String(p.submittedAt)) : null,
          managerApprovedAt: p.managerApprovedAt ? new Date(String(p.managerApprovedAt)) : null,
          safetyApprovedAt: p.safetyApprovedAt ? new Date(String(p.safetyApprovedAt)) : null,
          hrApprovedAt: p.hrApprovedAt ? new Date(String(p.hrApprovedAt)) : null,
          closedAt: p.closedAt ? new Date(String(p.closedAt)) : null,
          expiredAt: p.expiredAt ? new Date(String(p.expiredAt)) : null,
          cancelledAt: p.cancelledAt ? new Date(String(p.cancelledAt)) : null,
          cancelledById: p.cancelledById ? String(p.cancelledById) : null,
          cancellationReason: p.cancellationReason ? String(p.cancellationReason) : null,
          cancellationCategory: p.cancellationCategory ? String(p.cancellationCategory) : null,
          lastActionComment: p.lastActionComment ? String(p.lastActionComment) : null,
        },
      });
    }
  }

  if (data.permitPersons) {
    for (const pp of data.permitPersons) {
      const id = String(pp.id);
      await prisma.permitPerson.upsert({
        where: { id },
        update: {},
        create: {
          id,
          permitId: String(pp.permitId),
          name: String(pp.name),
          age: Number(pp.age),
          signature: String(pp.signature),
        },
      });
    }
  }

  if (data.approvals) {
    for (const ap of data.approvals) {
      const id = String(ap.id);
      await prisma.approval.upsert({
        where: { id },
        update: {},
        create: {
          id,
          permitId: String(ap.permitId),
          stage: String(ap.stage),
          action: String(ap.action),
          userId: String(ap.userId),
          comment: ap.comment ? String(ap.comment) : null,
          signedAt: new Date(String(ap.signedAt)),
          ip: ap.ip ? String(ap.ip) : null,
        },
      });
    }
  }

  if (data.extensions) {
    for (const ext of data.extensions) {
      const id = String(ext.id);
      await prisma.extension.upsert({
        where: { id },
        update: {},
        create: {
          id,
          permitId: String(ext.permitId),
          previousValidTo: new Date(String(ext.previousValidTo)),
          newValidTo: new Date(String(ext.newValidTo)),
          reason: String(ext.reason),
          eshInformedConfirmed: Boolean(ext.eshInformedConfirmed),
          mandoSupervisorName: ext.mandoSupervisorName ? String(ext.mandoSupervisorName) : null,
          supervisorMobile: ext.supervisorMobile ? String(ext.supervisorMobile) : null,
          status: String(ext.status),
          requestedById: String(ext.requestedById),
        },
      });
    }
  }

  if (data.permitVersions) {
    for (const pv of data.permitVersions) {
      const id = String(pv.id);
      await prisma.permitVersion.upsert({
        where: { id },
        update: {},
        create: {
          id,
          permitId: String(pv.permitId),
          version: Number(pv.version),
          snapshot: String(pv.snapshot),
        },
      });
    }
  }

  if (data.cancellationAcks) {
    for (const ack of data.cancellationAcks) {
      const id = String(ack.id);
      await prisma.permitCancellationAck.upsert({
        where: { id },
        update: {},
        create: {
          id,
          permitId: String(ack.permitId),
          userId: String(ack.userId),
          recipientRole: String(ack.recipientRole),
          status: String(ack.status),
          acknowledgedAt: ack.acknowledgedAt ? new Date(String(ack.acknowledgedAt)) : null,
          ackIp: ack.ackIp ? String(ack.ackIp) : null,
          ackDevice: ack.ackDevice ? String(ack.ackDevice) : null,
        },
      });
    }
  }

  if (data.systemSettings) {
    for (const s of data.systemSettings) {
      await prisma.systemSetting.upsert({
        where: { key: String(s.key) },
        update: { value: String(s.value) },
        create: { key: String(s.key), value: String(s.value) },
      });
    }
  }

  if (data.auditLogs) {
    for (const al of data.auditLogs) {
      const id = String(al.id);
      await prisma.auditLog.upsert({
        where: { id },
        update: {},
        create: {
          id,
          userId: al.userId ? String(al.userId) : null,
          action: String(al.action),
          permitId: al.permitId ? String(al.permitId) : null,
          details: String(al.details ?? "{}"),
          ip: al.ip ? String(al.ip) : null,
        },
      });
    }
  }

  console.log("Backup restore complete. Newly created users received temporary password: TempReset@123 (must change at login).");
}

main()
  .catch((err) => {
    console.error("Restore failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
