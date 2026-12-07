import { prisma } from "./prisma";
import { hashPassword } from "./auth";

export const COMMON_MANAGER_SETTING_KEY = "common_manager_auth";

export interface CommonManagerAuthConfig {
  enabled: boolean;
  email: string;
  passwordHash: string;
}

export async function getCommonManagerAuthConfig(): Promise<CommonManagerAuthConfig | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: COMMON_MANAGER_SETTING_KEY },
  });
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<CommonManagerAuthConfig>;
    if (
      typeof parsed.enabled === "boolean" &&
      typeof parsed.email === "string" &&
      typeof parsed.passwordHash === "string"
    ) {
      return {
        enabled: parsed.enabled,
        email: parsed.email.toLowerCase(),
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
  email: string;
  password?: string;
}): Promise<{ enabled: boolean; email: string }> {
  const existing = await getCommonManagerAuthConfig();
  let passwordHash = existing?.passwordHash;
  if (params.password && params.password.trim().length > 0) {
    passwordHash = await hashPassword(params.password.trim());
  }
  if (!passwordHash) {
    passwordHash = await hashPassword("Password@123");
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  await prisma.systemSetting.upsert({
    where: { key: COMMON_MANAGER_SETTING_KEY },
    update: {
      value: JSON.stringify({
        enabled: params.enabled,
        email: normalizedEmail,
        passwordHash,
      }),
    },
    create: {
      key: COMMON_MANAGER_SETTING_KEY,
      value: JSON.stringify({
        enabled: params.enabled,
        email: normalizedEmail,
        passwordHash,
      }),
    },
  });

  return { enabled: params.enabled, email: normalizedEmail };
}
