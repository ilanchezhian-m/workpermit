import { execSync } from "child_process";

function getDirectDbUrl() {
  const dbUrl = process.env.DATABASE_URL;
  const postgresUrl = process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
  if (dbUrl && dbUrl.startsWith("prisma+postgres://") && postgresUrl) {
    return postgresUrl;
  }
  return dbUrl || postgresUrl || "";
}

function run(cmd, envOverrides = {}) {
  console.log(`[vercel-build] Running: ${cmd}`);
  execSync(cmd, {
    stdio: "inherit",
    env: { ...process.env, ...envOverrides },
  });
}

run("npx prisma generate");

const targetDbUrl = getDirectDbUrl();
if (targetDbUrl) {
  run("npx tsx scripts/migrate-login-id.ts", { DATABASE_URL: targetDbUrl });
  run("npx prisma db push --skip-generate", { DATABASE_URL: targetDbUrl });
  run("npx tsx prisma/seed.ts", { DATABASE_URL: targetDbUrl });
} else {
  console.log("[vercel-build] No DATABASE_URL / POSTGRES_URL set; skipping db push & seed.");
}

run("npx next build");
