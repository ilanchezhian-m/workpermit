import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import {
  ELECTRICAL_CONTROLS,
  EXCAVATION_CONTROLS,
  EXCAVATION_HAZARDS,
  HAND_GLOVE_OPTIONS,
  HEIGHT_CONTROLS,
  HEIGHT_HAZARDS,
  HOT_WORK_CONTROLS,
  PERMIT_CONFIG,
  PPE_ITEMS,
  WORK_TYPES,
} from "./permit-config";
import { formatIST } from "./timezone";
import type { PermitFormData } from "./validation";

export interface PermitForPdf {
  permitNo: string;
  status: string;
  areaOfWork: string;
  validFrom: Date;
  validTo: Date;
  submittedAt: Date | null;
  managerApprovedAt: Date | null;
  safetyApprovedAt: Date | null;
  hrApprovedAt: Date | null;
  closedAt: Date | null;
  cancelledAt?: Date | null;
  cancelledBy?: { name: string; email: string | null } | null;
  cancellationReason?: string | null;
  cancellationCategory?: string | null;
  workTypes: string[];
  formData: PermitFormData;
  createdBy: { name: string; email: string | null };
  assignedManager: { name: string; email: string | null };
  persons: Array<{ name: string; age: number; signature: string }>;
  approvals: Array<{
    stage: string;
    action: string;
    signedAt: Date;
    comment: string | null;
    user: { name: string; role: string };
  }>;
  cancellationAcks?: Array<{
    recipientRole: string;
    status: string;
    acknowledgedAt: Date | null;
    ackIp: string | null;
    user: { name: string; email: string | null; role: string };
  }>;
}

function getVerifyUrl(permitNo: string): string {
  const rawBase =
    process.env.APP_BASE_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");
  const baseUrl = rawBase.replace(/\/$/, "");
  return `${baseUrl}/verify/${encodeURIComponent(permitNo)}`;
}

async function tryEmbedSignatureImage(pdfDoc: PDFDocument, dataUrl: string) {
  if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) return null;
  try {
    const base64 = dataUrl.split(",")[1];
    const bytes = Buffer.from(base64, "base64");
    return await pdfDoc.embedPng(bytes);
  } catch {
    return null;
  }
}

export async function generatePermitPdf(permit: PermitForPdf): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 width
  const pageHeight = 841.89; // A4 height
  const margin = 28;
  const contentWidth = pageWidth - margin * 2;

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 20) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 8.5,
    f: PDFFont = font,
    color = rgb(0.08, 0.1, 0.14)
  ) => {
    page.drawText(text.slice(0, 140), { x, y: yPos, size, font: f, color });
  };

  const drawBox = (x: number, yTop: number, w: number, h: number, fill?: [number, number, number]) => {
    page.drawRectangle({
      x,
      y: yTop - h,
      width: w,
      height: h,
      borderColor: rgb(0.25, 0.3, 0.38),
      borderWidth: 0.7,
      color: fill ? rgb(fill[0], fill[1], fill[2]) : undefined,
    });
  };

  // QR Code generation
  const verifyUrl = getVerifyUrl(permit.permitNo);
  const qrBuffer = await QRCode.toBuffer(verifyUrl, {
    type: "png",
    width: 140,
    margin: 1,
  });
  const qrImage = await pdfDoc.embedPng(qrBuffer);

  // Header Banner (HL Mando | SAFE WORK PERMIT | ANAND + QR)
  const headerH = 56;
  drawBox(margin, y, contentWidth, headerH, [0.96, 0.97, 0.99]);
  drawText("HL Mando", margin + 10, y - 22, 13, bold, rgb(0.05, 0.2, 0.45));
  drawText("HL Mando Automotive India", margin + 10, y - 35, 7, font, rgb(0.35, 0.4, 0.48));

  drawText("SAFE WORK PERMIT", margin + 185, y - 22, 14, bold, rgb(0.05, 0.08, 0.15));
  drawText(`Permit No: ${permit.permitNo}  |  Status: ${permit.status}`, margin + 150, y - 37, 8.5, bold);
  drawText(`Contractor: ${permit.formData.contractorName || "Anand"}`, margin + 195, y - 48, 8, font);

  drawText("ANAND", margin + 408, y - 22, 12, bold, rgb(0.05, 0.3, 0.5));
  page.drawImage(qrImage, {
    x: margin + contentWidth - 52,
    y: y - 53,
    width: 48,
    height: 48,
  });
  y -= headerH + 6;

  // Section A: General Info Grid
  const infoH = 74;
  drawBox(margin, y, contentWidth, infoH);
  const col1 = margin + 6;
  const col2 = margin + 195;
  const col3 = margin + 390;

  drawText(`Emergency Contact: ${permit.formData.emergencyContactNo || "-"}`, col1, y - 13, 8);
  drawText(`Main Gate: ${permit.formData.mainGate || "-"}`, col1, y - 25, 8);
  drawText(`Supervisor Mobile: ${permit.formData.supervisorMobileNo || "-"}`, col1, y - 37, 8);
  drawText(`Contractor Name: ${permit.formData.contractorName || "Anand"}`, col1, y - 49, 8);
  drawText(`Persons Covered: ${permit.formData.numberOfPersonsCovered}`, col1, y - 61, 8);

  drawText(`Area of Work: ${permit.areaOfWork}`, col2, y - 13, 8, bold);
  drawText(`Mando Concerned: ${permit.formData.mandoConcernedPerson || "-"}`, col2, y - 25, 8);
  drawText(`Contractor's Person: ${permit.formData.contractorsPerson || "-"}`, col2, y - 37, 8);
  drawText(`Contact Mobile: ${permit.formData.contactNumberMobile || "-"}`, col2, y - 49, 8);
  drawText(`Mando Supervisor: ${permit.formData.mandoSupervisorName || "-"}`, col2, y - 61, 8);

  drawText("Permit Issue:", col3, y - 13, 8, bold);
  drawText(formatIST(permit.submittedAt), col3, y - 24, 7.5);
  drawText("Validity Window:", col3, y - 38, 8, bold);
  drawText(`From: ${formatIST(permit.validFrom)}`, col3, y - 49, 7.2);
  drawText(`To: ${formatIST(permit.validTo)}`, col3, y - 60, 7.2);
  y -= infoH + 6;

  // Section B: Work Types
  const wtH = 34;
  drawBox(margin, y, contentWidth, wtH, [0.97, 0.98, 1]);
  drawText("Work Involves:", margin + 6, y - 12, 8.5, bold);
  let wx = margin + 6;
  let wy = y - 24;
  for (const wt of WORK_TYPES) {
    const checked = permit.workTypes.includes(wt.key);
    const label = `${checked ? "[X]" : "[ ]"} ${wt.label}${
      wt.key === "OTHER" && permit.formData.otherWorkTypeText
        ? `: ${permit.formData.otherWorkTypeText}`
        : ""
    }`;
    if (wx + 120 > margin + contentWidth) {
      wx = margin + 6;
      wy -= 10;
    }
    drawText(label, wx, wy, 7.8, checked ? bold : font);
    wx += Math.max(88, label.length * 4.5);
  }
  y -= wtH + 6;

  const drawChecklistGrid = (title: string, groups: Array<{ heading: string; items: readonly string[]; selected: string[]; other?: string }>) => {
    const maxRows = Math.max(...groups.map((g) => Math.ceil((g.items.length + (g.other ? 1 : 0)) / 2)), 1);
    const boxH = 24 + maxRows * 12 + (groups.length > 1 ? 14 : 0);
    ensureSpace(boxH + 8);
    drawBox(margin, y, contentWidth, boxH);
    drawText(title, margin + 6, y - 12, 8.5, bold);
    let cy = y - 24;
    for (const g of groups) {
      drawText(g.heading, margin + 6, cy, 7.8, bold);
      cy -= 11;
      for (let i = 0; i < g.items.length; i += 2) {
        const left = g.items[i];
        const right = g.items[i + 1];
        drawText(`${g.selected.includes(left) ? "[X]" : "[ ]"} ${left}`, margin + 10, cy, 7.6);
        if (right) {
          drawText(`${g.selected.includes(right) ? "[X]" : "[ ]"} ${right}`, margin + 275, cy, 7.6);
        }
        cy -= 11;
      }
      if (g.other) {
        drawText(`Other: ${g.other}`, margin + 10, cy, 7.6);
        cy -= 11;
      }
    }
    y -= Math.max(boxH, y - cy + 4) + 5;
  };

  if (permit.workTypes.includes("WORKING_AT_HEIGHT")) {
    drawChecklistGrid(
      `WORKING AT HEIGHT (Approx Height: ${permit.formData.workingAtHeight.approxHeightMeters || "-"} meters)`,
      [
        {
          heading: "HAZARDS:",
          items: HEIGHT_HAZARDS,
          selected: permit.formData.workingAtHeight.hazards,
          other: permit.formData.workingAtHeight.otherHazard,
        },
        {
          heading: "CONTROLS:",
          items: HEIGHT_CONTROLS,
          selected: permit.formData.workingAtHeight.controls,
          other: permit.formData.workingAtHeight.otherControl,
        },
      ]
    );
  }

  if (permit.workTypes.includes("EXCAVATION_WORK")) {
    drawChecklistGrid(
      `EXCAVATION WORK (Approx Depth: ${permit.formData.excavationWork.approxDepthMeters || "-"} meters)`,
      [
        {
          heading: "HAZARDS:",
          items: EXCAVATION_HAZARDS,
          selected: permit.formData.excavationWork.hazards,
          other: permit.formData.excavationWork.otherHazard,
        },
        {
          heading: "CONTROLS:",
          items: EXCAVATION_CONTROLS,
          selected: permit.formData.excavationWork.controls,
        },
      ]
    );
  }

  if (permit.workTypes.includes("ELECTRICAL_WORK")) {
    drawChecklistGrid("ELECTRICAL WORK CONTROLS", [
      {
        heading: `Checklist confirmed by: ${
          permit.formData.electricalWork.maintenanceChecklistConfirmedBy || "Pending"
        }`,
        items: ELECTRICAL_CONTROLS,
        selected: permit.formData.electricalWork.controls,
        other: permit.formData.electricalWork.eshVerifiedNote
          ? `ESH Note: ${permit.formData.electricalWork.eshVerifiedNote}`
          : undefined,
      },
    ]);
  }

  if (permit.workTypes.includes("HOT_WORK")) {
    drawChecklistGrid("HOT WORK (Welding, Gas cutting, Grinding, Spark generating work)", [
      {
        heading: "CONTROLS:",
        items: HOT_WORK_CONTROLS,
        selected: permit.formData.hotWork.controls,
      },
    ]);
  }

  // PPE Section
  drawChecklistGrid("PPE TO BE USED DURING WORK", [
    {
      heading: "Required PPE:",
      items: PPE_ITEMS,
      selected: permit.formData.ppe.items,
      other:
        permit.formData.ppe.handGlovesTypes.length > 0 || permit.formData.ppe.handGlovesOther
          ? `Hand Gloves: ${permit.formData.ppe.handGlovesTypes.join(", ")}${
              permit.formData.ppe.handGlovesOther ? ` (${permit.formData.ppe.handGlovesOther})` : ""
            }`
          : undefined,
    },
  ]);

  // Note on hand glove options if none selected
  void HAND_GLOVE_OPTIONS;

  // Persons Allowed for Work
  const personsH = 26 + Math.max(permit.persons.length, 1) * 14;
  ensureSpace(personsH + 8);
  drawBox(margin, y, contentWidth, personsH);
  drawText("PERSONS ALLOWED FOR WORK", margin + 6, y - 12, 8.5, bold);
  drawText("Name", margin + 10, y - 24, 7.8, bold);
  drawText("Age", margin + 240, y - 24, 7.8, bold);
  drawText("Signature", margin + 310, y - 24, 7.8, bold);
  let py = y - 37;
  for (const person of permit.persons) {
    drawText(person.name, margin + 10, py, 7.8);
    drawText(String(person.age), margin + 240, py, 7.8);
    const sigImg = await tryEmbedSignatureImage(pdfDoc, person.signature);
    if (sigImg) {
      page.drawImage(sigImg, { x: margin + 310, y: py - 3, width: 55, height: 12 });
    } else {
      drawText(person.signature, margin + 310, py, 7.8);
    }
    py -= 14;
  }
  y -= personsH + 6;

  // Contractor Declaration & After Work Completion side-by-side
  const declH = 74;
  ensureSpace(declH + 8);
  const halfW = contentWidth / 2 - 3;
  drawBox(margin, y, halfW, declH);
  drawText("Contractor's Declaration:", margin + 6, y - 12, 8.2, bold);
  drawText("I have understood all instructions & procedures", margin + 6, y - 23, 7.4);
  drawText("to be followed during work.", margin + 6, y - 32, 7.4);
  drawText(`Name: ${permit.formData.contractorDeclaration.name || "-"}`, margin + 6, y - 46, 7.8);
  const declSigImg = await tryEmbedSignatureImage(
    pdfDoc,
    permit.formData.contractorDeclaration.signature
  );
  if (declSigImg) {
    drawText("Sign:", margin + 6, y - 58, 7.8);
    page.drawImage(declSigImg, { x: margin + 34, y: y - 66, width: 70, height: 16 });
  } else {
    drawText(`Sign: ${permit.formData.contractorDeclaration.signature || "-"}`, margin + 6, y - 58, 7.8);
  }
  drawText(`Accepted: ${formatIST(permit.formData.contractorDeclaration.timestamp)}`, margin + 6, y - 69, 6.8);

  const rightX = margin + halfW + 6;
  drawBox(rightX, y, halfW, declH);
  drawText("After Work Completion:", rightX + 6, y - 12, 8.2, bold);
  drawText("Permit cancelled & equipment/system ready for use.", rightX + 6, y - 23, 7.3);
  const awc = permit.formData.afterWorkCompletion;
  if (awc?.cancelledAndReady) {
    drawText(`Engineer: ${awc.engineerName}`, rightX + 6, y - 38, 7.8);
    const awcImg = await tryEmbedSignatureImage(pdfDoc, awc.signature);
    if (awcImg) {
      drawText("Sign:", rightX + 6, y - 50, 7.8);
      page.drawImage(awcImg, { x: rightX + 34, y: y - 58, width: 70, height: 16 });
    } else {
      drawText(`Sign: ${awc.signature}`, rightX + 6, y - 50, 7.8);
    }
    drawText(`Closed: ${formatIST(permit.closedAt || awc.completedAt)}`, rightX + 6, y - 66, 7.2);
  } else {
    drawText("Status: Pending completion close-out", rightX + 6, y - 42, 7.6);
  }
  y -= declH + 6;

  // Approval Signatures Box (Section J)
  const boxCount = PERMIT_CONFIG.enableHrApproval ? 3 : 2;
  const sigBoxH = 58;
  ensureSpace(sigBoxH + 22);
  const boxW = contentWidth / boxCount;

  const managerApproval = permit.approvals.find(
    (a) => a.stage === "MANAGER" && a.action === "APPROVE"
  );
  const safetyApproval = permit.approvals.find(
    (a) => a.stage === "SAFETY" && a.action === "APPROVE"
  );
  const hrApproval = permit.approvals.find((a) => a.stage === "HR" && a.action === "APPROVE");

  drawBox(margin, y, boxW, sigBoxH, [0.97, 0.99, 0.97]);
  drawText("Concerned Work In-Charge / HOD (Manager)", margin + 6, y - 12, 7.8, bold);
  drawText(
    managerApproval ? `Signed by: ${managerApproval.user.name}` : `Assigned: ${permit.assignedManager.name}`,
    margin + 6,
    y - 26,
    7.6
  );
  drawText(
    managerApproval ? `At: ${formatIST(managerApproval.signedAt)}` : "Status: Pending",
    margin + 6,
    y - 38,
    7.3
  );
  if (managerApproval?.comment) {
    drawText(`Note: ${managerApproval.comment}`, margin + 6, y - 50, 7);
  }

  drawBox(margin + boxW, y, boxW, sigBoxH, [0.97, 0.99, 0.97]);
  drawText("Environment and Safety (ESH)", margin + boxW + 6, y - 12, 7.8, bold);
  drawText(
    safetyApproval ? `Signed by: ${safetyApproval.user.name}` : "Status: Pending ESH Review",
    margin + boxW + 6,
    y - 26,
    7.6
  );
  drawText(
    safetyApproval ? `At: ${formatIST(safetyApproval.signedAt)}` : "",
    margin + boxW + 6,
    y - 38,
    7.3
  );
  if (safetyApproval?.comment) {
    drawText(`Note: ${safetyApproval.comment}`, margin + boxW + 6, y - 50, 7);
  }

  if (PERMIT_CONFIG.enableHrApproval) {
    drawBox(margin + boxW * 2, y, boxW, sigBoxH, [0.97, 0.99, 0.97]);
    drawText("HR & Admin (Optional)", margin + boxW * 2 + 6, y - 12, 7.8, bold);
    drawText(
      hrApproval ? `Signed by: ${hrApproval.user.name}` : "Status: Pending HR",
      margin + boxW * 2 + 6,
      y - 26,
      7.6
    );
    drawText(
      hrApproval ? `At: ${formatIST(hrApproval.signedAt)}` : "",
      margin + boxW * 2 + 6,
      y - 38,
      7.3
    );
  }

  y -= sigBoxH + 10;

  // Cancelled Permit Safety Stop & Acknowledgements Table
  if (permit.status === "CANCELLED") {
    const ackRows = permit.cancellationAcks ?? [];
    const cancelBoxH = 54 + Math.max(ackRows.length, 1) * 14;
    ensureSpace(cancelBoxH + 16);
    drawBox(margin, y, contentWidth, cancelBoxH, [1, 0.94, 0.94]);
    drawText(
      "SAFETY CANCELLATION (STOP WORK IMMEDIATELY)",
      margin + 6,
      y - 13,
      9,
      bold,
      rgb(0.7, 0.08, 0.08)
    );
    drawText(
      `Cancelled By: ${permit.cancelledBy?.name ?? "-"} | At: ${formatIST(permit.cancelledAt)}${
        permit.cancellationCategory ? ` | Category: ${permit.cancellationCategory}` : ""
      }`,
      margin + 6,
      y - 25,
      7.6
    );
    drawText(
      `Reason: ${permit.cancellationReason ?? "-"}`,
      margin + 6,
      y - 36,
      7.8,
      bold
    );
    drawText("Cancellation Acknowledgements:", margin + 6, y - 49, 7.8, bold);
    let ay = y - 61;
    if (ackRows.length === 0) {
      drawText("No recipient records.", margin + 10, ay, 7.5);
    } else {
      for (const ack of ackRows) {
        const line = `${ack.recipientRole}: ${ack.user.name} — ${ack.status}${
          ack.acknowledgedAt
            ? ` at ${formatIST(ack.acknowledgedAt)}${ack.ackIp ? ` (IP: ${ack.ackIp})` : ""}`
            : ""
        }`;
        drawText(line, margin + 10, ay, 7.5);
        ay -= 13;
      }
    }
    y -= cancelBoxH + 8;
  }

  drawText(`Verify authenticity online: ${verifyUrl}`, margin, y, 7.2, font, rgb(0.35, 0.4, 0.48));

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export interface DailySummaryPdfInput {
  dateLabelIST: string;
  totalPermitsAllTime: number;
  todayPermits: Array<{
    permitNo: string;
    status: string;
    areaOfWork: string;
    workerName: string;
    managerName: string;
    workTypes: string[];
    cancellationReason?: string | null;
    updatedAt: Date;
  }>;
  statusCounts: {
    approvedActive: number;
    pendingManager: number;
    pendingSafety: number;
    cancelled: number;
    closed: number;
    expired: number;
  };
}

export async function generateDailySummaryPdf(
  input: DailySummaryPdfInput
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 32;
  const contentWidth = pageWidth - margin * 2;

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 20) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  // Header
  page.drawRectangle({
    x: margin,
    y: y - 52,
    width: contentWidth,
    height: 52,
    borderColor: rgb(0.2, 0.25, 0.35),
    borderWidth: 0.8,
    color: rgb(0.95, 0.97, 1),
  });
  page.drawText("HL MANDO  |  ANAND — DAILY SAFE WORK PERMIT REPORT", {
    x: margin + 10,
    y: y - 20,
    size: 12,
    font: bold,
    color: rgb(0.06, 0.14, 0.32),
  });
  page.drawText(`Report Date (IST): ${input.dateLabelIST}   |   Generated: ${formatIST(new Date())}`, {
    x: margin + 10,
    y: y - 38,
    size: 8.5,
    font,
    color: rgb(0.25, 0.3, 0.4),
  });
  y -= 64;

  // Summary Counts Box
  page.drawRectangle({
    x: margin,
    y: y - 46,
    width: contentWidth,
    height: 46,
    borderColor: rgb(0.3, 0.35, 0.45),
    borderWidth: 0.6,
  });
  page.drawText(
    `Permits Active Today / Updated: ${input.todayPermits.length}    |    Total Permits in System: ${input.totalPermitsAllTime}`,
    { x: margin + 10, y: y - 17, size: 9, font: bold, color: rgb(0.1, 0.12, 0.18) }
  );
  page.drawText(
    `Active: ${input.statusCounts.approvedActive}   |   Pending Mgr: ${input.statusCounts.pendingManager}   |   Pending Safety: ${input.statusCounts.pendingSafety}   |   Cancelled: ${input.statusCounts.cancelled}   |   Closed: ${input.statusCounts.closed}   |   Expired: ${input.statusCounts.expired}`,
    { x: margin + 10, y: y - 34, size: 8, font, color: rgb(0.2, 0.25, 0.32) }
  );
  y -= 60;

  page.drawText("PERMITS CREATED OR UPDATED TODAY (IST)", {
    x: margin,
    y,
    size: 9.5,
    font: bold,
    color: rgb(0.08, 0.1, 0.15),
  });
  y -= 14;

  if (input.todayPermits.length === 0) {
    page.drawText("No permits were created or modified today.", {
      x: margin,
      y,
      size: 8.5,
      font,
      color: rgb(0.4, 0.45, 0.5),
    });
  } else {
    for (const p of input.todayPermits) {
      const rowH = p.cancellationReason ? 42 : 30;
      ensureSpace(rowH + 6);
      page.drawRectangle({
        x: margin,
        y: y - rowH,
        width: contentWidth,
        height: rowH,
        borderColor: rgb(0.78, 0.82, 0.88),
        borderWidth: 0.5,
      });
      page.drawText(
        `${p.permitNo}  [${p.status}]  —  Area: ${p.areaOfWork}`.slice(0, 105),
        { x: margin + 8, y: y - 12, size: 8.5, font: bold, color: rgb(0.08, 0.1, 0.14) }
      );
      page.drawText(
        `Worker: ${p.workerName}  |  Manager: ${p.managerName}  |  Work: ${p.workTypes.join(", ")}`.slice(
          0,
          115
        ),
        { x: margin + 8, y: y - 24, size: 7.5, font, color: rgb(0.25, 0.3, 0.38) }
      );
      if (p.cancellationReason) {
        page.drawText(`Safety Stop Reason: ${p.cancellationReason}`.slice(0, 115), {
          x: margin + 8,
          y: y - 36,
          size: 7.5,
          font: bold,
          color: rgb(0.7, 0.1, 0.1),
        });
      }
      y -= rowH + 5;
    }
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
