import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/api-helpers";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const emails = await prisma.outboxEmail.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({ emails });
}
