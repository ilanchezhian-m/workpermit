# Digital Safe Work Permit System (HL Mando / Anand)

A production-ready, mobile-first web application digitizing the HL Mando & Anand Safe Work Permit form with strict server-side Role-Based Access Control (RBAC), multi-stage approval workflow, digital signatures, email notifications, server-side PDF export with QR verification, automated expiry/reminders, and daily JSON/CSV backups.

## Tech Stack
- **Framework:** Next.js 15 (App Router) + TypeScript + Tailwind CSS
- **Database:** Prisma ORM (SQLite for local dev, PostgreSQL schema provided in `prisma/schema.postgres.prisma`)
- **Auth & Security:** Bcrypt password hashing, HMAC-signed HTTP-only session cookies (`jose`) backed by `UserSession` table (30-min inactivity timeout, instant revocation, 5-attempt 15-min lockout, forced first-login password change, optional 6-digit email OTP 2FA, CSRF origin validation, Zod validation on every API route)
- **Email:** Nodemailer over SMTP (`OutboxEmail` fallback + console logging when `SMTP_HOST` is blank in development)
- **PDF & QR:** `pdf-lib` + `qrcode` (server-side A4 Safe Work Permit replica with QR verification link)
- **Scheduler:** `node-cron` via `src/instrumentation.ts` + protected `/api/cron/tick` & `/api/cron/backup` endpoints

## Quick Start (Local Development)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` (already pre-configured for local SQLite dev):
   ```bash
   cp .env.example .env
   ```
3. **Initialize database & seed demo data (local SQLite):**
   ```bash
   cp prisma/schema.sqlite.prisma prisma/schema.prisma
   npx prisma generate
   npx prisma db push
   npm run db:seed
   ```
4. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Demo Seed Logins

All seeded accounts use password: **`Password@123`**

| Role | Login ID(s) | Notes |
|---|---|---|
| **ADMIN** | `Ilanchezhian`, `Praveen` | Full admin console: Users & Managers CRUD, Common Manager Login config, reassign, reports, audit logs, backups |
| **COMMON MANAGER** | `Manager` | Single shared Manager login ID & password; select your manager profile after login |
| **MANAGER** | `ArunKumar` .. `NitinDeshmukh` | Individual manager accounts (up to 50); each receives in-app notifications (and optional emails) and sees only permits assigned to them |
| **SAFETY EMPLOYEES (ESH)** | `AnanyaMenon`, `RohanDeshpande`, `KavitaSingh`, `DeepaKrishnan`, `ArvindSwaminathan` | Sees all permits; read-only while `PENDING_MANAGER`; final approval after manager |
| **WORKER** | `AnandContractorWorker1` .. `AnandContractorWorker15` | Each assigned to a manager |

## Configuration Flags (`.env`)

- `ENABLE_OTP_2FA="false"` — Set to `"true"` to require 6-digit email OTP on login for `MANAGER`, `SAFETY`, and `ADMIN`.
- `ENABLE_HR_APPROVAL="false"` — Optional 4th approval box (`HR & Admin`) after Safety approval (OFF by default).
- `MAX_VALIDITY_HOURS="8"` — Maximum permit validity window (hours).
- `MANAGER_REMINDER_HOURS="4"` — Hours before manager reminder email.
- `MANAGER_ESCALATION_HOURS="8"` — Hours before escalation email to Safety & Admin.
- `CANCELLATION_ACK_REMINDER_MINUTES="15"` — Minutes before reminding manager & safety about unacknowledged cancelled permits.
- `ADMIN_BACKUP_EMAIL="praveenjk241999@gmail.com"` — Recipient for the daily 11:00 PM IST backup email.

## Email Configuration (SMTP)

Set these variables in `.env`:
```env
SMTP_HOST="smtp.yourcompany.com"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER="smtp-user"
SMTP_PASS="smtp-password"
MAIL_FROM="Digital Safe Work Permit <noreply@yourcompany.com>"
APP_BASE_URL="https://swp.yourcompany.com"
```
When `SMTP_HOST` is empty, emails are logged to the console and saved to the `OutboxEmail` table (viewable in **Admin -> Backup & Outbox**).

## Backup & Restore

- **Daily Automated Backup:** Runs daily at **11:00 PM IST** (`Asia/Kolkata`) via `node-cron` and emails JSON + CSV exports (without `passwordHash`) to `ADMIN_BACKUP_EMAIL`.
- **Manual Backup Download:** In **Admin -> Backup & Outbox**, click **"Download full backup now (JSON)"**.
- **Restore from Backup:**
  ```bash
  npm run restore -- path/to/swp-backup-YYYY-MM-DD.json
  ```
  Newly created user rows during restore are assigned temporary password `TempReset@123` with `mustChangePassword=true`.

## Production Deployment

Because email sending, PDF generation, and the 5-minute expiry / 11 PM IST backup scheduler need a persistent Node.js runtime, deploy to a **long-running Node host** (company on-prem server, Docker, Render, Railway, or Fly.io) with **PostgreSQL**:

1. Switch Prisma schema to PostgreSQL:
   ```bash
   cp prisma/schema.postgres.prisma prisma/schema.prisma
   ```
2. Set production `DATABASE_URL` (PostgreSQL), strong `AUTH_SECRET`, `APP_BASE_URL`, `CRON_SECRET`, and SMTP credentials.
3. Run:
   ```bash
   npx prisma generate
   npx prisma db push
   npm run build
   npm run start
   ```

## Automated Tests

Run the access-control, status machine, validation, and PDF/backup tests:
```bash
npm test
```
