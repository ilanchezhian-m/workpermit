import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: Request,
  context: { params: Promise<{ permitNo: string }> }
) {
  const { permitNo } = await context.params;
  const decoded = decodeURIComponent(permitNo);

  const permit = await prisma.permit.findUnique({
    where: { permitNo: decoded },
    select: {
      permitNo: true,
      status: true,
      areaOfWork: true,
      validFrom: true,
      validTo: true,
      approvals: {
        where: { action: "APPROVE" },
        select: {
          stage: true,
          signedAt: true,
          user: { select: { name: true } },
        },
        orderBy: { signedAt: "asc" },
      },
    },
  });

  if (!permit) {
    return NextResponse.json({ error: "Permit not found." }, { status: 404 });
  }

  return NextResponse.json({
    permit: {
      permitNo: permit.permitNo,
      status: permit.status,
      areaOfWork: permit.areaOfWork,
      validFrom: permit.validFrom,
      validTo: permit.validTo,
      approvedBy: permit.approvals.map((a) => ({
        stage: a.stage,
        name: a.user.name,
        signedAt: a.signedAt,
      })),
    },
  });
}
