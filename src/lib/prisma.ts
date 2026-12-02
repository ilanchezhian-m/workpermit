import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function resolveDatabaseUrl(): string | undefined {
  const dbUrl = process.env.DATABASE_URL;
  const directPostgres = process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
  // If Prisma Postgres provides an Accelerate URL (prisma+postgres://) alongside direct POSTGRES_URL,
  // prefer the direct postgres:// URL so standard PrismaClient + transactions work everywhere.
  if (dbUrl && dbUrl.startsWith("prisma+postgres://") && directPostgres) {
    return directPostgres;
  }
  return dbUrl || directPostgres;
}

const resolvedUrl = resolveDatabaseUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(resolvedUrl ? { datasources: { db: { url: resolvedUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
