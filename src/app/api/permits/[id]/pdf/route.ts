import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { canAccessPermit } from "@/lib/auth";
import { generatePermitPdf } from "@/lib/pdf";
import { getPermitForPdf } from "@/lib/permit-service";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const permitRecord = await prisma.permit.findUnique({
    where: { id },
    select: { id: true, permitNo: true, createdById: true, assignedManagerId: true },
  });
  if (!permitRecord) return jsonError("Permit not found.", 404);
  if (!canAccessPermit(auth.user, permitRecord)) {
    return jsonError("Access denied.", 403);
  }

  const pdfData = await getPermitForPdf(id);
  if (!pdfData) return jsonError("Permit not found.", 404);

  const pdfBuffer = await generatePermitPdf(pdfData);
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${permitRecord.permitNo}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
