import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/api-helpers";

export async function GET(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const [notifications, pendingAcks] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.permitCancellationAck.findMany({
      where: {
        userId: auth.user.id,
        status: "PENDING",
        permit: { status: "CANCELLED" },
      },
      include: {
        permit: {
          select: {
            id: true,
            permitNo: true,
            areaOfWork: true,
            cancellationReason: true,
            cancellationCategory: true,
            cancelledAt: true,
            cancelledBy: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const unreadCount = notifications.filter((n) => !n.readAt).length;
  return NextResponse.json({
    notifications,
    unreadCount,
    pendingCancellations: pendingAcks.map((a) => ({
      ackId: a.id,
      permitId: a.permit.id,
      permitNo: a.permit.permitNo,
      areaOfWork: a.permit.areaOfWork,
      reason: a.permit.cancellationReason,
      category: a.permit.cancellationCategory,
      cancelledAt: a.permit.cancelledAt,
      cancelledByName: a.permit.cancelledBy?.name ?? "Safety",
    })),
  });
}

export async function PATCH(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const body = (await req.json().catch(() => ({}))) as { id?: string; all?: boolean };

  if (body.all) {
    await prisma.notification.updateMany({
      where: { userId: auth.user.id, readAt: null },
      data: { readAt: new Date() },
    });
  } else if (body.id) {
    await prisma.notification.updateMany({
      where: { id: body.id, userId: auth.user.id, readAt: null },
      data: { readAt: new Date() },
    });
  }

  return NextResponse.json({ ok: true });
}
