import { describe, it, expect, beforeAll, afterAll } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { canAccessPermit, createUserSession, getSessionUserFromJwt } from "@/lib/auth";
import {
  validatePermitForSubmission,
  permitFormDataSchema,
} from "@/lib/validation";
import {
  submitPermitWorkflow,
  processPermitDecision,
  closeoutPermitWorkflow,
} from "@/lib/permit-service";
import { MAX_MANAGERS } from "@/lib/permit-config";
import { generateBaseLoginId } from "@/lib/login-id";
import { runMaintenanceTick } from "@/lib/scheduler";
import { generatePermitPdf, generateDailySummaryPdf } from "@/lib/pdf";
import { buildFullBackupPayload, runDailyBackupJob } from "@/lib/backup";

// Import route handlers directly to test full server-side RBAC, validation, and object-level checks
import { GET as getPermitRoute, PATCH as patchPermitRoute } from "@/app/api/permits/[id]/route";
import { GET as listPermitsRoute, POST as createPermitRoute } from "@/app/api/permits/route";
import { POST as decisionRoute } from "@/app/api/permits/[id]/decision/route";
import { POST as cancelRoute } from "@/app/api/permits/[id]/cancel/route";
import { POST as acknowledgeRoute } from "@/app/api/permits/[id]/acknowledge/route";
import { POST as extendRoute } from "@/app/api/permits/[id]/extend/route";
import { POST as closeoutRoute } from "@/app/api/permits/[id]/closeout/route";
import { POST as remindAckRoute } from "@/app/api/permits/[id]/remind-ack/route";
import { GET as notificationsRoute } from "@/app/api/notifications/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as selectManagerRoute } from "@/app/api/auth/select-manager/route";
import { upsertCommonManagerAuthConfig } from "@/lib/common-manager";
import { GET as adminUsersRoute, POST as createAdminUserRoute } from "@/app/api/admin/users/route";
import {
  PATCH as updateAdminUserRoute,
  DELETE as deleteAdminUserRoute,
} from "@/app/api/admin/users/[id]/route";
import { GET as publicVerifyRoute } from "@/app/api/verify/[permitNo]/route";

describe("Digital Safe Work Permit System - Security, Workflow & Validation", () => {
  let adminId: string;
  let managerAId: string;
  let managerBId: string;
  let safetyId: string;
  let workerAId: string;
  let workerBId: string;

  let cookieWorkerA: string;
  let cookieWorkerB: string;
  let cookieManagerA: string;
  let cookieManagerB: string;
  let cookieSafety: string;
  let cookieAdmin: string;

  let permitAId: string;
  let permitANo: string;
  let permitBId: string;

  const testPassword = "Password@123";

  function makeAuthReq(
    url: string,
    cookie: string,
    options?: { method?: string; body?: unknown }
  ) {
    return new Request(url, {
      method: options?.method ?? "GET",
      headers: {
        Cookie: `swp_session=${cookie}`,
        ...(options?.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });
  }

  beforeAll(async () => {
    const hash = await bcrypt.hash(testPassword, 10);

    const createTestUser = async (
      loginId: string,
      name: string,
      role: string,
      managerId?: string,
      email?: string | null
    ) => {
      const loginIdLower = loginId.trim().toLowerCase();
      return prisma.user.upsert({
        where: { loginIdLower },
        update: {
          loginId,
          email: email ?? null,
          passwordHash: hash,
          isActive: true,
          mustChangePassword: false,
          failedLogins: 0,
          lockedUntil: null,
          managerId: managerId ?? null,
        },
        create: {
          loginId,
          loginIdLower,
          email: email ?? null,
          name,
          passwordHash: hash,
          role,
          isActive: true,
          mustChangePassword: false,
          managerId: managerId ?? null,
        },
      });
    };

    const ts = Date.now();
    const admin = await createTestUser(`TestAdmin${ts}`, "Test Admin", "ADMIN");
    const mgrA = await createTestUser(`TestManagerA${ts}`, "Test Manager A", "MANAGER");
    const mgrB = await createTestUser(`TestManagerB${ts}`, "Test Manager B", "MANAGER");
    const safety = await createTestUser(`TestSafetyESH${ts}`, "Test Safety ESH", "SAFETY");
    const wrkA = await createTestUser(
      `TestWorkerA${ts}`,
      "Test Worker A",
      "WORKER",
      mgrA.id
    );
    const wrkB = await createTestUser(
      `TestWorkerB${ts}`,
      "Test Worker B",
      "WORKER",
      mgrB.id
    );

    adminId = admin.id;
    managerAId = mgrA.id;
    managerBId = mgrB.id;
    safetyId = safety.id;
    workerAId = wrkA.id;
    workerBId = wrkB.id;

    cookieAdmin = (await createUserSession({ userId: adminId })).jwt;
    cookieManagerA = (await createUserSession({ userId: managerAId })).jwt;
    cookieManagerB = (await createUserSession({ userId: managerBId })).jwt;
    cookieSafety = (await createUserSession({ userId: safetyId })).jwt;
    cookieWorkerA = (await createUserSession({ userId: workerAId })).jwt;
    cookieWorkerB = (await createUserSession({ userId: workerBId })).jwt;

    // Create two test permits: Permit A (Worker A -> Manager A) and Permit B (Worker B -> Manager B)
    const now = new Date();
    const validFrom = new Date(now.getTime() + 10 * 60 * 1000);
    const validTo = new Date(now.getTime() + 5 * 3600 * 1000);

    const baseForm = permitFormDataSchema.parse({
      contractorName: "Anand",
      workingAtHeight: {
        approxHeightMeters: "3.5",
        hazards: ["Falling of object"],
        controls: ["Secured ladder", "Full body harness"],
      },
      hotWork: { controls: ["Fire extinguisher", "Barricading"] },
      ppe: { items: ["Helmet", "Safety shoes"] },
      contractorDeclaration: {
        accepted: true,
        name: "Test Worker A",
        signature: "Test Worker A",
        timestamp: now.toISOString(),
      },
    });

    const pA = await prisma.permit.create({
      data: {
        permitNo: `DRAFT-TEST-A-${Date.now()}`,
        status: "DRAFT",
        createdById: workerAId,
        assignedManagerId: managerAId,
        areaOfWork: "Assembly Line 1",
        validFrom,
        validTo,
        workTypes: JSON.stringify(["WORKING_AT_HEIGHT", "HOT_WORK"]),
        formData: JSON.stringify(baseForm),
        persons: {
          create: [{ name: "Worker Person A", age: 27, signature: "Worker Person A" }],
        },
      },
    });
    permitAId = pA.id;

    const pB = await prisma.permit.create({
      data: {
        permitNo: `SWP-TEST-B-${Date.now()}`,
        status: "PENDING_MANAGER",
        createdById: workerBId,
        assignedManagerId: managerBId,
        areaOfWork: "Paint Shop",
        validFrom,
        validTo,
        submittedAt: now,
        workTypes: JSON.stringify(["HOT_WORK"]),
        formData: JSON.stringify(baseForm),
        persons: {
          create: [{ name: "Worker Person B", age: 30, signature: "Worker Person B" }],
        },
      },
    });
    permitBId = pB.id;
  });

  afterAll(async () => {
    await prisma.permit.deleteMany({
      where: { createdById: { in: [workerAId, workerBId] } },
    });
    await prisma.userSession.deleteMany({
      where: {
        userId: { in: [adminId, managerAId, managerBId, safetyId, workerAId, workerBId] },
      },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [workerAId, workerBId, managerAId, managerBId, safetyId, adminId] },
      },
    });
    await prisma.$disconnect();
  });

  describe("1. Validation Rules", () => {
    const validFrom = new Date(Date.now() + 60000);
    const validTo = new Date(Date.now() + 4 * 3600000);

    it("blocks Working at Height without Full body harness", () => {
      const formData = permitFormDataSchema.parse({
        contractorName: "Anand",
        workingAtHeight: { hazards: ["Falling of object"], controls: ["Secured ladder"] },
        contractorDeclaration: { accepted: true, name: "W", signature: "W" },
      });
      const res = validatePermitForSubmission({
        areaOfWork: "Assembly Line 1",
        validFrom,
        validTo,
        workTypes: ["WORKING_AT_HEIGHT"],
        formData,
        persons: [{ name: "A", age: 25, signature: "A" }],
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("Full body harness"))).toBe(true);
    });

    it("blocks Hot Work without Fire extinguisher", () => {
      const formData = permitFormDataSchema.parse({
        contractorName: "Anand",
        hotWork: { controls: ["Barricading"] },
        contractorDeclaration: { accepted: true, name: "W", signature: "W" },
      });
      const res = validatePermitForSubmission({
        areaOfWork: "Paint Shop",
        validFrom,
        validTo,
        workTypes: ["HOT_WORK"],
        formData,
        persons: [{ name: "A", age: 25, signature: "A" }],
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("Fire extinguisher"))).toBe(true);
    });

    it("blocks Excavation Work without approx depth", () => {
      const formData = permitFormDataSchema.parse({
        contractorName: "Anand",
        excavationWork: { approxDepthMeters: "", hazards: [], controls: [] },
        contractorDeclaration: { accepted: true, name: "W", signature: "W" },
      });
      const res = validatePermitForSubmission({
        areaOfWork: "ETP / STP Plant",
        validFrom,
        validTo,
        workTypes: ["EXCAVATION_WORK"],
        formData,
        persons: [{ name: "A", age: 25, signature: "A" }],
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("approximate depth"))).toBe(true);
    });

    it("blocks validity longer than 8 hours", () => {
      const formData = permitFormDataSchema.parse({
        contractorName: "Anand",
        hotWork: { controls: ["Fire extinguisher"] },
        contractorDeclaration: { accepted: true, name: "W", signature: "W" },
      });
      const res = validatePermitForSubmission({
        areaOfWork: "Press Shop",
        validFrom,
        validTo: new Date(validFrom.getTime() + 10 * 3600000),
        workTypes: ["HOT_WORK"],
        formData,
        persons: [{ name: "A", age: 25, signature: "A" }],
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("8 hours"))).toBe(true);
    });
  });

  describe("2. Access Control (RBAC & Object-Level IDOR Protection)", () => {
    it("enforces canAccessPermit strictly by role and assignment", () => {
      const pA = { createdById: workerAId, assignedManagerId: managerAId };
      expect(canAccessPermit({ id: workerAId, role: "WORKER" }, pA)).toBe(true);
      expect(canAccessPermit({ id: workerBId, role: "WORKER" }, pA)).toBe(false);
      expect(canAccessPermit({ id: managerAId, role: "MANAGER" }, pA)).toBe(true);
      expect(canAccessPermit({ id: managerBId, role: "MANAGER" }, pA)).toBe(false);
      expect(canAccessPermit({ id: safetyId, role: "SAFETY" }, pA)).toBe(true);
      expect(canAccessPermit({ id: adminId, role: "ADMIN" }, pA)).toBe(true);
    });

    it("denies Worker B from viewing or editing Worker A's permit (403)", async () => {
      const getRes = await getPermitRoute(
        makeAuthReq(`http://localhost/api/permits/${permitAId}`, cookieWorkerB),
        { params: Promise.resolve({ id: permitAId }) }
      );
      expect(getRes.status).toBe(403);

      const patchRes = await patchPermitRoute(
        makeAuthReq(`http://localhost/api/permits/${permitAId}`, cookieWorkerB, {
          method: "PATCH",
          body: {},
        }),
        { params: Promise.resolve({ id: permitAId }) }
      );
      expect(patchRes.status).toBe(403);
    });

    it("denies Manager A from opening or acting on Manager B's permit (403)", async () => {
      const getRes = await getPermitRoute(
        makeAuthReq(`http://localhost/api/permits/${permitBId}`, cookieManagerA),
        { params: Promise.resolve({ id: permitBId }) }
      );
      expect(getRes.status).toBe(403);

      const actRes = await decisionRoute(
        makeAuthReq(`http://localhost/api/permits/${permitBId}/decision`, cookieManagerA, {
          method: "POST",
          body: { action: "APPROVE", password: testPassword },
        }),
        { params: Promise.resolve({ id: permitBId }) }
      );
      expect(actRes.status).toBe(403);
    });

    it("Manager A list API only returns Manager A's assigned permits", async () => {
      const res = await listPermitsRoute(
        makeAuthReq("http://localhost/api/permits", cookieManagerA)
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      const ids = data.permits.map((p: { id: string }) => p.id);
      expect(ids).toContain(permitAId);
      expect(ids).not.toContain(permitBId);
    });

    it("denies Worker from accessing Admin APIs (403) and unauthenticated requests (401)", async () => {
      const workerRes = await adminUsersRoute(
        makeAuthReq("http://localhost/api/admin/users", cookieWorkerA)
      );
      expect(workerRes.status).toBe(403);

      const unauthRes = await adminUsersRoute(new Request("http://localhost/api/admin/users"));
      expect(unauthRes.status).toBe(401);

      // Worker cannot create permit assigned to Manager B when assigned to Manager A
      const wrongMgrRes = await createPermitRoute(
        makeAuthReq("http://localhost/api/permits", cookieWorkerA, {
          method: "POST",
          body: {
            assignedManagerId: managerBId,
            areaOfWork: "Assembly Line 1",
            validFrom: new Date(Date.now() + 60000).toISOString(),
            validTo: new Date(Date.now() + 3600000).toISOString(),
            workTypes: ["HOT_WORK"],
            formData: { contractorName: "Anand" },
            persons: [],
            action: "DRAFT",
          },
        })
      );
      expect(wrongMgrRes.status).toBe(403);
    });
  });

  describe("3. Status Machine Transitions, Safety Guard & PDF", () => {
    it("blocks Safety from approving before Manager approves", async () => {
      const sub = await submitPermitWorkflow({
        permitId: permitAId,
        actorId: workerAId,
        ip: "127.0.0.1",
      });
      expect(sub.ok).toBe(true);
      if (sub.ok) {
        permitANo = sub.permit.permitNo;
        expect(permitANo).toMatch(/^SWP-\d{4}-\d{6}$/);
        expect(sub.permit.status).toBe("PENDING_MANAGER");
      }

      const safetyEarlyRes = await decisionRoute(
        makeAuthReq(`http://localhost/api/permits/${permitAId}/decision`, cookieSafety, {
          method: "POST",
          body: { action: "APPROVE", password: testPassword },
        }),
        { params: Promise.resolve({ id: permitAId }) }
      );
      expect(safetyEarlyRes.status).toBe(403);
    });

    it("supports SEND_BACK -> Resubmit -> Manager Approve (digital signature) -> Safety Approve -> PDF -> Closeout", async () => {
      // Manager sends back (requires comment)
      const missingComment = await processPermitDecision({
        permitId: permitAId,
        actorId: managerAId,
        actorRole: "MANAGER",
        actorName: "Test Manager A",
        action: "SEND_BACK",
        comment: "",
        ip: "127.0.0.1",
      });
      expect(missingComment.ok).toBe(false);

      const sentBack = await processPermitDecision({
        permitId: permitAId,
        actorId: managerAId,
        actorRole: "MANAGER",
        actorName: "Test Manager A",
        action: "SEND_BACK",
        comment: "Please confirm fire watcher.",
        ip: "127.0.0.1",
      });
      expect(sentBack.ok).toBe(true);
      if (sentBack.ok) expect(sentBack.permit.status).toBe("SENT_BACK");

      // Worker resubmits (version increments to 2)
      const resub = await submitPermitWorkflow({
        permitId: permitAId,
        actorId: workerAId,
        ip: "127.0.0.1",
      });
      expect(resub.ok).toBe(true);
      if (resub.ok) {
        expect(resub.permit.status).toBe("PENDING_MANAGER");
        expect(resub.permit.version).toBe(2);
      }

      // Manager approval fails with wrong password
      const wrongSig = await processPermitDecision({
        permitId: permitAId,
        actorId: managerAId,
        actorRole: "MANAGER",
        actorName: "Test Manager A",
        action: "APPROVE",
        password: "WrongPassword!",
        ip: "127.0.0.1",
      });
      expect(wrongSig.ok).toBe(false);

      // Manager approves with correct password
      const mgrApprove = await processPermitDecision({
        permitId: permitAId,
        actorId: managerAId,
        actorRole: "MANAGER",
        actorName: "Test Manager A",
        action: "APPROVE",
        password: testPassword,
        ip: "127.0.0.1",
      });
      expect(mgrApprove.ok).toBe(true);
      if (mgrApprove.ok) expect(mgrApprove.permit.status).toBe("PENDING_SAFETY");

      // Safety approves with correct password -> APPROVED
      const safetyApprove = await processPermitDecision({
        permitId: permitAId,
        actorId: safetyId,
        actorRole: "SAFETY",
        actorName: "Test Safety ESH",
        action: "APPROVE",
        password: testPassword,
        extraSafetyNotes: "Verified CO2 extinguisher nearby",
        ip: "127.0.0.1",
      });
      expect(safetyApprove.ok).toBe(true);
      if (safetyApprove.ok) expect(safetyApprove.permit.status).toBe("APPROVED");

      // Public verify exposes only minimal info
      const verifyRes = await publicVerifyRoute(new Request("http://localhost/api/verify"), {
        params: Promise.resolve({ permitNo: permitANo }),
      });
      expect(verifyRes.status).toBe(200);
      const verifyJson = await verifyRes.json();
      expect(verifyJson.permit.permitNo).toBe(permitANo);
      expect(verifyJson.permit.status).toBe("APPROVED");
      expect(verifyJson.permit.formData).toBeUndefined();
      expect(verifyJson.permit.persons).toBeUndefined();

      // Closeout -> CLOSED
      const closed = await closeoutPermitWorkflow({
        permitId: permitAId,
        actorId: workerAId,
        actorRole: "WORKER",
        engineerName: "Maintenance Eng 1",
        signature: "Maintenance Eng 1",
        ip: "127.0.0.1",
      });
      expect(closed.ok).toBe(true);
      if (closed.ok) expect(closed.permit.status).toBe("CLOSED");

      // PDF generation returns valid %PDF bytes
      const fullPermit = await prisma.permit.findUnique({
        where: { id: permitAId },
        include: {
          createdBy: { select: { name: true, email: true } },
          assignedManager: { select: { name: true, email: true } },
          persons: true,
          approvals: { include: { user: { select: { name: true, role: true } } } },
        },
      });
      expect(fullPermit).not.toBeNull();
      const pdfBytes = await generatePermitPdf({
        permitNo: fullPermit!.permitNo,
        status: fullPermit!.status,
        areaOfWork: fullPermit!.areaOfWork,
        validFrom: fullPermit!.validFrom,
        validTo: fullPermit!.validTo,
        submittedAt: fullPermit!.submittedAt,
        managerApprovedAt: fullPermit!.managerApprovedAt,
        safetyApprovedAt: fullPermit!.safetyApprovedAt,
        hrApprovedAt: fullPermit!.hrApprovedAt,
        closedAt: fullPermit!.closedAt,
        workTypes: JSON.parse(fullPermit!.workTypes),
        formData: permitFormDataSchema.parse(JSON.parse(fullPermit!.formData)),
        createdBy: fullPermit!.createdBy,
        assignedManager: fullPermit!.assignedManager,
        persons: fullPermit!.persons,
        approvals: fullPermit!.approvals,
      });
      expect(pdfBytes.subarray(0, 4).toString()).toBe("%PDF");
    });

    it("locks account after 5 failed login attempts and backups exclude passwordHash", async () => {
      const workerBRecord = await prisma.user.findUnique({ where: { id: workerBId } });
      expect(workerBRecord).not.toBeNull();

      for (let i = 0; i < 5; i++) {
        const res = await loginRoute(
          new Request("http://localhost/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-forwarded-for": `10.0.0.${i}` },
            body: JSON.stringify({
              loginId: workerBRecord!.loginId,
              password: "WrongPassword99",
            }),
          })
        );
        expect([401, 423]).toContain(res.status);
      }

      const lockedRes = await loginRoute(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.99" },
          body: JSON.stringify({
            loginId: workerBRecord!.loginId,
            password: testPassword,
          }),
        })
      );
      expect(lockedRes.status).toBe(423);

      const backup = await buildFullBackupPayload();
      expect(backup.users.length).toBeGreaterThan(0);
      expect((backup.users[0] as Record<string, unknown>).passwordHash).toBeUndefined();

      // Also verify session lookup works for active admin token
      const sessionUser = await getSessionUserFromJwt(cookieAdmin);
      expect(sessionUser?.role).toBe("ADMIN");

      // Run maintenance tick safely
      const tick = await runMaintenanceTick();
      expect(typeof tick.expiredCount).toBe("number");
    });
  });

  describe("4. Admin Users, Login ID Generation, Optional Email & Manager Limit (50)", () => {
    it("generates name-based loginId stripping brackets/special chars and enforces case-insensitive uniqueness", () => {
      expect(generateBaseLoginId("Ananya Menon")).toBe("AnanyaMenon");
      expect(generateBaseLoginId("Ananya Menon (ESH Lead)")).toBe("AnanyaMenon");
      expect(generateBaseLoginId("Dr. R. K. Nair [Plant HOD]")).toBe("DrRKNair");
    });

    it("supports case-insensitive loginId with spaces, collision suffixing, optional email, and editing loginId", async () => {
      const uniqueName = `Ananya TestUser${Date.now()}`;
      const expectedBase = generateBaseLoginId(uniqueName);

      // Create user without email -> auto-generates loginId
      const c1Res = await createAdminUserRoute(
        makeAuthReq("http://localhost/api/admin/users", cookieAdmin, {
          method: "POST",
          body: {
            name: `${uniqueName} (ESH Lead)`,
            password: "TempPass@123",
            role: "WORKER",
            email: "",
            managerId: managerAId,
          },
        })
      );
      expect(c1Res.status).toBe(201);
      const c1 = (await c1Res.json()).user;
      expect(c1.loginId).toBe(expectedBase);
      expect(c1.email).toBeNull();

      // Creating a second user with same name auto-appends "2"
      const c2Res = await createAdminUserRoute(
        makeAuthReq("http://localhost/api/admin/users", cookieAdmin, {
          method: "POST",
          body: {
            name: uniqueName,
            password: "TempPass@123",
            role: "WORKER",
            managerId: managerAId,
          },
        })
      );
      expect(c2Res.status).toBe(201);
      const c2 = (await c2Res.json()).user;
      expect(c2.loginId).toBe(`${expectedBase}2`);

      // Case-insensitive collision is rejected when explicitly specifying loginId
      const dupRes = await createAdminUserRoute(
        makeAuthReq("http://localhost/api/admin/users", cookieAdmin, {
          method: "POST",
          body: {
            name: "Duplicate Case Test",
            loginId: expectedBase.toLowerCase(),
            password: "TempPass@123",
            role: "WORKER",
          },
        })
      );
      expect(dupRes.status).toBe(409);

      // Invalid email format when entered is rejected
      const badEmailRes = await createAdminUserRoute(
        makeAuthReq("http://localhost/api/admin/users", cookieAdmin, {
          method: "POST",
          body: {
            name: "Bad Email User",
            password: "TempPass@123",
            role: "WORKER",
            email: "not-an-email",
          },
        })
      );
      expect(badEmailRes.status).toBe(400);

      // Case-insensitive login & whitespace trimming works and returns preserved loginId
      for (const variant of [
        expectedBase,
        expectedBase.toLowerCase(),
        `  ${expectedBase.toUpperCase()}  `,
      ]) {
        const loginRes = await loginRoute(
          new Request("http://localhost/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.9.${Math.random()}` },
            body: JSON.stringify({ loginId: variant, password: "TempPass@123" }),
          })
        );
        expect(loginRes.status).toBe(200);
        const loginJson = await loginRes.json();
        expect(loginJson.user.loginId).toBe(expectedBase);
      }

      // Admin can edit loginId and email
      const customLogin = `Custom${expectedBase}`;
      const customEmail = `custom.${Date.now()}@gmail.com`;
      const editLoginRes = await updateAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${c1.id}`, cookieAdmin, {
          method: "PATCH",
          body: { loginId: customLogin, email: customEmail },
        }),
        { params: Promise.resolve({ id: c1.id }) }
      );
      expect(editLoginRes.status).toBe(200);
      expect((await editLoginRes.json()).user.loginId).toBe(customLogin);

      // User can sign in with EITHER their Login ID (username) OR their Email ID
      const byEmailLogin = await loginRoute(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.8.${Math.random()}` },
          body: JSON.stringify({ loginId: customEmail.toUpperCase(), password: "TempPass@123" }),
        })
      );
      expect(byEmailLogin.status).toBe(200);
      expect((await byEmailLogin.json()).user.id).toBe(c1.id);

      const byUsernameLogin = await loginRoute(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.7.${Math.random()}` },
          body: JSON.stringify({ loginId: customLogin.toLowerCase(), password: "TempPass@123" }),
        })
      );
      expect(byUsernameLogin.status).toBe(200);
      expect((await byUsernameLogin.json()).user.loginId).toBe(customLogin);

      // Cleanup created test users
      await prisma.user.deleteMany({ where: { id: { in: [c1.id, c2.id] } } });
    });

    it("allows more than 10 active managers and enforces MAX_MANAGERS = 50", async () => {
      expect(MAX_MANAGERS).toBe(50);
      const existingActiveCount = await prisma.user.count({
        where: { role: "MANAGER", isActive: true },
      });
      const toCreate = MAX_MANAGERS - existingActiveCount;
      const tempIds: string[] = [];
      try {
        const hash = await bcrypt.hash("TempPass@123", 10);
        for (let i = 0; i < toCreate; i++) {
          const lid = `LimitTestMgr${Date.now()}${i}`;
          const m = await prisma.user.create({
            data: {
              name: `Limit Test Mgr ${i}`,
              loginId: lid,
              loginIdLower: lid.toLowerCase(),
              passwordHash: hash,
              role: "MANAGER",
              isActive: true,
              mustChangePassword: false,
            },
          });
          tempIds.push(m.id);
        }

        const totalActiveNow = await prisma.user.count({
          where: { role: "MANAGER", isActive: true },
        });
        expect(totalActiveNow).toBe(50);

        const overLimitRes = await createAdminUserRoute(
          makeAuthReq("http://localhost/api/admin/users", cookieAdmin, {
            method: "POST",
            body: {
              name: `Manager Over Limit ${Date.now()}`,
              password: "TempPass@123",
              role: "MANAGER",
            },
          })
        );
        expect(overLimitRes.status).toBe(400);
        const errJson = await overLimitRes.json();
        expect(errJson.error).toContain("50");
      } finally {
        if (tempIds.length > 0) {
          await prisma.user.deleteMany({ where: { id: { in: tempIds } } });
        }
      }
    });

    it("creates, edits, and deletes users and old managers safely", async () => {
      // 1. Create a worker via Admin POST API
      const createRes = await createAdminUserRoute(
        makeAuthReq("http://localhost/api/admin/users", cookieAdmin, {
          method: "POST",
          body: {
            name: "CRUD Temp Worker",
            loginId: "CrudTempWorker",
            password: "TempPass@123",
            role: "WORKER",
            mobile: "9999900001",
            employeeId: "AND-999",
            managerId: managerAId,
          },
        })
      );
      expect(createRes.status).toBe(201);
      const createdJson = await createRes.json();
      const tempWorkerId = createdJson.user.id as string;

      // 2. Edit user details via Admin PATCH API
      const editRes = await updateAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${tempWorkerId}`, cookieAdmin, {
          method: "PATCH",
          body: {
            name: "CRUD Edited Worker",
            loginId: "CrudEditedWorker",
            email: "crud.worker@gmail.com",
            mobile: "9999900002",
            employeeId: "AND-998",
            isActive: true,
          },
        }),
        { params: Promise.resolve({ id: tempWorkerId }) }
      );
      expect(editRes.status).toBe(200);
      const editedJson = await editRes.json();
      expect(editedJson.user.name).toBe("CRUD Edited Worker");
      expect(editedJson.user.loginId).toBe("CrudEditedWorker");
      expect(editedJson.user.email).toBe("crud.worker@gmail.com");

      // 3. Delete worker via Admin DELETE API
      const delWorkerRes = await deleteAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${tempWorkerId}`, cookieAdmin, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: tempWorkerId }) }
      );
      expect(delWorkerRes.status).toBe(200);
      const deletedLookup = await prisma.user.findUnique({ where: { id: tempWorkerId } });
      expect(deletedLookup).toBeNull();

      // 4. Create an old manager, edit them, then delete them via Admin CRUD APIs
      const hash = await bcrypt.hash(testPassword, 10);
      const oldLid = `OldMgr${Date.now()}`;
      const oldManager = await prisma.user.create({
        data: {
          name: "Old Manager To Remove",
          loginId: oldLid,
          loginIdLower: oldLid.toLowerCase(),
          passwordHash: hash,
          role: "MANAGER",
          isActive: false,
          mustChangePassword: false,
        },
      });

      const editMgrRes = await updateAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${oldManager.id}`, cookieAdmin, {
          method: "PATCH",
          body: { name: "Old Manager Edited", employeeId: "HLM-OLD-01" },
        }),
        { params: Promise.resolve({ id: oldManager.id }) }
      );
      expect(editMgrRes.status).toBe(200);
      expect((await editMgrRes.json()).user.name).toBe("Old Manager Edited");

      const delMgrRes = await deleteAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${oldManager.id}`, cookieAdmin, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: oldManager.id }) }
      );
      expect(delMgrRes.status).toBe(200);
      expect(await prisma.user.findUnique({ where: { id: oldManager.id } })).toBeNull();

      // 5. Self-delete is blocked (400) and deleting manager with signed approvals returns 409
      const selfDelRes = await deleteAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${adminId}`, cookieAdmin, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(selfDelRes.status).toBe(400);

      const activeHistDelRes = await deleteAdminUserRoute(
        makeAuthReq(`http://localhost/api/admin/users/${managerAId}`, cookieAdmin, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: managerAId }) }
      );
      expect(activeHistDelRes.status).toBe(409);
      const histJson = await activeHistDelRes.json();
      expect(histJson.canDeactivate).toBe(true);
    });
  });

  describe("5. Common Manager Login & Cancel Permit with Acknowledgement", () => {
    it("supports single common manager login + manager profile selection", async () => {
      await upsertCommonManagerAuthConfig({
        enabled: true,
        loginId: "Manager",
        password: testPassword,
      });

      const step1 = await loginRoute(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "10.1.1.1" },
          body: JSON.stringify({
            loginId: "  manager  ",
            password: testPassword,
          }),
        })
      );
      expect(step1.status).toBe(200);
      const step1Json = await step1.json();
      expect(step1Json.requiresManagerSelect).toBe(true);
      expect(Array.isArray(step1Json.managers)).toBe(true);
      expect(step1Json.managers.some((m: { id: string }) => m.id === managerAId)).toBe(true);

      const step2 = await selectManagerRoute(
        new Request("http://localhost/api/auth/select-manager", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            challengeToken: step1Json.challengeToken,
            managerId: managerAId,
          }),
        })
      );
      expect(step2.status).toBe(200);
      const step2Json = await step2.json();
      expect(step2Json.ok).toBe(true);
      expect(step2Json.user.id).toBe(managerAId);
      expect(step2Json.user.role).toBe("MANAGER");
    });

    it("enforces cancel permissions, recipient-only single acknowledgement, reminders, and Safety counts", async () => {
      // Create a fresh PENDING_MANAGER permit for Worker A -> Manager A
      const now = new Date();
      const cancelPermit = await prisma.permit.create({
        data: {
          permitNo: `SWP-TEST-CANCEL-${Date.now()}`,
          status: "PENDING_MANAGER",
          createdById: workerAId,
          assignedManagerId: managerAId,
          areaOfWork: "Paint Shop",
          validFrom: new Date(now.getTime() + 60000),
          validTo: new Date(now.getTime() + 4 * 3600000),
          submittedAt: now,
          workTypes: JSON.stringify(["HOT_WORK"]),
          formData: JSON.stringify(
            permitFormDataSchema.parse({
              contractorName: "Anand",
              hotWork: { controls: ["Fire extinguisher"] },
              contractorDeclaration: { accepted: true, name: "Worker A", signature: "Worker A" },
            })
          ),
          persons: {
            create: [{ name: "Worker Person A", age: 27, signature: "Worker Person A" }],
          },
        },
      });

      // Worker and Manager cannot cancel (403)
      const workerCancelRes = await cancelRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/cancel`, cookieWorkerA, {
          method: "POST",
          body: { reason: "Trying to cancel as worker", password: testPassword },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(workerCancelRes.status).toBe(403);

      const mgrCancelRes = await cancelRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/cancel`, cookieManagerA, {
          method: "POST",
          body: { reason: "Trying to cancel as manager", password: testPassword },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(mgrCancelRes.status).toBe(403);

      // Safety cancels with valid reason & password
      const safetyCancelRes = await cancelRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/cancel`, cookieSafety, {
          method: "POST",
          body: {
            reason: "Gas leak detected near Paint Shop booth, stop work immediately.",
            category: "Fire/gas risk",
            password: testPassword,
          },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(safetyCancelRes.status).toBe(200);
      const cancelledJson = await safetyCancelRes.json();
      expect(cancelledJson.permit.status).toBe("CANCELLED");

      // Cannot approve, extend, or close a CANCELLED permit
      const approveAfterCancel = await decisionRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/decision`, cookieManagerA, {
          method: "POST",
          body: { action: "APPROVE", password: testPassword },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(approveAfterCancel.status).toBe(400);

      const extendAfterCancel = await extendRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/extend`, cookieWorkerA, {
          method: "POST",
          body: {
            newValidTo: new Date(now.getTime() + 6 * 3600000).toISOString(),
            reason: "Need more time",
            eshInformedConfirmed: true,
            mandoSupervisorName: "Sup",
            supervisorMobile: "9999999999",
          },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(extendAfterCancel.status).toBe(400);

      const closeAfterCancel = await closeoutRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/closeout`, cookieWorkerA, {
          method: "POST",
          body: {
            cancelledAndReady: true,
            engineerName: "Eng",
            signature: "Eng",
          },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(closeAfterCancel.status).toBe(400);

      // Worker A and Manager A both see the pending cancellation banner in notifications API
      const notifWorkerA = await notificationsRoute(
        makeAuthReq("http://localhost/api/notifications", cookieWorkerA)
      );
      const notifWorkerJson = await notifWorkerA.json();
      expect(
        notifWorkerJson.pendingCancellations.some(
          (c: { permitId: string }) => c.permitId === cancelPermit.id
        )
      ).toBe(true);

      // Unlisted users (Worker B, Manager B, Safety) CANNOT acknowledge (403)
      const workerBAck = await acknowledgeRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/acknowledge`, cookieWorkerB, {
          method: "POST",
          body: { confirmed: true },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(workerBAck.status).toBe(403);

      const safetyAck = await acknowledgeRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/acknowledge`, cookieSafety, {
          method: "POST",
          body: { confirmed: true },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(safetyAck.status).toBe(403);

      // Backdate cancelledAt by 20 minutes to test 15-minute unacknowledged reminder
      await prisma.permit.update({
        where: { id: cancelPermit.id },
        data: { cancelledAt: new Date(Date.now() - 20 * 60 * 1000) },
      });

      const tickBeforeAck = await runMaintenanceTick();
      expect(tickBeforeAck.cancellationAckRemindersSent).toBe(1);

      // Second tick does NOT re-send reminder
      const tickRepeat = await runMaintenanceTick();
      expect(tickRepeat.cancellationAckRemindersSent).toBe(0);

      // Worker A acknowledges -> succeeds (200) and cannot acknowledge twice (409)
      const workerAAck = await acknowledgeRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/acknowledge`, cookieWorkerA, {
          method: "POST",
          body: { confirmed: true },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(workerAAck.status).toBe(200);

      const workerAAckAgain = await acknowledgeRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/acknowledge`, cookieWorkerA, {
          method: "POST",
          body: { confirmed: true },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(workerAAckAgain.status).toBe(409);

      // After Worker A acknowledged, resetting ackReminderSentAt and running tick does NOT send worker-pending reminder
      await prisma.permit.update({
        where: { id: cancelPermit.id },
        data: { ackReminderSentAt: null },
      });
      const tickAfterWorkerAck = await runMaintenanceTick();
      expect(tickAfterWorkerAck.cancellationAckRemindersSent).toBe(0);

      // Safety counts check: 1 acknowledged (Worker A), 1 pending (Manager A)
      const acksBeforeMgr = await prisma.permitCancellationAck.findMany({
        where: { permitId: cancelPermit.id },
      });
      expect(acksBeforeMgr.filter((a) => a.status === "ACKNOWLEDGED").length).toBe(1);
      expect(acksBeforeMgr.filter((a) => a.status === "PENDING").length).toBe(1);

      // Manual reminder while Manager A still pending succeeds
      const manualRem = await remindAckRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/remind-ack`, cookieSafety, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(manualRem.status).toBe(200);
      expect((await manualRem.json()).pendingCount).toBe(1);

      // Manager A acknowledges -> both acknowledged -> banner clears & manual reminder returns 400
      const mgrAAck = await acknowledgeRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/acknowledge`, cookieManagerA, {
          method: "POST",
          body: { confirmed: true },
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(mgrAAck.status).toBe(200);

      const acksAfterAll = await prisma.permitCancellationAck.findMany({
        where: { permitId: cancelPermit.id },
      });
      expect(acksAfterAll.filter((a) => a.status === "ACKNOWLEDGED").length).toBe(2);
      expect(acksAfterAll.filter((a) => a.status === "PENDING").length).toBe(0);

      const manualRemAfterAll = await remindAckRoute(
        makeAuthReq(`http://localhost/api/permits/${cancelPermit.id}/remind-ack`, cookieSafety, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: cancelPermit.id }) }
      );
      expect(manualRemAfterAll.status).toBe(400);

      // Cancelled PDF generates cleanly
      const fullCancelled = await prisma.permit.findUnique({
        where: { id: cancelPermit.id },
        include: {
          createdBy: { select: { name: true, email: true } },
          assignedManager: { select: { name: true, email: true } },
          cancelledBy: { select: { name: true, email: true } },
          persons: true,
          approvals: { include: { user: { select: { name: true, role: true } } } },
          cancellationAcks: { include: { user: { select: { name: true, email: true, role: true } } } },
        },
      });
      const cancelledPdf = await generatePermitPdf({
        permitNo: fullCancelled!.permitNo,
        status: fullCancelled!.status,
        areaOfWork: fullCancelled!.areaOfWork,
        validFrom: fullCancelled!.validFrom,
        validTo: fullCancelled!.validTo,
        submittedAt: fullCancelled!.submittedAt,
        managerApprovedAt: fullCancelled!.managerApprovedAt,
        safetyApprovedAt: fullCancelled!.safetyApprovedAt,
        hrApprovedAt: fullCancelled!.hrApprovedAt,
        closedAt: fullCancelled!.closedAt,
        cancelledAt: fullCancelled!.cancelledAt,
        cancelledBy: fullCancelled!.cancelledBy,
        cancellationReason: fullCancelled!.cancellationReason,
        cancellationCategory: fullCancelled!.cancellationCategory,
        workTypes: JSON.parse(fullCancelled!.workTypes),
        formData: permitFormDataSchema.parse(JSON.parse(fullCancelled!.formData)),
        createdBy: fullCancelled!.createdBy,
        assignedManager: fullCancelled!.assignedManager,
        persons: fullCancelled!.persons,
        approvals: fullCancelled!.approvals,
        cancellationAcks: fullCancelled!.cancellationAcks,
      });
      expect(cancelledPdf.subarray(0, 4).toString()).toBe("%PDF");

      // Daily backup sends 1 PDF + 1 JSON on active days (and skips quiet days without activity)
      const dailyPdf = await generateDailySummaryPdf({
        dateLabelIST: "07 Dec 2026",
        totalPermitsAllTime: 1,
        todayPermits: [
          {
            permitNo: fullCancelled!.permitNo,
            status: fullCancelled!.status,
            areaOfWork: fullCancelled!.areaOfWork,
            workerName: fullCancelled!.createdBy.name,
            managerName: fullCancelled!.assignedManager.name,
            workTypes: ["HOT_WORK"],
            cancellationReason: fullCancelled!.cancellationReason,
            updatedAt: new Date(),
          },
        ],
        statusCounts: {
          approvedActive: 0,
          pendingManager: 0,
          pendingSafety: 0,
          cancelled: 1,
          closed: 0,
          expired: 0,
        },
      });
      expect(dailyPdf.subarray(0, 4).toString()).toBe("%PDF");

      const prevBackupEmail = process.env.ADMIN_BACKUP_EMAIL;
      delete process.env.ADMIN_BACKUP_EMAIL;
      try {
        const forcedBackup = await runDailyBackupJob({ force: true });
        expect(forcedBackup.ok).toBe(true);
        expect(forcedBackup.skipped).toBe(false);

        const latestBackupEmail = await prisma.outboxEmail.findFirst({
          orderBy: { createdAt: "desc" },
        });
        expect(latestBackupEmail?.to).toBe("praveenjk241999@gmail.com");
        expect(latestBackupEmail?.attachmentNames).toContain("SWP-Daily-Report-");
        expect(latestBackupEmail?.attachmentNames).toContain(".pdf");
        expect(latestBackupEmail?.attachmentNames).toContain("swp-backup-");
        expect(latestBackupEmail?.attachmentNames).toContain(".json");

        // Quiet day check (future date with no permits created/updated)
        const quietDay = await runDailyBackupJob({
          now: new Date(Date.now() + 10 * 86400 * 1000),
        });
        expect(quietDay.ok).toBe(true);
        expect(quietDay.skipped).toBe(true);
      } finally {
        if (prevBackupEmail !== undefined) {
          process.env.ADMIN_BACKUP_EMAIL = prevBackupEmail;
        }
      }
    });
  });
});
