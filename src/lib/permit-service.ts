import { prisma } from "./prisma";
import { PERMIT_CONFIG, WorkTypeKey } from "./permit-config";
import { recordAuditLog } from "./audit";
import {
  sendCancellationAckReminderEmail,
  sendCancellationEmail,
  sendPermitTemplateEmail,
} from "./email";
import { generatePermitPdf } from "./pdf";
import { getCommonManagerAuthConfig } from "./common-manager";
import {
  PermitFormData,
  permitFormDataSchema,
  UserRole,
  validatePermitForSubmission,
} from "./validation";
import { verifyPassword, sha256 } from "./auth";

export async function generateNextPermitNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const seq = await prisma.$transaction(async (tx) => {
    const existing = await tx.permitSequence.findUnique({ where: { year } });
    if (!existing) {
      return tx.permitSequence.create({
        data: { year, lastSeq: 1 },
      });
    }
    return tx.permitSequence.update({
      where: { year },
      data: { lastSeq: { increment: 1 } },
    });
  });

  return `SWP-${year}-${String(seq.lastSeq).padStart(6, "0")}`;
}

export function parseWorkTypes(raw: string): WorkTypeKey[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WorkTypeKey[]) : [];
  } catch {
    return [];
  }
}

export function parseFormData(raw: string): PermitFormData {
  try {
    const parsed = JSON.parse(raw);
    return permitFormDataSchema.parse(parsed);
  } catch {
    return permitFormDataSchema.parse({});
  }
}

export async function createInAppNotifications(
  userIds: string[],
  permitId: string,
  type: string,
  message: string
) {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  await prisma.notification.createMany({
    data: uniqueIds.map((userId) => ({
      userId,
      permitId,
      type,
      message,
    })),
  });
}

export async function verifyDigitalSignature(params: {
  userId: string;
  password?: string;
  otpCode?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const user = await prisma.user.findUnique({ where: { id: params.userId } });
  if (!user || !user.isActive) {
    return { ok: false, error: "User account is inactive." };
  }

  if (params.otpCode && params.otpCode.trim().length > 0) {
    const codeHash = sha256(params.otpCode.trim());
    const otp = await prisma.otpToken.findFirst({
      where: {
        userId: user.id,
        purpose: "SIGNATURE_OTP",
        codeHash,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!otp) {
      return { ok: false, error: "Invalid or expired signature OTP." };
    }
    await prisma.otpToken.update({
      where: { id: otp.id },
      data: { usedAt: new Date() },
    });
    return { ok: true };
  }

  if (!params.password) {
    return {
      ok: false,
      error: "Password (or OTP) re-entry is required as your digital signature.",
    };
  }

  const valid = await verifyPassword(params.password, user.passwordHash);
  if (!valid && user.role === "MANAGER") {
    const commonMgr = await getCommonManagerAuthConfig();
    if (commonMgr && commonMgr.enabled) {
      const commonValid = await verifyPassword(params.password, commonMgr.passwordHash);
      if (commonValid) return { ok: true };
    }
  }
  if (!valid) {
    return { ok: false, error: "Incorrect password for digital signature." };
  }

  return { ok: true };
}

export async function getPermitForPdf(permitId: string) {
  const permit = await prisma.permit.findUnique({
    where: { id: permitId },
    include: {
      createdBy: { select: { name: true, email: true } },
      assignedManager: { select: { name: true, email: true } },
      cancelledBy: { select: { name: true, email: true } },
      persons: true,
      approvals: {
        include: { user: { select: { name: true, role: true } } },
        orderBy: { signedAt: "asc" },
      },
      cancellationAcks: {
        include: { user: { select: { name: true, email: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!permit) return null;

  return {
    permitNo: permit.permitNo,
    status: permit.status,
    areaOfWork: permit.areaOfWork,
    validFrom: permit.validFrom,
    validTo: permit.validTo,
    submittedAt: permit.submittedAt,
    managerApprovedAt: permit.managerApprovedAt,
    safetyApprovedAt: permit.safetyApprovedAt,
    hrApprovedAt: permit.hrApprovedAt,
    closedAt: permit.closedAt,
    cancelledAt: permit.cancelledAt,
    cancelledBy: permit.cancelledBy,
    cancellationReason: permit.cancellationReason,
    cancellationCategory: permit.cancellationCategory,
    workTypes: parseWorkTypes(permit.workTypes),
    formData: parseFormData(permit.formData),
    createdBy: permit.createdBy,
    assignedManager: permit.assignedManager,
    persons: permit.persons,
    approvals: permit.approvals,
    cancellationAcks: permit.cancellationAcks,
  };
}

export async function submitPermitWorkflow(params: {
  permitId: string;
  actorId: string;
  ip: string;
}) {
  const permit = await prisma.permit.findUnique({
    where: { id: params.permitId },
    include: {
      createdBy: true,
      assignedManager: true,
      persons: true,
    },
  });

  if (!permit) {
    return { ok: false as const, status: 404, error: "Permit not found." };
  }
  if (permit.createdById !== params.actorId) {
    return { ok: false as const, status: 403, error: "Forbidden." };
  }
  if (permit.status !== "DRAFT" && permit.status !== "SENT_BACK") {
    return {
      ok: false as const,
      status: 400,
      error: `Cannot submit a permit in ${permit.status} status.`,
    };
  }

  const workTypes = parseWorkTypes(permit.workTypes);
  const formData = parseFormData(permit.formData);

  const check = validatePermitForSubmission({
    areaOfWork: permit.areaOfWork,
    validFrom: permit.validFrom,
    validTo: permit.validTo,
    workTypes,
    formData,
    persons: permit.persons,
  });

  if (!check.valid) {
    return {
      ok: false as const,
      status: 400,
      error: check.errors.join(" "),
      validationErrors: check.errors,
    };
  }

  // Assign official sequential SWP-YYYY-XXXXXX number if still a DRAFT placeholder
  const finalPermitNo = permit.permitNo.startsWith("DRAFT-")
    ? await generateNextPermitNumber()
    : permit.permitNo;

  const isResubmit = permit.status === "SENT_BACK";
  const nextVersion = isResubmit ? permit.version + 1 : permit.version;
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.permit.update({
      where: { id: permit.id },
      data: {
        permitNo: finalPermitNo,
        status: "PENDING_MANAGER",
        version: nextVersion,
        submittedAt: now,
        lastActionComment: null,
        managerReminder4hSentAt: null,
        managerReminder8hSentAt: null,
      },
      include: {
        createdBy: true,
        assignedManager: true,
        persons: true,
      },
    });

    await tx.permitVersion.create({
      data: {
        permitId: p.id,
        version: nextVersion,
        snapshot: JSON.stringify({
          permitNo: p.permitNo,
          status: p.status,
          areaOfWork: p.areaOfWork,
          validFrom: p.validFrom,
          validTo: p.validTo,
          workTypes,
          formData,
          persons: p.persons,
        }),
      },
    });

    return p;
  });

  await recordAuditLog({
    userId: params.actorId,
    action: isResubmit ? "PERMIT_RESUBMITTED" : "PERMIT_SUBMITTED",
    permitId: updated.id,
    details: {
      permitNo: updated.permitNo,
      version: updated.version,
      assignedManagerId: updated.assignedManagerId,
    },
    ip: params.ip,
  });

  const safetyUsers = await prisma.user.findMany({
    where: { role: "SAFETY", isActive: true },
    select: { id: true, email: true },
  });

  await createInAppNotifications(
    [updated.assignedManagerId],
    updated.id,
    "ACTION_REQUIRED",
    `Action needed: permit ${updated.permitNo} waiting for your approval.`
  );
  await createInAppNotifications(
    safetyUsers.map((s) => s.id),
    updated.id,
    "FYI_SUBMITTED",
    `FYI: permit ${updated.permitNo} submitted by ${updated.createdBy.name}, waiting for manager ${updated.assignedManager.name}.`
  );
  await createInAppNotifications(
    [updated.createdById],
    updated.id,
    "SUBMITTED",
    `Submitted: permit ${updated.permitNo} is waiting for ${updated.assignedManager.name}.`
  );

  const summary = {
    permitId: updated.id,
    permitNo: updated.permitNo,
    workerName: updated.createdBy.name,
    areaOfWork: updated.areaOfWork,
    workTypes,
    validFrom: updated.validFrom,
    validTo: updated.validTo,
  };

  await Promise.all([
    sendPermitTemplateEmail({
      template: "submitted-to-manager",
      to: updated.assignedManager.email,
      permit: summary,
      managerName: updated.assignedManager.name,
    }),
    safetyUsers.length > 0
      ? sendPermitTemplateEmail({
          template: "submitted-to-safety",
          to: safetyUsers.map((s) => s.email),
          permit: summary,
          managerName: updated.assignedManager.name,
        })
      : Promise.resolve(),
    sendPermitTemplateEmail({
      template: "submitted-confirmation-to-worker",
      to: updated.createdBy.email,
      permit: summary,
      managerName: updated.assignedManager.name,
    }),
  ]);

  return { ok: true as const, permit: updated };
}

export async function processPermitDecision(params: {
  permitId: string;
  actorId: string;
  actorRole: UserRole;
  actorName: string;
  action: "APPROVE" | "REJECT" | "SEND_BACK";
  comment?: string;
  password?: string;
  otpCode?: string;
  electricalChecklistConfirmed?: boolean;
  extraSafetyNotes?: string;
  ip: string;
}) {
  const permit = await prisma.permit.findUnique({
    where: { id: params.permitId },
    include: {
      createdBy: true,
      assignedManager: true,
      extensions: {
        where: { status: { in: ["PENDING_MANAGER", "PENDING_SAFETY"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!permit) {
    return { ok: false as const, status: 404, error: "Permit not found." };
  }

  const workTypes = parseWorkTypes(permit.workTypes);
  const formData = parseFormData(permit.formData);
  const activeExtension = permit.extensions[0];

  // Validate state machine & role permissions
  let stage: string = "";
  let nextStatus: string = "";
  let isExtensionFlow = false;

  if (permit.status === "PENDING_MANAGER") {
    if (params.actorRole !== "MANAGER" || permit.assignedManagerId !== params.actorId) {
      return {
        ok: false as const,
        status: 403,
        error: "Only the assigned manager can act on a PENDING_MANAGER permit.",
      };
    }
    stage = "MANAGER";
    if (params.action === "APPROVE") nextStatus = "PENDING_SAFETY";
    else if (params.action === "REJECT") nextStatus = "REJECTED";
    else nextStatus = "SENT_BACK";
  } else if (permit.status === "PENDING_SAFETY") {
    if (params.actorRole !== "SAFETY") {
      return {
        ok: false as const,
        status: 403,
        error: "Only Safety (ESH) users can act on a PENDING_SAFETY permit.",
      };
    }
    stage = "SAFETY";
    if (params.action === "APPROVE") {
      nextStatus = PERMIT_CONFIG.enableHrApproval ? "PENDING_HR" : "APPROVED";
    } else if (params.action === "REJECT") {
      nextStatus = "REJECTED";
    } else {
      nextStatus = "SENT_BACK";
    }
  } else if (permit.status === "PENDING_HR") {
    if (params.actorRole !== "ADMIN") {
      return {
        ok: false as const,
        status: 403,
        error: "Only HR & Admin can give final HR approval.",
      };
    }
    stage = "HR";
    if (params.action === "APPROVE") nextStatus = "APPROVED";
    else if (params.action === "REJECT") nextStatus = "REJECTED";
    else nextStatus = "SENT_BACK";
  } else if (permit.status === "EXTENSION_PENDING" && activeExtension) {
    isExtensionFlow = true;
    if (activeExtension.status === "PENDING_MANAGER") {
      if (params.actorRole !== "MANAGER" || permit.assignedManagerId !== params.actorId) {
        return {
          ok: false as const,
          status: 403,
          error: "Only the assigned manager can review this extension request.",
        };
      }
      stage = "EXTENSION_MANAGER";
      nextStatus = params.action === "REJECT" ? "APPROVED" : "EXTENSION_PENDING";
    } else if (activeExtension.status === "PENDING_SAFETY") {
      if (params.actorRole !== "SAFETY") {
        return {
          ok: false as const,
          status: 403,
          error: "Only Safety (ESH) can give final approval on this extension request.",
        };
      }
      stage = "EXTENSION_SAFETY";
      nextStatus = "APPROVED";
    } else {
      return { ok: false as const, status: 400, error: "No pending extension step found." };
    }
  } else {
    return {
      ok: false as const,
      status: 400,
      error: `Permit in status ${permit.status} cannot be reviewed at this stage.`,
    };
  }

  // Mandatory comment on Reject or Send Back
  if ((params.action === "REJECT" || params.action === "SEND_BACK") && !params.comment?.trim()) {
    return {
      ok: false as const,
      status: 400,
      error:
        params.action === "REJECT"
          ? "A rejection reason is mandatory."
          : "A comment explaining required corrections is mandatory when sending back.",
    };
  }

  // Electrical work checklist confirmation check when approving electrical permit
  if (
    params.action === "APPROVE" &&
    !isExtensionFlow &&
    workTypes.includes("ELECTRICAL_WORK") &&
    PERMIT_CONFIG.validationRules.requireElectricalChecklistConfirmationOnApproval
  ) {
    if (stage === "MANAGER" && !params.electricalChecklistConfirmed && !formData.electricalWork.maintenanceChecklistConfirmedBy) {
      return {
        ok: false as const,
        status: 400,
        error: "Electrical work checklist must be confirmed before approving.",
      };
    }
    if (stage === "SAFETY" && !params.electricalChecklistConfirmed && !formData.electricalWork.eshVerifiedNote) {
      // Allow ESH confirmation checkbox or existing manager confirmation + ESH checkbox
      if (!params.electricalChecklistConfirmed) {
        return {
          ok: false as const,
          status: 400,
          error: "Please confirm ESH verification of the Electrical Work checklist.",
        };
      }
    }
  }

  // Digital signature verification before APPROVE
  if (params.action === "APPROVE") {
    const sigCheck = await verifyDigitalSignature({
      userId: params.actorId,
      password: params.password,
      otpCode: params.otpCode,
    });
    if (!sigCheck.ok) {
      return {
        ok: false as const,
        status: 401,
        error: sigCheck.error ?? "Digital signature verification failed.",
      };
    }
  }

  const now = new Date();
  const updatedFormData: PermitFormData = {
    ...formData,
    electricalWork: {
      ...formData.electricalWork,
      maintenanceChecklistConfirmedBy:
        stage === "MANAGER" && params.electricalChecklistConfirmed
          ? params.actorName
          : formData.electricalWork.maintenanceChecklistConfirmedBy,
      maintenanceChecklistConfirmedAt:
        stage === "MANAGER" && params.electricalChecklistConfirmed
          ? now.toISOString()
          : formData.electricalWork.maintenanceChecklistConfirmedAt,
      eshVerifiedNote:
        stage === "SAFETY" && params.extraSafetyNotes
          ? params.extraSafetyNotes
          : formData.electricalWork.eshVerifiedNote,
    },
  };

  const updated = await prisma.$transaction(async (tx) => {
    await tx.approval.create({
      data: {
        permitId: permit.id,
        stage,
        action: params.action,
        userId: params.actorId,
        comment: params.comment?.trim() || params.extraSafetyNotes?.trim() || null,
        signedAt: now,
        ip: params.ip,
      },
    });

    if (isExtensionFlow && activeExtension) {
      if (params.action === "APPROVE" && stage === "EXTENSION_MANAGER") {
        await tx.extension.update({
          where: { id: activeExtension.id },
          data: { status: "PENDING_SAFETY", managerApprovedAt: now },
        });
        return tx.permit.update({
          where: { id: permit.id },
          data: { status: "EXTENSION_PENDING" },
          include: { createdBy: true, assignedManager: true },
        });
      }
      if (params.action === "APPROVE" && stage === "EXTENSION_SAFETY") {
        await tx.extension.update({
          where: { id: activeExtension.id },
          data: { status: "APPROVED", safetyApprovedAt: now },
        });
        return tx.permit.update({
          where: { id: permit.id },
          data: {
            status: "APPROVED",
            validTo: activeExtension.newValidTo,
            expiryReminderSentAt: null,
          },
          include: { createdBy: true, assignedManager: true },
        });
      }
      // Reject or send back extension returns permit to its active window (or keeps validTo unchanged)
      await tx.extension.update({
        where: { id: activeExtension.id },
        data: { status: "REJECTED" },
      });
      return tx.permit.update({
        where: { id: permit.id },
        data: {
          status: "APPROVED",
          lastActionComment: params.comment?.trim() || "Extension rejected",
        },
        include: { createdBy: true, assignedManager: true },
      });
    }

    return tx.permit.update({
      where: { id: permit.id },
      data: {
        status: nextStatus,
        formData: JSON.stringify(updatedFormData),
        managerApprovedAt:
          stage === "MANAGER" && params.action === "APPROVE" ? now : permit.managerApprovedAt,
        safetyApprovedAt:
          stage === "SAFETY" && params.action === "APPROVE" ? now : permit.safetyApprovedAt,
        hrApprovedAt:
          stage === "HR" && params.action === "APPROVE" ? now : permit.hrApprovedAt,
        lastActionComment:
          params.action === "APPROVE"
            ? params.extraSafetyNotes?.trim() || params.comment?.trim() || null
            : params.comment?.trim() || null,
      },
      include: { createdBy: true, assignedManager: true },
    });
  });

  await recordAuditLog({
    userId: params.actorId,
    action: `${stage}_${params.action}`,
    permitId: updated.id,
    details: {
      permitNo: updated.permitNo,
      nextStatus: updated.status,
      comment: params.comment || params.extraSafetyNotes || null,
    },
    ip: params.ip,
  });

  const safetyUsers = await prisma.user.findMany({
    where: { role: "SAFETY", isActive: true },
    select: { id: true, email: true },
  });

  const summary = {
    permitId: updated.id,
    permitNo: updated.permitNo,
    workerName: updated.createdBy.name,
    areaOfWork: updated.areaOfWork,
    workTypes,
    validFrom: updated.validFrom,
    validTo: updated.validTo,
  };

  if (updated.status === "PENDING_SAFETY" || (isExtensionFlow && stage === "EXTENSION_MANAGER" && params.action === "APPROVE")) {
    await createInAppNotifications(
      safetyUsers.map((s) => s.id),
      updated.id,
      "READY_FOR_SAFETY",
      `Ready for your approval: permit ${updated.permitNo} (approved by ${params.actorName}).`
    );
    await createInAppNotifications(
      [updated.createdById],
      updated.id,
      "MANAGER_APPROVED",
      `Permit ${updated.permitNo} approved by manager ${params.actorName} and forwarded to Safety.`
    );
    await Promise.all([
      safetyUsers.length > 0
        ? sendPermitTemplateEmail({
            template: "manager-approved-to-safety",
            to: safetyUsers.map((s) => s.email),
            permit: summary,
            managerName: params.actorName,
          })
        : Promise.resolve(),
      sendPermitTemplateEmail({
        template: "manager-approved-to-worker",
        to: updated.createdBy.email,
        permit: summary,
        managerName: params.actorName,
      }),
    ]);
  } else if (updated.status === "APPROVED" && params.action === "APPROVE") {
    const pdfData = await getPermitForPdf(updated.id);
    const pdfBuffer = pdfData ? await generatePermitPdf(pdfData) : null;
    const attachments = pdfBuffer
      ? [
          {
            filename: `${updated.permitNo}.pdf`,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ]
      : undefined;

    await createInAppNotifications(
      [updated.createdById, updated.assignedManagerId],
      updated.id,
      "APPROVED",
      `Permit ${updated.permitNo} is now APPROVED (ACTIVE).`
    );

    const recipients = Array.from(
      new Set([
        updated.createdBy.email,
        updated.assignedManager.email,
        ...safetyUsers.map((s) => s.email),
      ])
    );

    await sendPermitTemplateEmail({
      template: "final-approved",
      to: recipients,
      permit: summary,
      actorName: params.actorName,
      comment: params.extraSafetyNotes || params.comment,
      attachments,
    });
  } else if (updated.status === "REJECTED") {
    await createInAppNotifications(
      [updated.createdById, updated.assignedManagerId],
      updated.id,
      "REJECTED",
      `Permit ${updated.permitNo} was REJECTED by ${params.actorName}: ${params.comment}`
    );
    await sendPermitTemplateEmail({
      template: "rejected",
      to: [updated.createdBy.email, updated.assignedManager.email],
      permit: summary,
      actorName: params.actorName,
      comment: params.comment,
    });
  } else if (updated.status === "SENT_BACK") {
    await createInAppNotifications(
      [updated.createdById],
      updated.id,
      "SENT_BACK",
      `Permit ${updated.permitNo} sent back by ${params.actorName}: ${params.comment}`
    );
    await sendPermitTemplateEmail({
      template: "sent-back",
      to: updated.createdBy.email,
      permit: summary,
      actorName: params.actorName,
      comment: params.comment,
    });
  }

  return { ok: true as const, permit: updated };
}

export async function closeoutPermitWorkflow(params: {
  permitId: string;
  actorId: string;
  actorRole: UserRole;
  engineerName: string;
  signature: string;
  ip: string;
}) {
  const permit = await prisma.permit.findUnique({
    where: { id: params.permitId },
    include: { createdBy: true, assignedManager: true },
  });
  if (!permit) {
    return { ok: false as const, status: 404, error: "Permit not found." };
  }
  const allowed =
    params.actorRole === "ADMIN" ||
    params.actorRole === "SAFETY" ||
    (params.actorRole === "MANAGER" && permit.assignedManagerId === params.actorId) ||
    (params.actorRole === "WORKER" && permit.createdById === params.actorId);

  if (!allowed) {
    return { ok: false as const, status: 403, error: "Forbidden." };
  }
  if (permit.status !== "APPROVED" && permit.status !== "EXPIRED") {
    return {
      ok: false as const,
      status: 400,
      error: "Only APPROVED (active) or EXPIRED permits can be closed out.",
    };
  }

  const now = new Date();
  const formData = parseFormData(permit.formData);
  const updatedFormData: PermitFormData = {
    ...formData,
    afterWorkCompletion: {
      cancelledAndReady: true,
      engineerName: params.engineerName,
      signature: params.signature,
      completedAt: now.toISOString(),
    },
  };

  const updated = await prisma.$transaction(async (tx) => {
    await tx.approval.create({
      data: {
        permitId: permit.id,
        stage: "CLOSEOUT",
        action: "CLOSE",
        userId: params.actorId,
        comment: `Closed by ${params.engineerName}`,
        signedAt: now,
        ip: params.ip,
      },
    });

    return tx.permit.update({
      where: { id: permit.id },
      data: {
        status: "CLOSED",
        closedAt: now,
        formData: JSON.stringify(updatedFormData),
      },
      include: { createdBy: true, assignedManager: true },
    });
  });

  await recordAuditLog({
    userId: params.actorId,
    action: "PERMIT_CLOSED",
    permitId: updated.id,
    details: { permitNo: updated.permitNo, engineerName: params.engineerName },
    ip: params.ip,
  });

  const safetyUsers = await prisma.user.findMany({
    where: { role: "SAFETY", isActive: true },
    select: { id: true, email: true },
  });

  await createInAppNotifications(
    [updated.createdById, updated.assignedManagerId, ...safetyUsers.map((s) => s.id)],
    updated.id,
    "CLOSED",
    `Permit ${updated.permitNo} has been closed out.`
  );

  const pdfData = await getPermitForPdf(updated.id);
  const pdfBuffer = pdfData ? await generatePermitPdf(pdfData) : null;

  const recipients = Array.from(
    new Set([
      updated.createdBy.email,
      updated.assignedManager.email,
      ...safetyUsers.map((s) => s.email),
    ])
  );

  await sendPermitTemplateEmail({
    template: "closed",
    to: recipients,
    permit: {
      permitId: updated.id,
      permitNo: updated.permitNo,
      workerName: updated.createdBy.name,
      areaOfWork: updated.areaOfWork,
      workTypes: parseWorkTypes(updated.workTypes),
      validFrom: updated.validFrom,
      validTo: updated.validTo,
    },
    attachments: pdfBuffer
      ? [
          {
            filename: `${updated.permitNo}-CLOSED.pdf`,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ]
      : undefined,
  });

  return { ok: true as const, permit: updated };
}

const CANCELLABLE_STATUSES = [
  "PENDING_MANAGER",
  "PENDING_SAFETY",
  "PENDING_HR",
  "APPROVED",
  "EXTENSION_PENDING",
];

export async function cancelPermitWorkflow(params: {
  permitId: string;
  actorId: string;
  actorRole: UserRole;
  actorName: string;
  reason: string;
  category?: string | null;
  password?: string;
  otpCode?: string;
  ip: string;
}) {
  if (params.actorRole !== "SAFETY" && params.actorRole !== "ADMIN") {
    return {
      ok: false as const,
      status: 403,
      error: "Only SAFETY and ADMIN roles can cancel a permit.",
    };
  }

  const permit = await prisma.permit.findUnique({
    where: { id: params.permitId },
    include: {
      createdBy: true,
      assignedManager: true,
    },
  });

  if (!permit) {
    return { ok: false as const, status: 404, error: "Permit not found." };
  }

  if (!CANCELLABLE_STATUSES.includes(permit.status)) {
    return {
      ok: false as const,
      status: 400,
      error: `Permit in status ${permit.status} cannot be cancelled.`,
    };
  }

  const sigCheck = await verifyDigitalSignature({
    userId: params.actorId,
    password: params.password,
    otpCode: params.otpCode,
  });
  if (!sigCheck.ok) {
    return {
      ok: false as const,
      status: 401,
      error: sigCheck.error ?? "Personal verification failed.",
    };
  }

  const now = new Date();
  const cleanReason = params.reason.trim();
  const cleanCategory = params.category?.trim() || null;

  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.permit.update({
      where: { id: permit.id },
      data: {
        status: "CANCELLED",
        cancelledById: params.actorId,
        cancelledAt: now,
        cancellationReason: cleanReason,
        cancellationCategory: cleanCategory,
        lastActionComment: cleanReason,
        ackReminderSentAt: null,
      },
      include: {
        createdBy: true,
        assignedManager: true,
        cancelledBy: { select: { id: true, name: true, role: true } },
      },
    });

    await tx.extension.updateMany({
      where: {
        permitId: permit.id,
        status: { in: ["PENDING_MANAGER", "PENDING_SAFETY"] },
      },
      data: { status: "REJECTED" },
    });

    // Create recipient acknowledgement rows for Worker (creator) and Assigned Manager
    await tx.permitCancellationAck.createMany({
      data: [
        {
          permitId: permit.id,
          userId: permit.createdById,
          recipientRole: "WORKER",
          status: "PENDING",
        },
        {
          permitId: permit.id,
          userId: permit.assignedManagerId,
          recipientRole: "MANAGER",
          status: "PENDING",
        },
      ],
    });

    await tx.auditLog.create({
      data: {
        userId: params.actorId,
        action: "PERMIT_CANCELLED",
        permitId: permit.id,
        details: JSON.stringify({
          permitNo: permit.permitNo,
          cancelledBy: params.actorName,
          cancelledAt: now.toISOString(),
          category: cleanCategory,
          reason: cleanReason,
        }),
        ip: params.ip,
      },
    });

    return p;
  });

  const [safetyUsers, adminUsers] = await Promise.all([
    prisma.user.findMany({
      where: { role: "SAFETY", isActive: true },
      select: { id: true, email: true },
    }),
    prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { id: true, email: true },
    }),
  ]);

  const stopWorkMessage = `STOP WORK: Permit ${updated.permitNo} was cancelled due to a safety issue. Reason: ${cleanReason}`;

  // In-app notifications: Worker, Assigned Manager, all Safety users, and Admin
  await createInAppNotifications(
    [
      updated.createdById,
      updated.assignedManagerId,
      ...safetyUsers.map((s) => s.id),
      ...adminUsers.map((a) => a.id),
    ],
    updated.id,
    "PERMIT_CANCELLED",
    stopWorkMessage
  );

  // Email ONLY to Assigned Manager, all Safety users, and Admin (NO email to worker)
  const emailRecipients = Array.from(
    new Set([
      updated.assignedManager.email,
      ...safetyUsers.map((s) => s.email),
      ...adminUsers.map((a) => a.email),
    ])
  );

  await sendCancellationEmail({
    to: emailRecipients,
    permitId: updated.id,
    permitNo: updated.permitNo,
    areaOfWork: updated.areaOfWork,
    workTypes: parseWorkTypes(updated.workTypes),
    cancelledByName: params.actorName,
    cancelledAt: now,
    reason: cleanReason,
    category: cleanCategory,
  });

  return { ok: true as const, permit: updated };
}

export async function acknowledgeCancellationWorkflow(params: {
  permitId: string;
  actorId: string;
  ip: string;
  userAgent?: string | null;
}) {
  const permit = await prisma.permit.findUnique({
    where: { id: params.permitId },
    select: { id: true, permitNo: true, status: true },
  });
  if (!permit) {
    return { ok: false as const, status: 404, error: "Permit not found." };
  }
  if (permit.status !== "CANCELLED") {
    return {
      ok: false as const,
      status: 400,
      error: "Only CANCELLED permits can be acknowledged.",
    };
  }

  const ackRecord = await prisma.permitCancellationAck.findUnique({
    where: {
      permitId_userId: {
        permitId: params.permitId,
        userId: params.actorId,
      },
    },
  });

  if (!ackRecord) {
    return {
      ok: false as const,
      status: 403,
      error: "Access denied. Only listed recipients (creating worker and assigned manager) can acknowledge.",
    };
  }

  if (ackRecord.status === "ACKNOWLEDGED") {
    return {
      ok: false as const,
      status: 409,
      error: "You have already acknowledged this cancellation.",
    };
  }

  const now = new Date();
  const device = params.userAgent?.slice(0, 200) || "Unknown device";

  const updatedAck = await prisma.$transaction(async (tx) => {
    const updated = await tx.permitCancellationAck.update({
      where: { id: ackRecord.id },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedAt: now,
        ackIp: params.ip,
        ackDevice: device,
      },
    });

    await tx.notification.updateMany({
      where: {
        permitId: params.permitId,
        userId: params.actorId,
        type: "PERMIT_CANCELLED",
        readAt: null,
      },
      data: { readAt: now },
    });

    await tx.auditLog.create({
      data: {
        userId: params.actorId,
        action: "CANCELLATION_ACKNOWLEDGED",
        permitId: params.permitId,
        details: JSON.stringify({
          permitNo: permit.permitNo,
          recipientRole: ackRecord.recipientRole,
          acknowledgedAt: now.toISOString(),
          device,
        }),
        ip: params.ip,
      },
    });

    return updated;
  });

  return { ok: true as const, acknowledgement: updatedAck };
}

export async function sendManualCancellationReminder(params: {
  permitId: string;
  actorId: string;
  actorRole: UserRole;
  ip: string;
}) {
  if (params.actorRole !== "SAFETY" && params.actorRole !== "ADMIN") {
    return { ok: false as const, status: 403, error: "Only SAFETY or ADMIN can send reminders." };
  }

  const permit = await prisma.permit.findUnique({
    where: { id: params.permitId },
    include: {
      createdBy: true,
      assignedManager: true,
      cancellationAcks: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
    },
  });
  if (!permit) {
    return { ok: false as const, status: 404, error: "Permit not found." };
  }
  if (permit.status !== "CANCELLED") {
    return { ok: false as const, status: 400, error: "Permit is not cancelled." };
  }

  const pendingAcks = permit.cancellationAcks.filter((a) => a.status === "PENDING");
  if (pendingAcks.length === 0) {
    return {
      ok: false as const,
      status: 400,
      error: "All recipients have already acknowledged this cancellation.",
    };
  }

  const safetyUsers = await prisma.user.findMany({
    where: { role: "SAFETY", isActive: true },
    select: { id: true, email: true },
  });

  const pendingNames = pendingAcks.map((a) => `${a.user.name} (${a.recipientRole})`).join(", ");
  const now = new Date();

  await prisma.permit.update({
    where: { id: permit.id },
    data: { ackReminderSentAt: now },
  });

  await sendCancellationAckReminderEmail({
    to: Array.from(new Set([permit.assignedManager.email, ...safetyUsers.map((s) => s.email)])),
    permitId: permit.id,
    permitNo: permit.permitNo,
    areaOfWork: permit.areaOfWork,
    workerName: pendingNames,
    cancelledAt: permit.cancelledAt ?? now,
    reason: permit.cancellationReason ?? "Safety stop",
  });

  await recordAuditLog({
    userId: params.actorId,
    action: "CANCELLATION_ACK_MANUAL_REMINDER",
    permitId: permit.id,
    details: { permitNo: permit.permitNo, pendingRecipients: pendingNames },
    ip: params.ip,
  });

  return { ok: true as const, pendingCount: pendingAcks.length };
}
