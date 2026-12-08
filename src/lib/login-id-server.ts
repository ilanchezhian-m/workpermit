import { prisma } from "./prisma";
import {
  generateBaseLoginId,
  normalizeLoginIdForLookup,
  resolveUniqueLoginIdFromSet,
} from "./login-id";

export async function generateUniqueLoginIdForUser(
  fullName: string,
  options?: { excludeUserId?: string; reservedLowerIds?: string[] }
): Promise<{ loginId: string; loginIdLower: string }> {
  const base = generateBaseLoginId(fullName);
  const existing = await prisma.user.findMany({
    where: options?.excludeUserId ? { id: { not: options.excludeUserId } } : undefined,
    select: { loginIdLower: true },
  });
  const taken = new Set(existing.map((u) => u.loginIdLower));
  for (const r of options?.reservedLowerIds ?? []) {
    if (r) taken.add(normalizeLoginIdForLookup(r));
  }
  const loginId = resolveUniqueLoginIdFromSet(base, taken);
  return { loginId, loginIdLower: normalizeLoginIdForLookup(loginId) };
}
