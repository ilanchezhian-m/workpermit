import { PrismaClient } from "@prisma/client";
import {
  generateBaseLoginId,
  normalizeLoginIdForLookup,
  resolveUniqueLoginIdFromSet,
} from "../src/lib/login-id";

const prisma = new PrismaClient();

interface ExistingUserRow {
  id: string;
  name: string;
  loginId: string | null;
  loginIdLower: string | null;
}

async function getUserTableColumns(isSqlite: boolean): Promise<Set<string>> {
  if (isSqlite) {
    const cols = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
      `PRAGMA table_info("User")`
    );
    return new Set(cols.map((c) => c.name));
  }
  const cols = await prisma.$queryRawUnsafe<Array<{ column_name: string }>>(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'User'`
  );
  return new Set(cols.map((c) => c.column_name));
}

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const isSqlite = dbUrl.startsWith("file:");
  const columns = await getUserTableColumns(isSqlite);

  if (columns.size === 0) {
    console.log("[migrate-login-id] User table does not exist yet; skipping backfill.");
    return;
  }

  if (!columns.has("loginId")) {
    console.log("[migrate-login-id] Adding loginId column...");
    await prisma.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN "loginId" TEXT`);
  }
  if (!columns.has("loginIdLower")) {
    console.log("[migrate-login-id] Adding loginIdLower column...");
    await prisma.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN "loginIdLower" TEXT`);
  }

  // Deactivate legacy default admin@hlmando.local before clearing .local placeholder domains
  await prisma.$executeRawUnsafe(
    `UPDATE "User" SET "role" = 'WORKER', "isActive" = ${isSqlite ? 0 : "false"} WHERE "email" = 'admin@hlmando.local'`
  );

  // Clear .local / placeholder email domains
  await prisma.$executeRawUnsafe(
    `UPDATE "User" SET "email" = NULL WHERE "email" LIKE '%.local' OR "email" LIKE '%@example.%'`
  );

  const users = await prisma.$queryRawUnsafe<ExistingUserRow[]>(
    `SELECT "id", "name", "loginId", "loginIdLower" FROM "User" ORDER BY "createdAt" ASC`
  );

  const takenLower = new Set<string>();
  for (const u of users) {
    const existing = u.loginId?.trim();
    if (existing) {
      const lower = normalizeLoginIdForLookup(existing);
      if (!takenLower.has(lower)) {
        takenLower.add(lower);
        if (u.loginIdLower !== lower || u.loginId !== existing) {
          await prisma.$executeRawUnsafe(
            `UPDATE "User" SET "loginId" = '${existing.replace(/'/g, "''")}', "loginIdLower" = '${lower.replace(/'/g, "''")}' WHERE "id" = '${u.id.replace(/'/g, "''")}'`
          );
        }
      }
    }
  }

  for (const u of users) {
    const existing = u.loginId?.trim();
    const existingLower = existing ? normalizeLoginIdForLookup(existing) : "";
    if (!existing || !u.loginIdLower) {
      const base = existing || generateBaseLoginId(u.name);
      const uniqueLoginId = resolveUniqueLoginIdFromSet(base, takenLower);
      const uniqueLower = normalizeLoginIdForLookup(uniqueLoginId);
      takenLower.add(uniqueLower);
      await prisma.$executeRawUnsafe(
        `UPDATE "User" SET "loginId" = '${uniqueLoginId.replace(/'/g, "''")}', "loginIdLower" = '${uniqueLower.replace(/'/g, "''")}' WHERE "id" = '${u.id.replace(/'/g, "''")}'`
      );
    } else if (existingLower !== u.loginIdLower) {
      await prisma.$executeRawUnsafe(
        `UPDATE "User" SET "loginIdLower" = '${existingLower.replace(/'/g, "''")}' WHERE "id" = '${u.id.replace(/'/g, "''")}'`
      );
    }
  }

  // Migrate common_manager_auth setting if it still references legacy email
  const settingRows = await prisma.$queryRawUnsafe<Array<{ key: string; value: string }>>(
    `SELECT "key", "value" FROM "SystemSetting" WHERE "key" = 'common_manager_auth'`
  );
  if (settingRows.length > 0) {
    try {
      const parsed = JSON.parse(settingRows[0].value) as {
        enabled?: boolean;
        loginId?: string;
        email?: string;
        passwordHash?: string;
      };
      if (!parsed.loginId || parsed.email?.endsWith(".local")) {
        const nextLoginId =
          parsed.loginId && !parsed.loginId.endsWith(".local")
            ? parsed.loginId
            : "Manager";
        const nextVal = JSON.stringify({
          enabled: Boolean(parsed.enabled),
          loginId: nextLoginId,
          passwordHash: parsed.passwordHash || "",
        });
        await prisma.$executeRawUnsafe(
          `UPDATE "SystemSetting" SET "value" = '${nextVal.replace(/'/g, "''")}' WHERE "key" = 'common_manager_auth'`
        );
      }
    } catch {
      // ignore malformed JSON
    }
  }

  console.log(`[migrate-login-id] Verified loginId for ${users.length} user(s).`);
}

main()
  .catch((err) => {
    console.error("[migrate-login-id] Error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
