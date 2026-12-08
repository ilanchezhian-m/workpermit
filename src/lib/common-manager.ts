import { prisma } from "./prisma";
import { hashPassword } from "./auth";

export const COMMON_MANAGER_SETTING_KEY = "common_manager_auth";

export interface CommonManagerAuthConfig {
  enabled: boolean;
  loginId: string;
  passwordHash: string;
}

function normalizeCommonLoginId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "manager@hlmando.local") {
    return "Manager";
  }
  return trimmed;
}

export async function getCommonManagerAuthConfig(): Promise<CommonManagerAuthConfig | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: COMMON_MANAGER_SETTING_KEY },
  });
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<CommonManagerAuthConfig> & {
      email?: string;
    };
    const rawLoginId =
      typeof parsed.loginId === "string"
        ? parsed.loginId
        : typeof parsed.email === "string"
        ? parsed.email
        : null;
    if (
      typeof parsed.enabled === "boolean" &&
      rawLoginId !== null &&
      typeof parsed.passwordHash === "string"
    ) {
      return {
        enabled: parsed.enabled,
        loginId: normalizeCommonLoginId(rawLoginId),
        passwordHash: parsed.passwordHash,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function upsertCommonManagerAuthConfig(params: {
  enabled: boolean;
  loginId: string;
  password?: string;
}): Promise<{ enabled: boolean; loginId: string }> {
  const existing = await getCommonManagerAuthConfig();
  let passwordHash = existing?.passwordHash;
  if (params.password && params.password.trim().length > 0) {
    passwordHash = await hashPassword(params.password.trim());
  }
  if (!passwordHash) {
    passwordHash = await hashPassword("Password@123");
  }

  const savedLoginId = normalizeCommonLoginId(params.loginId);
  await prisma.systemSetting.upsert({
    where: { key: COMMON_MANAGER_SETTING_KEY },
    update: {
      value: JSON.stringify({
        enabled: params.enabled,
        loginId: savedLoginId,
        passwordHash,
      }),
    },
    create: {
      key: COMMON_MANAGER_SETTING_KEY,
      value: JSON.stringify({
        enabled: params.enabled,
        loginId: savedLoginId,
        passwordHash,
      }),
    },
  });

  return { enabled: params.enabled, loginId: savedLoginId };
}
