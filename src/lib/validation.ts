import { z } from "zod";
import { CANCELLATION_CATEGORIES, PERMIT_CONFIG, WORK_TYPES, WorkTypeKey } from "./permit-config";

export const ROLES = ["WORKER", "MANAGER", "SAFETY", "ADMIN"] as const;
export type UserRole = (typeof ROLES)[number];

export const PERMIT_STATUSES = [
  "DRAFT",
  "PENDING_MANAGER",
  "PENDING_SAFETY",
  "PENDING_HR",
  "APPROVED",
  "CLOSED",
  "SENT_BACK",
  "REJECTED",
  "EXPIRED",
  "EXTENSION_PENDING",
  "CANCELLED",
] as const;
export type PermitStatus = (typeof PERMIT_STATUSES)[number];

export const loginSchema = z
  .object({
    loginId: z.string().trim().max(120).optional(),
    email: z.string().trim().max(120).optional(),
    password: z.string().min(1, "Password is required"),
    otpCode: z.string().trim().optional(),
  })
  .superRefine((val, ctx) => {
    const raw = (val.loginId || val.email || "").trim();
    if (!raw) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Login ID or Email is required",
        path: ["loginId"],
      });
    }
  });

export const verifyOtpSchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().trim().regex(/^\d{6}$/, "6-digit OTP code required"),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .regex(/[A-Z]/, "Must contain at least one uppercase letter")
    .regex(/[a-z]/, "Must contain at least one lowercase letter")
    .regex(/[0-9]/, "Must contain at least one number"),
});

export const optionalEmailSchema = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? null : val),
  z.string().trim().email("Valid email is required").toLowerCase().nullable().optional()
);

export const loginIdFieldSchema = z
  .string()
  .trim()
  .min(2, "Login ID must be at least 2 characters")
  .max(80, "Login ID is too long")
  .regex(
    /^[A-Za-z0-9._-]+$/,
    "Login ID can only contain letters, numbers, dots, underscores, or hyphens (no spaces)"
  );

export const forgotPasswordSchema = z.object({
  loginIdOrEmail: z
    .string()
    .trim()
    .min(2, "Login ID or email is required")
    .max(120),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  token: z.string().min(10, "Invalid reset token"),
  newPassword: changePasswordSchema.shape.newPassword,
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  loginId: z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    loginIdFieldSchema.optional()
  ),
  email: optionalEmailSchema,
  password: changePasswordSchema.shape.newPassword,
  role: z.enum(ROLES),
  mobile: z.string().trim().max(20).optional().or(z.literal("")),
  employeeId: z.string().trim().max(40).optional().or(z.literal("")),
  managerId: z.string().trim().optional().nullable(),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120).optional(),
  loginId: loginIdFieldSchema.optional(),
  email: optionalEmailSchema,
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
  mobile: z.string().trim().max(20).optional().nullable(),
  employeeId: z.string().trim().max(40).optional().nullable(),
  managerId: z.string().trim().optional().nullable(),
  resetPassword: changePasswordSchema.shape.newPassword.optional(),
});

export const permitPersonSchema = z.object({
  name: z.string().trim().min(1, "Person name is required").max(120),
  age: z.coerce.number().int().min(18, "Minimum age is 18").max(75, "Maximum age is 75"),
  signature: z.string().trim().min(1, "Signature is required").max(50000),
});

export const workTypeEnum = z.enum(
  WORK_TYPES.map((w) => w.key) as [WorkTypeKey, ...WorkTypeKey[]]
);

export const permitFormDataSchema = z.object({
  emergencyContactNo: z.string().trim().max(40).default(""),
  mainGate: z.string().trim().max(80).default(""),
  supervisorMobileNo: z.string().trim().max(40).default(""),
  mandoConcernedPerson: z.string().trim().max(120).default(""),
  contractorsPerson: z.string().trim().max(120).default(""),
  contactNumberMobile: z.string().trim().max(40).default(""),
  mandoSupervisorName: z.string().trim().max(120).default(""),
  numberOfPersonsCovered: z.coerce.number().int().min(0).max(500).default(1),
  contractorName: z.string().trim().max(120).default("Anand"),
  otherWorkTypeText: z.string().trim().max(200).default(""),

  workingAtHeight: z
    .object({
      approxHeightMeters: z.string().trim().max(20).default(""),
      hazards: z.array(z.string()).default([]),
      otherHazard: z.string().trim().max(200).default(""),
      controls: z.array(z.string()).default([]),
      otherControl: z.string().trim().max(200).default(""),
    })
    .default({
      approxHeightMeters: "",
      hazards: [],
      otherHazard: "",
      controls: [],
      otherControl: "",
    }),

  excavationWork: z
    .object({
      approxDepthMeters: z.string().trim().max(20).default(""),
      hazards: z.array(z.string()).default([]),
      otherHazard: z.string().trim().max(200).default(""),
      controls: z.array(z.string()).default([]),
    })
    .default({
      approxDepthMeters: "",
      hazards: [],
      otherHazard: "",
      controls: [],
    }),

  electricalWork: z
    .object({
      controls: z.array(z.string()).default([]),
      maintenanceChecklistConfirmedBy: z.string().trim().max(120).default(""),
      maintenanceChecklistConfirmedAt: z.string().trim().max(60).default(""),
      eshVerifiedNote: z.string().trim().max(300).default(""),
    })
    .default({
      controls: [],
      maintenanceChecklistConfirmedBy: "",
      maintenanceChecklistConfirmedAt: "",
      eshVerifiedNote: "",
    }),

  hotWork: z
    .object({
      controls: z.array(z.string()).default([]),
    })
    .default({
      controls: [],
    }),

  ppe: z
    .object({
      items: z.array(z.string()).default([]),
      handGlovesTypes: z.array(z.string()).default([]),
      handGlovesOther: z.string().trim().max(120).default(""),
    })
    .default({
      items: [],
      handGlovesTypes: [],
      handGlovesOther: "",
    }),

  contractorDeclaration: z
    .object({
      accepted: z.boolean().default(false),
      name: z.string().trim().max(120).default(""),
      signature: z.string().trim().max(50000).default(""),
      timestamp: z.string().trim().max(60).default(""),
    })
    .default({
      accepted: false,
      name: "",
      signature: "",
      timestamp: "",
    }),

  afterWorkCompletion: z
    .object({
      cancelledAndReady: z.boolean().default(false),
      engineerName: z.string().trim().max(120).default(""),
      signature: z.string().trim().max(50000).default(""),
      completedAt: z.string().trim().max(60).default(""),
    })
    .optional(),
});

export type PermitFormData = z.infer<typeof permitFormDataSchema>;

export const permitPayloadSchema = z.object({
  assignedManagerId: z.string().trim().min(1, "Assigned manager is required"),
  areaOfWork: z.string().trim().min(1, "Area of work is required").max(160),
  validFrom: z.string().min(1, "Validity start is required"),
  validTo: z.string().min(1, "Validity end is required"),
  workTypes: z.array(workTypeEnum).default([]),
  formData: permitFormDataSchema,
  persons: z.array(permitPersonSchema).default([]),
  action: z.enum(["DRAFT", "SUBMIT"]).default("DRAFT"),
});

export interface BusinessValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePermitForSubmission(input: {
  areaOfWork: string;
  validFrom: Date;
  validTo: Date;
  workTypes: WorkTypeKey[];
  formData: PermitFormData;
  persons: Array<{ name: string; age: number; signature: string }>;
  maxValidityHours?: number;
}): BusinessValidationResult {
  const errors: string[] = [];
  const maxHours = input.maxValidityHours ?? PERMIT_CONFIG.maxValidityHours;

  if (!input.areaOfWork.trim()) {
    errors.push("Area of work is required.");
  }

  if (Number.isNaN(input.validFrom.getTime()) || Number.isNaN(input.validTo.getTime())) {
    errors.push("Valid start and end date/times are required.");
  } else {
    if (input.validTo.getTime() <= input.validFrom.getTime()) {
      errors.push("Validity end time must be after validity start time.");
    }
    const durationHours = (input.validTo.getTime() - input.validFrom.getTime()) / 3600000;
    if (durationHours > maxHours) {
      errors.push(`Maximum permit validity is ${maxHours} hours.`);
    }
  }

  if (!input.formData.contractorName.trim()) {
    errors.push("Contractor name is required.");
  }

  if (input.workTypes.length === 0) {
    errors.push("Select at least one Type of Work.");
  }

  if (input.workTypes.includes("OTHER") && !input.formData.otherWorkTypeText.trim()) {
    errors.push("Please specify details for 'Other' work type.");
  }

  if (input.persons.length === 0) {
    errors.push("Add at least one person in the 'Persons Allowed for Work' table.");
  }

  if (!input.formData.contractorDeclaration.accepted) {
    errors.push("Contractor's declaration must be accepted before submitting.");
  }

  if (!input.formData.contractorDeclaration.name.trim()) {
    errors.push("Contractor declaration name is required.");
  }

  if (!input.formData.contractorDeclaration.signature.trim()) {
    errors.push("Contractor declaration signature is required.");
  }

  // Configurable business rules
  if (
    PERMIT_CONFIG.validationRules.requireFullBodyHarnessForHeight &&
    input.workTypes.includes("WORKING_AT_HEIGHT") &&
    !input.formData.workingAtHeight.controls.includes("Full body harness")
  ) {
    errors.push(
      "Working at Height requires 'Full body harness' to be checked under controls."
    );
  }

  if (
    PERMIT_CONFIG.validationRules.requireFireExtinguisherForHotWork &&
    input.workTypes.includes("HOT_WORK") &&
    !input.formData.hotWork.controls.includes("Fire extinguisher")
  ) {
    errors.push("Hot Work requires 'Fire extinguisher' to be checked under controls.");
  }

  if (
    PERMIT_CONFIG.validationRules.requireDepthForExcavation &&
    input.workTypes.includes("EXCAVATION_WORK")
  ) {
    const depth = Number(input.formData.excavationWork.approxDepthMeters);
    if (!input.formData.excavationWork.approxDepthMeters.trim() || Number.isNaN(depth) || depth <= 0) {
      errors.push("Excavation Work requires an approximate depth (meters > 0).");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export const approvalActionSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "SEND_BACK"]),
  comment: z.string().trim().max(1000).optional(),
  password: z.string().optional(),
  otpCode: z.string().trim().optional(),
  electricalChecklistConfirmed: z.boolean().optional(),
  extraSafetyNotes: z.string().trim().max(1000).optional(),
});

export const closeoutSchema = z.object({
  cancelledAndReady: z.literal(true, {
    error: "Completion declaration must be confirmed.",
  }),
  engineerName: z.string().trim().min(2, "Engineer / process owner name is required").max(120),
  signature: z.string().trim().min(1, "Signature is required").max(50000),
});

export const extensionRequestSchema = z.object({
  newValidTo: z.string().min(1, "New validity end time is required"),
  reason: z.string().trim().min(5, "Extension reason is required").max(500),
  eshInformedConfirmed: z.literal(true, {
    error: "You must confirm that the extension process was informed to ESH.",
  }),
  mandoSupervisorName: z.string().trim().min(2, "Mando supervisor name is required").max(120),
  supervisorMobile: z.string().trim().min(6, "Supervisor mobile is required").max(30),
});

export const reassignPermitSchema = z.object({
  newManagerId: z.string().trim().min(1, "New manager is required"),
  reason: z.string().trim().min(5, "Reason for reassignment is required").max(500),
});

export const cancelPermitSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, "Reason for cancellation must be at least 10 characters")
    .max(1000),
  category: z.enum(CANCELLATION_CATEGORIES).optional().or(z.literal("")),
  password: z.string().optional(),
  otpCode: z.string().trim().optional(),
});

export const acknowledgeCancellationSchema = z.object({
  confirmed: z.literal(true, {
    error: "You must confirm that all work under this permit has stopped.",
  }),
});

export const selectCommonManagerSchema = z.object({
  challengeToken: z.string().min(1),
  managerId: z.string().min(1, "Please select your manager profile"),
});

export const commonManagerConfigSchema = z.object({
  enabled: z.boolean(),
  loginId: loginIdFieldSchema,
  password: changePasswordSchema.shape.newPassword.optional().or(z.literal("")),
});
