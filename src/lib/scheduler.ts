import cron from "node-cron";
import { prisma } from "./prisma";
import { PERMIT_CONFIG } from "./permit-config";
import { recordAuditLog } from "./audit";
import { sendCancellationAckReminderEmail, sendPermitTemplateEmail } from "./email";
import { createInAppNotifications, parseWorkTypes } from "./permit-service";
import { runDailyBackupJob } from "./backup";

export async function runMaintenanceTick(now = new Date()) {
  const results = {
    expiredCount: 0,
    expiryRemindersSent: 0,
    manager4hRemindersSent: 0,
    manager8hEscalationsSent: 0,
    cancellationAckRemindersSent: 0,
  };

  // 1. Auto-expire APPROVED permits whose validTo has passed
  const expiredCandidates = await prisma.permit.findMany({
    where: {
      status: "APPROVED",
      validTo: { lt: now },
    },
    include: { createdBy: true, assignedManager: true },
  });

  for (const permit of expiredCandidates) {
    await prisma.permit.update({
      where: { id: permit.id },
      data: {
        status: "EXPIRED",
        expiredAt: now,
      },
    });

    await recordAuditLog({
      action: "PERMIT_AUTO_EXPIRED",
      permitId: permit.id,
      details: { permitNo: permit.permitNo, validTo: permit.validTo.toISOString() },
    });

    await createInAppNotifications(
      [permit.createdById, permit.assignedManagerId],
      permit.id,
      "EXPIRED",
      `Permit ${permit.permitNo} has expired as its validity window ended.`
    );
    results.expiredCount += 1;
  }

  // 2. Send expiry reminder 30 minutes before validTo
  const in30Minutes = new Date(now.getTime() + 30 * 60 * 1000);
  const reminderCandidates = await prisma.permit.findMany({
    where: {
      status: "APPROVED",
      validTo: { gt: now, lte: in30Minutes },
      expiryReminderSentAt: null,
    },
    include: { createdBy: true, assignedManager: true },
  });

  for (const permit of reminderCandidates) {
    await prisma.permit.update({
      where: { id: permit.id },
      data: { expiryReminderSentAt: now },
    });

    await createInAppNotifications(
      [permit.createdById, permit.assignedManagerId],
      permit.id,
      "EXPIRY_REMINDER",
      `Permit ${permit.permitNo} expires in ~30 minutes. Close out or request extension.`
    );

    await sendPermitTemplateEmail({
      template: "expiry-reminder",
      to: [permit.createdBy.email, permit.assignedManager.email],
      permit: {
        permitId: permit.id,
        permitNo: permit.permitNo,
        workerName: permit.createdBy.name,
        areaOfWork: permit.areaOfWork,
        workTypes: parseWorkTypes(permit.workTypes),
        validFrom: permit.validFrom,
        validTo: permit.validTo,
      },
    });
    results.expiryRemindersSent += 1;
  }

  // 3. Manager 4-hour reminder
  const threshold4h = new Date(
    now.getTime() - PERMIT_CONFIG.managerReminderHours * 60 * 60 * 1000
  );
  const pending4h = await prisma.permit.findMany({
    where: {
      status: "PENDING_MANAGER",
      submittedAt: { lte: threshold4h },
      managerReminder4hSentAt: null,
    },
    include: { createdBy: true, assignedManager: true },
  });

  for (const permit of pending4h) {
    await prisma.permit.update({
      where: { id: permit.id },
      data: { managerReminder4hSentAt: now },
    });

    await createInAppNotifications(
      [permit.assignedManagerId],
      permit.id,
      "MANAGER_REMINDER",
      `Reminder: permit ${permit.permitNo} is still awaiting your approval.`
    );

    if (permit.assignedManager.email) {
      await sendPermitTemplateEmail({
        template: "manager-reminder",
        to: permit.assignedManager.email,
        permit: {
          permitId: permit.id,
          permitNo: permit.permitNo,
          workerName: permit.createdBy.name,
          areaOfWork: permit.areaOfWork,
          workTypes: parseWorkTypes(permit.workTypes),
          validFrom: permit.validFrom,
          validTo: permit.validTo,
        },
        managerName: permit.assignedManager.name,
        comment: `Waiting for over ${PERMIT_CONFIG.managerReminderHours} hours.`,
      });
    }
    results.manager4hRemindersSent += 1;
  }

  // 4. Manager 8-hour escalation to Safety & Admin
  const threshold8h = new Date(
    now.getTime() - PERMIT_CONFIG.managerEscalationHours * 60 * 60 * 1000
  );
  const pending8h = await prisma.permit.findMany({
    where: {
      status: "PENDING_MANAGER",
      submittedAt: { lte: threshold8h },
      managerReminder8hSentAt: null,
    },
    include: { createdBy: true, assignedManager: true },
  });

  if (pending8h.length > 0) {
    const escalationUsers = await prisma.user.findMany({
      where: { role: { in: ["SAFETY", "ADMIN"] }, isActive: true },
      select: { id: true, email: true },
    });

    for (const permit of pending8h) {
      await prisma.permit.update({
        where: { id: permit.id },
        data: { managerReminder8hSentAt: now },
      });

      const recipients = [
        permit.assignedManager.email,
        ...escalationUsers.map((u) => u.email),
      ].filter((e): e is string => Boolean(e));

      await createInAppNotifications(
        [permit.assignedManagerId, ...escalationUsers.map((u) => u.id)],
        permit.id,
        "ESCALATION_8H",
        `Escalation: permit ${permit.permitNo} has waited over ${PERMIT_CONFIG.managerEscalationHours}h for manager ${permit.assignedManager.name}.`
      );

      await sendPermitTemplateEmail({
        template: "manager-reminder",
        to: recipients,
        permit: {
          permitId: permit.id,
          permitNo: permit.permitNo,
          workerName: permit.createdBy.name,
          areaOfWork: permit.areaOfWork,
          workTypes: parseWorkTypes(permit.workTypes),
          validFrom: permit.validFrom,
          validTo: permit.validTo,
        },
        managerName: permit.assignedManager.name,
        comment: `ESCALATION: Waiting for over ${PERMIT_CONFIG.managerEscalationHours} hours without manager action.`,
      });
      results.manager8hEscalationsSent += 1;
    }
  }

  // 5. Cancelled permits awaiting worker acknowledgement after 15 minutes (configurable)
  const ackThreshold = new Date(
    now.getTime() - PERMIT_CONFIG.cancellationAckReminderMinutes * 60 * 1000
  );
  const overdueCancelled = await prisma.permit.findMany({
    where: {
      status: "CANCELLED",
      cancelledAt: { lte: ackThreshold },
      ackReminderSentAt: null,
      cancellationAcks: {
        some: {
          recipientRole: "WORKER",
          status: "PENDING",
        },
      },
    },
    include: {
      createdBy: { select: { id: true, name: true } },
      assignedManager: { select: { id: true, name: true, email: true } },
    },
  });

  if (overdueCancelled.length > 0) {
    const safetyUsers = await prisma.user.findMany({
      where: { role: "SAFETY", isActive: true },
      select: { id: true, email: true },
    });

    for (const permit of overdueCancelled) {
      await prisma.permit.update({
        where: { id: permit.id },
        data: { ackReminderSentAt: now },
      });

      const emailTargets = [
        permit.assignedManager.email,
        ...safetyUsers.map((s) => s.email),
      ].filter((e): e is string => Boolean(e));

      await sendCancellationAckReminderEmail({
        to: emailTargets,
        permitId: permit.id,
        permitNo: permit.permitNo,
        areaOfWork: permit.areaOfWork,
        workerName: permit.createdBy.name,
        cancelledAt: permit.cancelledAt ?? now,
        reason: permit.cancellationReason ?? "Safety stop",
      });

      await createInAppNotifications(
        [permit.assignedManagerId, ...safetyUsers.map((s) => s.id)],
        permit.id,
        "CANCELLATION_ACK_REMINDER",
        `Worker ${permit.createdBy.name} has NOT confirmed stop work for cancelled permit ${permit.permitNo}.`
      );

      await recordAuditLog({
        action: "CANCELLATION_ACK_REMINDER_SENT",
        permitId: permit.id,
        details: {
          permitNo: permit.permitNo,
          workerName: permit.createdBy.name,
          minutesOverdue: PERMIT_CONFIG.cancellationAckReminderMinutes,
        },
      });

      results.cancellationAckRemindersSent += 1;
    }
  }

  return results;
}

const globalForScheduler = globalThis as unknown as {
  swpSchedulerStarted?: boolean;
};

export function startBackgroundScheduler() {
  if (globalForScheduler.swpSchedulerStarted) return;
  globalForScheduler.swpSchedulerStarted = true;

  // Every 5 minutes: expiry + reminders
  cron.schedule("*/5 * * * *", async () => {
    try {
      await runMaintenanceTick();
    } catch (err) {
      console.error("[SCHEDULER] Maintenance tick failed:", err);
    }
  });

  // Daily at 11:00 PM IST (Asia/Kolkata)
  cron.schedule(
    "0 23 * * *",
    async () => {
      try {
        await runDailyBackupJob();
      } catch (err) {
        console.error("[SCHEDULER] Daily backup job failed:", err);
      }
    },
    { timezone: "Asia/Kolkata" }
  );

  console.log("[SCHEDULER] Background jobs registered (5-min expiry/reminders & 11 PM IST backup).");
}
