import nodemailer from "nodemailer";
import { prisma } from "./prisma";
import { formatIST } from "./timezone";
import { WORK_TYPES } from "./permit-config";

export interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
}

export type EmailRecipientInput =
  | string
  | null
  | undefined
  | Array<string | null | undefined>;

export function filterValidEmails(input: EmailRecipientInput): string[] {
  const list = Array.isArray(input) ? input : [input];
  return Array.from(
    new Set(
      list
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter((item) => item.length > 0 && item.includes("@"))
    )
  );
}

export interface SendMailInput {
  to: EmailRecipientInput;
  subject: string;
  text: string;
  html: string;
  attachments?: EmailAttachment[];
  highPriority?: boolean;
}

function getAppBaseUrl(): string {
  if (process.env.APP_BASE_URL && process.env.APP_BASE_URL.trim().length > 0) {
    return process.env.APP_BASE_URL.trim().replace(/\/$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  }
  return "http://localhost:3000";
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatWorkTypesLabels(workTypes: string[]): string {
  return workTypes
    .map((key) => WORK_TYPES.find((w) => w.key === key)?.label ?? key)
    .join(", ");
}

export async function sendMail(input: SendMailInput): Promise<void> {
  const recipients = filterValidEmails(input.to);
  if (recipients.length === 0) return;

  const toHeader = recipients.join(", ");
  const smtpHost = process.env.SMTP_HOST?.trim();
  const mailFrom =
    process.env.MAIL_FROM ||
    (process.env.SMTP_USER
      ? `Digital Safe Work Permit <${process.env.SMTP_USER}>`
      : "Digital Safe Work Permit");
  const attachmentNames = input.attachments?.map((a) => a.filename).join(", ") || null;

  if (!smtpHost) {
    console.log(
      `[DEV OUTBOX EMAIL] To: ${toHeader} | Subject: ${input.subject}${
        attachmentNames ? ` | Attachments: ${attachmentNames}` : ""
      }\n${input.text}\n---`
    );
    await prisma.outboxEmail.create({
      data: {
        to: toHeader,
        subject: input.subject,
        textBody: input.text,
        htmlBody: input.html,
        status: "DEV_OUTBOX",
        hasAttachment: Boolean(input.attachments?.length),
        attachmentNames,
      },
    });
    return;
  }

  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure,
      auth:
        process.env.SMTP_USER && process.env.SMTP_PASS
          ? {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            }
          : undefined,
    });

    await transporter.sendMail({
      from: mailFrom,
      to: toHeader,
      subject: input.subject,
      text: input.text,
      html: input.html,
      ...(input.highPriority
        ? {
            priority: "high" as const,
            headers: {
              "X-Priority": "1",
              Importance: "high",
            },
          }
        : {}),
      attachments: input.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });

    await prisma.outboxEmail.create({
      data: {
        to: toHeader,
        subject: input.subject,
        textBody: input.text,
        htmlBody: input.html,
        status: "SENT",
        hasAttachment: Boolean(input.attachments?.length),
        attachmentNames,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[EMAIL SEND ERROR]", message);
    await prisma.outboxEmail.create({
      data: {
        to: toHeader,
        subject: input.subject,
        textBody: input.text,
        htmlBody: input.html,
        status: "FAILED",
        error: message,
        hasAttachment: Boolean(input.attachments?.length),
        attachmentNames,
      },
    });
  }
}

export interface PermitEmailSummary {
  permitId: string;
  permitNo: string;
  workerName: string;
  areaOfWork: string;
  workTypes: string[];
  validFrom: Date | string;
  validTo: Date | string;
}

function buildPermitEmailLayout(params: {
  title: string;
  lead: string;
  permit: PermitEmailSummary;
  extraNote?: string;
  ctaLabel: string;
  ctaPath: string;
}) {
  const baseUrl = getAppBaseUrl();
  const actionUrl = `${baseUrl}${params.ctaPath}`;
  const workTypesText = formatWorkTypesLabels(params.permit.workTypes);
  const validWindow = `${formatIST(params.permit.validFrom)} to ${formatIST(params.permit.validTo)}`;

  const text = [
    `HL Mando / Anand - Digital Safe Work Permit System`,
    ``,
    params.title,
    params.lead,
    ``,
    `Permit No: ${params.permit.permitNo}`,
    `Worker: ${params.permit.workerName}`,
    `Area of Work: ${params.permit.areaOfWork}`,
    `Work Types: ${workTypesText}`,
    `Validity: ${validWindow}`,
    params.extraNote ? `Note: ${params.extraNote}` : "",
    ``,
    `${params.ctaLabel}: ${actionUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden;">
    <div style="background: #0f172a; color: #ffffff; padding: 16px 20px;">
      <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #94a3b8;">HL Mando &bull; Contractor: Anand</div>
      <div style="font-size: 18px; font-weight: bold; margin-top: 4px;">Digital Safe Work Permit System</div>
    </div>
    <div style="padding: 20px; color: #1e293b;">
      <h2 style="margin: 0 0 10px 0; font-size: 17px; color: #0f172a;">${escapeHtml(params.title)}</h2>
      <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.5;">${escapeHtml(params.lead)}</p>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px;">
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold; width: 35%;">Permit Number</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.permit.permitNo)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Worker</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.permit.workerName)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Area of Work</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.permit.areaOfWork)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Work Types</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(workTypesText)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Validity</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(validWindow)}</td></tr>
      </table>
      ${
        params.extraNote
          ? `<div style="padding: 10px 12px; background: #fffbeb; border-left: 4px solid #f59e0b; margin-bottom: 16px; font-size: 13px;"><strong>Details:</strong> ${escapeHtml(params.extraNote)}</div>`
          : ""
      }
      <a href="${escapeHtml(actionUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 18px; border-radius: 6px; font-size: 14px;">${escapeHtml(params.ctaLabel)}</a>
      <p style="margin-top: 16px; font-size: 12px; color: #64748b;">Login is required to review or act on this permit. You cannot approve from an email link alone.</p>
    </div>
  </div>`;

  return { text, html };
}

export async function sendPermitTemplateEmail(params: {
  template:
    | "submitted-to-manager"
    | "submitted-to-safety"
    | "submitted-confirmation-to-worker"
    | "manager-approved-to-safety"
    | "manager-approved-to-worker"
    | "final-approved"
    | "closed"
    | "rejected"
    | "sent-back"
    | "expiry-reminder"
    | "manager-reminder"
    | "reassigned";
  to: EmailRecipientInput;
  permit: PermitEmailSummary;
  managerName?: string;
  actorName?: string;
  comment?: string;
  ctaPath?: string;
  attachments?: EmailAttachment[];
}) {
  const p = params.permit;
  const path = params.ctaPath ?? `/permits/${p.permitId}`;

  let subject = `[SWP] ${p.permitNo}`;
  let title = "";
  let lead = "";
  let ctaLabel = "Open Permit";
  const extraNote = params.comment;

  switch (params.template) {
    case "submitted-to-manager":
      subject = `Action needed: permit ${p.permitNo} waiting for your approval`;
      title = "Action Needed: Permit Waiting for Manager Approval";
      lead = `${p.workerName} submitted Safe Work Permit ${p.permitNo} for your review and approval.`;
      ctaLabel = "Review & Approve Permit";
      break;
    case "submitted-to-safety":
      subject = `FYI: permit ${p.permitNo} submitted, waiting for manager ${params.managerName ?? ""}`;
      title = "FYI: New Permit Submitted (Awaiting Manager)";
      lead = `Permit ${p.permitNo} was submitted by ${p.workerName} and is currently awaiting approval from manager ${params.managerName ?? "assigned manager"} (read-only for Safety until manager approves).`;
      ctaLabel = "View Permit (Read-Only)";
      break;
    case "submitted-confirmation-to-worker":
      subject = `Submitted: permit ${p.permitNo} waiting for ${params.managerName ?? "Manager"}`;
      title = "Permit Submitted Successfully";
      lead = `Your Safe Work Permit ${p.permitNo} has been submitted and is waiting for approval from ${params.managerName ?? "your assigned manager"}.`;
      ctaLabel = "Track Permit Status";
      break;
    case "manager-approved-to-safety":
      subject = `Ready for your approval: permit ${p.permitNo}`;
      title = "Action Needed: Ready for Safety (ESH) Approval";
      lead = `Manager ${params.managerName ?? ""} approved permit ${p.permitNo}. It is now ready for final ESH safety review and approval.`;
      ctaLabel = "Review for Safety Approval";
      break;
    case "manager-approved-to-worker":
      subject = `Update: permit ${p.permitNo} approved by manager`;
      title = "Manager Approved Your Permit";
      lead = `Your permit ${p.permitNo} has been approved by ${params.managerName ?? "Manager"} and forwarded to Safety (ESH) for final approval.`;
      ctaLabel = "View Permit";
      break;
    case "final-approved":
      subject = `APPROVED (ACTIVE): Safe Work Permit ${p.permitNo}`;
      title = "Permit Approved & Active";
      lead = `Safe Work Permit ${p.permitNo} has received final approval and is now ACTIVE. The signed PDF copy is attached.`;
      ctaLabel = "View Active Permit";
      break;
    case "closed":
      subject = `CLOSED: Safe Work Permit ${p.permitNo}`;
      title = "Permit Closed Out";
      lead = `Safe Work Permit ${p.permitNo} has been closed out after work completion. The final signed PDF record is attached.`;
      ctaLabel = "View Closed Permit";
      break;
    case "rejected":
      subject = `REJECTED: Safe Work Permit ${p.permitNo}`;
      title = "Permit Rejected";
      lead = `Safe Work Permit ${p.permitNo} was rejected by ${params.actorName ?? "reviewer"}.`;
      ctaLabel = "View Rejection Details";
      break;
    case "sent-back":
      subject = `Action needed: permit ${p.permitNo} sent back for correction`;
      title = "Permit Sent Back for Correction";
      lead = `Safe Work Permit ${p.permitNo} was sent back by ${params.actorName ?? "reviewer"}. Please review the comments, edit, and resubmit.`;
      ctaLabel = "Edit & Resubmit Permit";
      break;
    case "expiry-reminder":
      subject = `Expiry Reminder: permit ${p.permitNo} expires in ~30 minutes`;
      title = "Permit Validity Expiring Soon";
      lead = `Active Safe Work Permit ${p.permitNo} is approaching its validity end time. Please close out the permit or request an extension before it expires.`;
      ctaLabel = "Open Permit";
      break;
    case "manager-reminder":
      subject = `Reminder: permit ${p.permitNo} still awaiting manager approval`;
      title = "Pending Manager Approval Reminder";
      lead = `Safe Work Permit ${p.permitNo} is still waiting for approval from ${params.managerName ?? "assigned manager"}.`;
      ctaLabel = "Open Permit";
      break;
    case "reassigned":
      subject = `Reassigned: permit ${p.permitNo} assigned to ${params.managerName ?? "new manager"}`;
      title = "Permit Manager Reassigned";
      lead = `Safe Work Permit ${p.permitNo} has been reassigned to ${params.managerName ?? "another manager"} by Admin.`;
      ctaLabel = "Open Permit";
      break;
  }

  const { text, html } = buildPermitEmailLayout({
    title,
    lead,
    permit: p,
    extraNote,
    ctaLabel,
    ctaPath: path,
  });

  await sendMail({
    to: params.to,
    subject,
    text,
    html,
    attachments: params.attachments,
  });
}

export async function sendOtpEmail(params: {
  to: string;
  name: string;
  code: string;
  purposeLabel: string;
}) {
  const text = `Hello ${params.name},\n\nYour 6-digit verification OTP for ${params.purposeLabel} is: ${params.code}\n\nThis code expires in 10 minutes. Do not share it with anyone.\n\nHL Mando / Anand Digital Safe Work Permit System`;
  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; padding: 20px;">
    <h2 style="margin-top: 0; color: #0f172a;">Verification Code (OTP)</h2>
    <p>Hello ${escapeHtml(params.name)},</p>
    <p>Use the 6-digit code below for <strong>${escapeHtml(params.purposeLabel)}</strong>:</p>
    <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 14px; background: #f1f5f9; border-radius: 6px; text-align: center; color: #0f172a;">
      ${escapeHtml(params.code)}
    </div>
    <p style="font-size: 13px; color: #64748b; margin-top: 14px;">Expires in 10 minutes. If you did not request this code, please contact Admin.</p>
  </div>`;

  await sendMail({
    to: params.to,
    subject: `Your Safe Work Permit OTP: ${params.code}`,
    text,
    html,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  resetToken: string;
  baseUrl?: string;
}) {
  const baseUrl = (params.baseUrl || getAppBaseUrl()).replace(/\/$/, "");
  const resetUrl = `${baseUrl}/reset-password?email=${encodeURIComponent(params.to)}&token=${encodeURIComponent(params.resetToken)}`;
  const text = `Hello ${params.name},\n\nReset your Digital Safe Work Permit password using the link below (expires in 30 minutes):\n${resetUrl}\n\nIf you did not request this, ignore this email.`;
  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; padding: 20px;">
    <h2 style="margin-top: 0; color: #0f172a;">Password Reset Request</h2>
    <p>Hello ${escapeHtml(params.name)},</p>
    <p>Click the button below to reset your password. This link expires in <strong>30 minutes</strong>.</p>
    <a href="${escapeHtml(resetUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 18px; border-radius: 6px;">Reset Password</a>
    <p style="font-size: 12px; color: #64748b; margin-top: 14px;">Or copy this link: ${escapeHtml(resetUrl)}</p>
  </div>`;

  await sendMail({
    to: params.to,
    subject: "Password Reset - Digital Safe Work Permit",
    text,
    html,
  });
}

export async function sendCancellationEmail(params: {
  to: EmailRecipientInput;
  permitId: string;
  permitNo: string;
  areaOfWork: string;
  workTypes: string[];
  cancelledByName: string;
  cancelledAt: Date;
  reason: string;
  category?: string | null;
}) {
  const baseUrl = getAppBaseUrl();
  const actionUrl = `${baseUrl}/permits/${params.permitId}`;
  const workTypesText = formatWorkTypesLabels(params.workTypes);
  const cancelledTime = formatIST(params.cancelledAt);

  const subject = `STOP WORK: Permit ${params.permitNo} cancelled due to a safety issue`;
  const text = [
    `STOP WORK IMMEDIATELY AND DO NOT RESUME UNDER THIS PERMIT.`,
    ``,
    `Permit No: ${params.permitNo}`,
    `Area of Work: ${params.areaOfWork}`,
    `Work Types: ${workTypesText}`,
    `Cancelled By: ${params.cancelledByName}`,
    `Cancelled At: ${cancelledTime}`,
    params.category ? `Category: ${params.category}` : "",
    `Reason: ${params.reason}`,
    ``,
    `Stop work immediately and do not resume under this permit.`,
    `Open Permit & Acknowledge: ${actionUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 2px solid #dc2626; border-radius: 8px; overflow: hidden;">
    <div style="background: #b91c1c; color: #ffffff; padding: 16px 20px;">
      <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; font-weight: bold;">HL Mando &bull; Anand &bull; HIGH PRIORITY SAFETY STOP</div>
      <div style="font-size: 18px; font-weight: bold; margin-top: 4px;">STOP WORK: Permit ${escapeHtml(params.permitNo)} Cancelled</div>
    </div>
    <div style="padding: 20px; color: #1e293b;">
      <p style="margin: 0 0 14px 0; padding: 12px; background: #fef2f2; border-left: 4px solid #dc2626; font-weight: bold; color: #991b1b;">
        Stop work immediately and do not resume under this permit.
      </p>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px;">
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold; width: 35%;">Permit Number</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.permitNo)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Area of Work</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.areaOfWork)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Work Types</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(workTypesText)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Cancelled By</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.cancelledByName)}</td></tr>
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Cancelled At</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(cancelledTime)}</td></tr>
        ${params.category ? `<tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Category</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.category)}</td></tr>` : ""}
        <tr><td style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: bold;">Reason</td><td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.reason)}</td></tr>
      </table>
      <a href="${escapeHtml(actionUrl)}" style="display: inline-block; background: #b91c1c; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 18px; border-radius: 6px; font-size: 14px;">Open Permit &amp; Acknowledge</a>
    </div>
  </div>`;

  await sendMail({
    to: params.to,
    subject,
    text,
    html,
    highPriority: true,
  });
}

export async function sendCancellationAckReminderEmail(params: {
  to: EmailRecipientInput;
  permitId: string;
  permitNo: string;
  areaOfWork: string;
  workerName: string;
  cancelledAt: Date;
  reason: string;
}) {
  const baseUrl = getAppBaseUrl();
  const actionUrl = `${baseUrl}/permits/${params.permitId}`;
  const subject = `REMINDER: Worker ${params.workerName} has not confirmed stop work for cancelled permit ${params.permitNo}`;
  const text = [
    `ACKNOWLEDGEMENT OVERDUE FOR CANCELLED PERMIT`,
    ``,
    `Permit No: ${params.permitNo}`,
    `Area of Work: ${params.areaOfWork}`,
    `Worker Pending Confirmation: ${params.workerName}`,
    `Cancelled At: ${formatIST(params.cancelledAt)}`,
    `Cancellation Reason: ${params.reason}`,
    ``,
    `Please follow up immediately to ensure work has stopped and the worker confirms on the portal.`,
    `View Permit Acknowledgements: ${actionUrl}`,
  ].join("\n");

  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 2px solid #dc2626; border-radius: 8px; overflow: hidden;">
    <div style="background: #991b1b; color: #ffffff; padding: 14px 20px;">
      <div style="font-size: 16px; font-weight: bold;">Acknowledgement Reminder: ${escapeHtml(params.permitNo)}</div>
    </div>
    <div style="padding: 18px; color: #1e293b; font-size: 14px;">
      <p><strong>${escapeHtml(params.workerName)}</strong> has not confirmed stop work for cancelled permit <strong>${escapeHtml(params.permitNo)}</strong> (Area: ${escapeHtml(params.areaOfWork)}).</p>
      <p><strong>Cancelled At:</strong> ${escapeHtml(formatIST(params.cancelledAt))}<br/><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>
      <a href="${escapeHtml(actionUrl)}" style="display: inline-block; background: #991b1b; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 16px; border-radius: 6px;">View Acknowledgements</a>
    </div>
  </div>`;

  await sendMail({
    to: params.to,
    subject,
    text,
    html,
    highPriority: true,
  });
}
