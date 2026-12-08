import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { MAX_MANAGERS } from "../src/lib/permit-config";
import {
  generateBaseLoginId,
  normalizeLoginIdForLookup,
  resolveUniqueLoginIdFromSet,
} from "../src/lib/login-id";

const prisma = new PrismaClient();

async function ensureSeedUser(params: {
  name: string;
  passwordHash: string;
  role: "ADMIN" | "MANAGER" | "SAFETY" | "WORKER";
  email?: string | null;
  mobile?: string | null;
  employeeId?: string | null;
  managerId?: string | null;
  mustChangePassword?: boolean;
  takenLoginIds: Set<string>;
  forceUpdateRoleActive?: boolean;
}) {
  const baseLoginId = generateBaseLoginId(params.name);
  const baseLower = normalizeLoginIdForLookup(baseLoginId);

  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { loginIdLower: baseLower },
        ...(params.email ? [{ email: params.email }] : []),
        ...(params.employeeId ? [{ employeeId: params.employeeId }] : []),
      ],
    },
  });

  if (existing) {
    params.takenLoginIds.add(existing.loginIdLower);
    if (params.forceUpdateRoleActive) {
      return prisma.user.update({
        where: { id: existing.id },
        data: {
          role: params.role,
          isActive: true,
          failedLogins: 0,
          lockedUntil: null,
        },
      });
    }
    if (!existing.email && params.email) {
      const emailTaken = await prisma.user.findUnique({ where: { email: params.email } });
      if (!emailTaken) {
        return prisma.user.update({
          where: { id: existing.id },
          data: { email: params.email },
        });
      }
    }
    return existing;
  }

  const loginId = resolveUniqueLoginIdFromSet(baseLoginId, params.takenLoginIds);
  const loginIdLower = normalizeLoginIdForLookup(loginId);
  params.takenLoginIds.add(loginIdLower);

  return prisma.user.create({
    data: {
      name: params.name,
      loginId,
      loginIdLower,
      email: params.email ?? null,
      passwordHash: params.passwordHash,
      role: params.role,
      isActive: true,
      mobile: params.mobile ?? null,
      employeeId: params.employeeId ?? null,
      managerId: params.managerId ?? null,
      mustChangePassword: params.mustChangePassword ?? false,
    },
  });
}

async function main() {
  console.log("Seeding Digital Safe Work Permit System...");

  const demoPasswordHash = await bcrypt.hash("Password@123", 10);

  // 1. Revoke admin access for legacy demo admin@hlmando.local if present
  await prisma.user.updateMany({
    where: { email: "admin@hlmando.local" },
    data: {
      role: "WORKER",
      isActive: false,
    },
  });

  const existingUsers = await prisma.user.findMany({
    select: { loginIdLower: true },
  });
  const takenLoginIds = new Set<string>(existingUsers.map((u) => u.loginIdLower));

  // 1b. Owner Admin Account (ilanchezhian27@gmail.com)
  const ownerAdminHash = await bcrypt.hash("Praveen@24", 10);
  const admin = await ensureSeedUser({
    name: "Ilanchezhian (Admin)",
    email: "ilanchezhian27@gmail.com",
    passwordHash: ownerAdminHash,
    role: "ADMIN",
    employeeId: "HLM-ADM-002",
    mustChangePassword: false,
    takenLoginIds,
    forceUpdateRoleActive: true,
  });

  // 1c. Additional Admin Account (praveenjk241999@gmail.com)
  await ensureSeedUser({
    name: "Praveen (Admin)",
    email: "praveenjk241999@gmail.com",
    passwordHash: ownerAdminHash,
    role: "ADMIN",
    employeeId: "HLM-ADM-003",
    mustChangePassword: false,
    takenLoginIds,
    forceUpdateRoleActive: true,
  });

  // 2. Initial Sample Managers (system supports up to MAX_MANAGERS = 50)
  const managerNames = [
    "Arun Kumar (Assembly HOD)",
    "Vikram Patel (Maintenance HOD)",
    "Suresh Nair (Press Shop Mgr)",
    "Deepak Verma (Paint Shop Mgr)",
    "Karthik Reddy (Utilities Mgr)",
    "Manoj Gupta (Electrical Mgr)",
    "Praveen Joshi (Quality Mgr)",
    "Ramesh Iyer (Warehouse Mgr)",
    "Sanjay Kulkarni (Tool Room Mgr)",
    "Nitin Deshmukh (Facilities Mgr)",
  ];

  const managers = [];
  for (let i = 0; i < managerNames.length; i++) {
    const idx = i + 1;
    const mgr = await ensureSeedUser({
      name: managerNames[i],
      email: null,
      passwordHash: demoPasswordHash,
      role: "MANAGER",
      mobile: `98000001${String(idx).padStart(2, "0")}`,
      employeeId: `HLM-MGR-${String(idx).padStart(3, "0")}`,
      mustChangePassword: false,
      takenLoginIds,
    });
    managers.push(mgr);
  }

  // 3. Safety Employees (ESH)
  const safetyNames = [
    "Ananya Menon (ESH Lead)",
    "Rohan Deshpande (Safety Officer)",
    "Kavita Singh (Environment & Safety)",
    "Deepa Krishnan (Safety Officer)",
    "Arvind Swaminathan (ESH Inspector)",
  ];

  const safetyUsers = [];
  for (let i = 0; i < safetyNames.length; i++) {
    const idx = i + 1;
    const s = await ensureSeedUser({
      name: safetyNames[i],
      email: `safety${idx}@hlmando.local`,
      passwordHash: demoPasswordHash,
      role: "SAFETY",
      mobile: `98000002${String(idx).padStart(2, "0")}`,
      employeeId: `HLM-ESH-${String(idx).padStart(3, "0")}`,
      mustChangePassword: false,
      takenLoginIds,
    });
    safetyUsers.push(s);
  }

  // 4. 15 Workers (Contractor: Anand), distributed across the seeded managers
  const workers = [];
  for (let i = 0; i < 15; i++) {
    const idx = i + 1;
    const assignedManager = managers[i % managers.length];
    const w = await ensureSeedUser({
      name: `Anand Contractor Worker ${idx}`,
      email: null,
      passwordHash: demoPasswordHash,
      role: "WORKER",
      mobile: `98000003${String(idx).padStart(2, "0")}`,
      employeeId: `AND-WRK-${String(idx).padStart(3, "0")}`,
      managerId: assignedManager.id,
      mustChangePassword: false,
      takenLoginIds,
    });
    workers.push(w);
  }

  // 5. Plant Areas
  const areaNames = [
    "Assembly Line 1",
    "Paint Shop",
    "Press Shop",
    "Substation & Electrical Room",
    "Utility & Boiler House",
    "Warehouse & Loading Bay",
    "Roof & Solar Area",
    "ETP / STP Plant",
  ];
  for (const name of areaNames) {
    await prisma.area.upsert({
      where: { name },
      update: {},
      create: { name, isActive: true },
    });
  }

  // 5b. Common Shared Manager Login Configuration
  const existingCommonMgr = await prisma.systemSetting.findUnique({
    where: { key: "common_manager_auth" },
  });
  if (!existingCommonMgr) {
    await prisma.systemSetting.create({
      data: {
        key: "common_manager_auth",
        value: JSON.stringify({
          enabled: true,
          loginId: "Manager",
          passwordHash: demoPasswordHash,
        }),
      },
    });
  } else {
    try {
      const parsed = JSON.parse(existingCommonMgr.value) as {
        enabled?: boolean;
        loginId?: string;
        email?: string;
        passwordHash?: string;
      };
      if (!parsed.loginId || parsed.email?.endsWith(".local")) {
        await prisma.systemSetting.update({
          where: { key: "common_manager_auth" },
          data: {
            value: JSON.stringify({
              enabled: parsed.enabled ?? true,
              loginId:
                parsed.loginId && !parsed.loginId.endsWith(".local")
                  ? parsed.loginId
                  : "Manager",
              passwordHash: parsed.passwordHash || demoPasswordHash,
            }),
          },
        });
      }
    } catch {
      // ignore invalid JSON
    }
  }

  // 6. Seed Sample Permits if none exist
  const existingPermits = await prisma.permit.count();
  if (existingPermits === 0) {
    const now = new Date();
    const inHours = (h: number) => new Date(now.getTime() + h * 3600 * 1000);
    const agoHours = (h: number) => new Date(now.getTime() - h * 3600 * 1000);
    const year = now.getFullYear();

    await prisma.permitSequence.upsert({
      where: { year },
      update: { lastSeq: 7 },
      create: { year, lastSeq: 7 },
    });

    const baseFormData = (overrides?: Record<string, unknown>) =>
      JSON.stringify({
        emergencyContactNo: "100 / +91-9800099999",
        mainGate: "Gate 2 - North Security",
        supervisorMobileNo: "9800000101",
        mandoConcernedPerson: "Arun Kumar",
        contractorsPerson: "Mahesh Yadav",
        contactNumberMobile: "9800000301",
        mandoSupervisorName: "Arun Kumar",
        numberOfPersonsCovered: 2,
        contractorName: "Anand",
        otherWorkTypeText: "",
        workingAtHeight: {
          approxHeightMeters: "4.5",
          hazards: ["Falling of object", "Uneven surface"],
          otherHazard: "",
          controls: ["Secured ladder", "Full body harness", "Area barricading", "Warning signage"],
          otherControl: "",
        },
        excavationWork: {
          approxDepthMeters: "",
          hazards: [],
          otherHazard: "",
          controls: [],
        },
        electricalWork: {
          controls: [],
          maintenanceChecklistConfirmedBy: "",
          maintenanceChecklistConfirmedAt: "",
          eshVerifiedNote: "",
        },
        hotWork: {
          controls: ["Combustible material removal within 10 m area", "Fire extinguisher", "Barricading"],
        },
        ppe: {
          items: ["Helmet", "Safety shoes", "Safety belt (full body)", "Welding glass"],
          handGlovesTypes: ["Chemical resistant"],
          handGlovesOther: "",
        },
        contractorDeclaration: {
          accepted: true,
          name: "Anand Contractor Worker 1",
          signature: "Anand Contractor Worker 1",
          timestamp: agoHours(2).toISOString(),
        },
        ...overrides,
      });

    // Permit 1: PENDING_MANAGER (Worker 1 -> Manager 1)
    const p1 = await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000001`,
        status: "PENDING_MANAGER",
        createdById: workers[0].id,
        assignedManagerId: managers[0].id,
        areaOfWork: "Assembly Line 1",
        validFrom: inHours(1),
        validTo: inHours(7),
        workTypes: JSON.stringify(["WORKING_AT_HEIGHT", "HOT_WORK"]),
        formData: baseFormData(),
        submittedAt: agoHours(1),
        persons: {
          create: [
            { name: "Raju Singh", age: 29, signature: "Raju Singh" },
            { name: "Mohan Das", age: 34, signature: "Mohan Das" },
          ],
        },
      },
    });

    // Permit 2: PENDING_SAFETY (Worker 2 -> Manager 2, already manager-approved)
    const p2 = await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000002`,
        status: "PENDING_SAFETY",
        createdById: workers[1].id,
        assignedManagerId: managers[1].id,
        areaOfWork: "Substation & Electrical Room",
        validFrom: inHours(0.5),
        validTo: inHours(6.5),
        workTypes: JSON.stringify(["ELECTRICAL_WORK"]),
        formData: baseFormData({
          electricalWork: {
            controls: ["Source isolation", "LOTO", "Earthing", "MCB", "ELCB", "Rubber mat below person"],
            maintenanceChecklistConfirmedBy: managers[1].name,
            maintenanceChecklistConfirmedAt: agoHours(0.5).toISOString(),
            eshVerifiedNote: "",
          },
        }),
        submittedAt: agoHours(2),
        managerApprovedAt: agoHours(0.5),
        persons: {
          create: [{ name: "Suresh Electrician", age: 31, signature: "Suresh Electrician" }],
        },
        approvals: {
          create: [
            {
              stage: "MANAGER",
              action: "APPROVE",
              userId: managers[1].id,
              comment: "LOTO verified on LT panel 3",
              signedAt: agoHours(0.5),
              ip: "127.0.0.1",
            },
          ],
        },
      },
    });

    // Permit 3: APPROVED (ACTIVE) (Worker 3 -> Manager 3)
    const p3 = await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000003`,
        status: "APPROVED",
        createdById: workers[2].id,
        assignedManagerId: managers[2].id,
        areaOfWork: "Roof & Solar Area",
        validFrom: agoHours(1),
        validTo: inHours(5),
        workTypes: JSON.stringify(["WORKING_AT_HEIGHT"]),
        formData: baseFormData(),
        submittedAt: agoHours(3),
        managerApprovedAt: agoHours(2),
        safetyApprovedAt: agoHours(1.2),
        persons: {
          create: [
            { name: "Amit Kumar", age: 27, signature: "Amit Kumar" },
            { name: "Dinesh Pal", age: 33, signature: "Dinesh Pal" },
          ],
        },
        approvals: {
          create: [
            {
              stage: "MANAGER",
              action: "APPROVE",
              userId: managers[2].id,
              comment: "Lifeline anchor inspected",
              signedAt: agoHours(2),
              ip: "127.0.0.1",
            },
            {
              stage: "SAFETY",
              action: "APPROVE",
              userId: safetyUsers[0].id,
              comment: "Full body harness & barricading verified",
              signedAt: agoHours(1.2),
              ip: "127.0.0.1",
            },
          ],
        },
      },
    });

    // Permit 4: SENT_BACK (Worker 1 -> Manager 1)
    await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000004`,
        status: "SENT_BACK",
        createdById: workers[0].id,
        assignedManagerId: managers[0].id,
        areaOfWork: "Paint Shop",
        validFrom: inHours(2),
        validTo: inHours(8),
        workTypes: JSON.stringify(["HOT_WORK"]),
        formData: baseFormData(),
        submittedAt: agoHours(4),
        lastActionComment: "Please add fire watcher details and specify exact welding bay.",
        persons: {
          create: [{ name: "Vijay Welder", age: 30, signature: "Vijay Welder" }],
        },
        approvals: {
          create: [
            {
              stage: "MANAGER",
              action: "SEND_BACK",
              userId: managers[0].id,
              comment: "Please add fire watcher details and specify exact welding bay.",
              signedAt: agoHours(3),
              ip: "127.0.0.1",
            },
          ],
        },
      },
    });

    // Permit 5: REJECTED (Worker 4 -> Manager 4)
    await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000005`,
        status: "REJECTED",
        createdById: workers[3].id,
        assignedManagerId: managers[3].id,
        areaOfWork: "Warehouse & Loading Bay",
        validFrom: agoHours(5),
        validTo: inHours(1),
        workTypes: JSON.stringify(["EXCAVATION_WORK"]),
        formData: baseFormData({
          excavationWork: {
            approxDepthMeters: "1.8",
            hazards: ["Electrical cable", "Pipeline"],
            otherHazard: "",
            controls: ["Exact marking of utility", "Area barricading"],
          },
        }),
        submittedAt: agoHours(6),
        lastActionComment: "Underground utility drawing not cleared yet.",
        persons: {
          create: [{ name: "Ramesh Loader", age: 35, signature: "Ramesh Loader" }],
        },
        approvals: {
          create: [
            {
              stage: "MANAGER",
              action: "REJECT",
              userId: managers[3].id,
              comment: "Underground utility drawing not cleared yet.",
              signedAt: agoHours(5.5),
              ip: "127.0.0.1",
            },
          ],
        },
      },
    });

    // Permit 6: CLOSED (Worker 5 -> Manager 5)
    await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000006`,
        status: "CLOSED",
        createdById: workers[4].id,
        assignedManagerId: managers[4].id,
        areaOfWork: "Utility & Boiler House",
        validFrom: agoHours(10),
        validTo: agoHours(4),
        workTypes: JSON.stringify(["HOT_WORK"]),
        formData: baseFormData({
          afterWorkCompletion: {
            cancelledAndReady: true,
            engineerName: "Karthik Reddy (TSG Engineer)",
            signature: "Karthik Reddy",
            completedAt: agoHours(4.2).toISOString(),
          },
        }),
        submittedAt: agoHours(12),
        managerApprovedAt: agoHours(11),
        safetyApprovedAt: agoHours(10.5),
        closedAt: agoHours(4.2),
        persons: {
          create: [{ name: "Sanjay Fitter", age: 32, signature: "Sanjay Fitter" }],
        },
        approvals: {
          create: [
            {
              stage: "MANAGER",
              action: "APPROVE",
              userId: managers[4].id,
              signedAt: agoHours(11),
              ip: "127.0.0.1",
            },
            {
              stage: "SAFETY",
              action: "APPROVE",
              userId: safetyUsers[1].id,
              signedAt: agoHours(10.5),
              ip: "127.0.0.1",
            },
            {
              stage: "CLOSEOUT",
              action: "CLOSE",
              userId: workers[4].id,
              comment: "Work completed and area handed over cleanly",
              signedAt: agoHours(4.2),
              ip: "127.0.0.1",
            },
          ],
        },
      },
    });

    // Permit 7: EXPIRED (Worker 6 -> Manager 6)
    await prisma.permit.create({
      data: {
        permitNo: `SWP-${year}-000007`,
        status: "EXPIRED",
        createdById: workers[5].id,
        assignedManagerId: managers[5].id,
        areaOfWork: "Press Shop",
        validFrom: agoHours(12),
        validTo: agoHours(6),
        workTypes: JSON.stringify(["WORKING_AT_HEIGHT"]),
        formData: baseFormData(),
        submittedAt: agoHours(14),
        managerApprovedAt: agoHours(13),
        safetyApprovedAt: agoHours(12.5),
        expiredAt: agoHours(5.9),
        persons: {
          create: [{ name: "Prakash Rigger", age: 28, signature: "Prakash Rigger" }],
        },
      },
    });

    // Permit 8: DRAFT (Worker 1 -> Manager 1)
    await prisma.permit.create({
      data: {
        permitNo: `DRAFT-${year}-0001`,
        status: "DRAFT",
        createdById: workers[0].id,
        assignedManagerId: managers[0].id,
        areaOfWork: "ETP / STP Plant",
        validFrom: inHours(3),
        validTo: inHours(9),
        workTypes: JSON.stringify(["EXCAVATION_WORK"]),
        formData: baseFormData(),
        persons: {
          create: [{ name: "Raju Singh", age: 29, signature: "Raju Singh" }],
        },
      },
    });

    await prisma.auditLog.createMany({
      data: [
        {
          userId: admin.id,
          action: "SYSTEM_SEED",
          details: JSON.stringify({ message: "Database seeded with demo HL Mando / Anand users & permits" }),
          ip: "127.0.0.1",
        },
        {
          userId: workers[0].id,
          action: "PERMIT_SUBMITTED",
          permitId: p1.id,
          details: JSON.stringify({ permitNo: p1.permitNo }),
          ip: "127.0.0.1",
        },
        {
          userId: managers[1].id,
          action: "MANAGER_APPROVED",
          permitId: p2.id,
          details: JSON.stringify({ permitNo: p2.permitNo }),
          ip: "127.0.0.1",
        },
        {
          userId: safetyUsers[0].id,
          action: "SAFETY_APPROVED",
          permitId: p3.id,
          details: JSON.stringify({ permitNo: p3.permitNo }),
          ip: "127.0.0.1",
        },
      ],
    });
  }

  console.log("Seed completed successfully!");
  console.log(`Manager limit configured: MAX_MANAGERS = ${MAX_MANAGERS}`);
  console.log("Demo Login IDs (Password@123):");
  console.log("  MANAGER: ArunKumar .. NitinDeshmukh (or Common: Manager)");
  console.log("  SAFETY:  AnanyaMenon, RohanDeshpande, KavitaSingh, DeepaKrishnan, ArvindSwaminathan");
  console.log("  WORKER:  AnandContractorWorker1 .. AnandContractorWorker15");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
