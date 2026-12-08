export const MAX_MANAGERS = 50;

export const PERMIT_CONFIG = {
  // Workflow & Timing (configurable via env)
  get maxValidityHours(): number {
    const val = Number(process.env.MAX_VALIDITY_HOURS ?? 8);
    return Number.isFinite(val) && val > 0 ? val : 8;
  },
  get managerReminderHours(): number {
    const val = Number(process.env.MANAGER_REMINDER_HOURS ?? 4);
    return Number.isFinite(val) && val > 0 ? val : 4;
  },
  get managerEscalationHours(): number {
    const val = Number(process.env.MANAGER_ESCALATION_HOURS ?? 8);
    return Number.isFinite(val) && val > 0 ? val : 8;
  },
  get cancellationAckReminderMinutes(): number {
    const val = Number(process.env.CANCELLATION_ACK_REMINDER_MINUTES ?? 15);
    return Number.isFinite(val) && val > 0 ? val : 15;
  },
  get enableOtp2fa(): boolean {
    return process.env.ENABLE_OTP_2FA === "true";
  },
  get enableHrApproval(): boolean {
    return process.env.ENABLE_HR_APPROVAL === "true";
  },
  maxManagersCount: MAX_MANAGERS,
  sessionInactivityMinutes: 30,
  sessionMaxHours: 12,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  passwordResetExpiryMinutes: 30,
  otpExpiryMinutes: 10,

  // Mandatory Business Validation Rules on Permit Submit (configurable)
  validationRules: {
    requireFullBodyHarnessForHeight: true,
    requireFireExtinguisherForHotWork: true,
    requireDepthForExcavation: true,
    requireElectricalChecklistConfirmationOnApproval: true,
  },
};

export const WORK_TYPES = [
  { key: "WORKING_AT_HEIGHT", label: "Working at Height" },
  { key: "OVERHEAD_CABLE", label: "Overhead cable" },
  { key: "HOT_WORK", label: "Hot Work" },
  { key: "EXCAVATION_WORK", label: "Excavation Work" },
  { key: "ELECTRICAL_WORK", label: "Electrical Work" },
  { key: "OTHER", label: "Other" },
] as const;

export type WorkTypeKey = (typeof WORK_TYPES)[number]["key"];

export const HEIGHT_HAZARDS = [
  "Falling of object",
  "Uneven surface",
  "Manual load handling",
  "Overhead other object",
  "Overhead cable",
  "Fragile roof",
  "High wind",
] as const;

export const HEIGHT_CONTROLS = [
  "Secured ladder",
  "Full body harness",
  "Additional person",
  "Scaffolding with grill",
  "Warning signage",
  "Caution notice",
  "Fall vicinity area free",
  "Lifeline",
  "Area barricading",
] as const;

export const EXCAVATION_HAZARDS = [
  "Electrical cable",
  "Pipeline",
  "Vehicular movement",
  "Lack of space",
  "Wet condition",
  "Falling of object",
  "Falling of debris",
  "Overhead cables",
] as const;

export const EXCAVATION_CONTROLS = [
  "Exact marking of utility",
  "Area barricading",
  "Support/backup person",
  "Signage/indication",
  "Person protection from wet/water",
  "Signalling person",
  "Training to person",
  "Walkway/bridge minimum 1 m",
  "Person away from minimum 1 m during loading/unloading vehicle",
] as const;

export const ELECTRICAL_CONTROLS = [
  "Source isolation",
  "LOTO",
  "Earthing",
  "Caution notice",
  "Rubber mat below person",
  "MCB",
  "ELCB",
  "Electric specific PPE",
  "Hand gloves rated more than the KV rate of load handled",
  "Safety shoes without toe (electric specific)",
] as const;

export const HOT_WORK_CONTROLS = [
  "Combustible material removal within 10 m area",
  "Fire extinguisher",
  "Barricading",
  "Signage",
] as const;

export const PPE_ITEMS = [
  "Helmet",
  "Safety shoes",
  "Electrical safety shoes",
  "Welding glass",
  "Ear plug / ear muff",
  "Solvent mask",
  "Safety belt (full body)",
  "Gum boots",
  "Face shield",
  "Dust mask",
] as const;

export const HAND_GLOVE_OPTIONS = [
  "Chemical resistant",
  "Acid/alkali proof",
  "Paint/thinner",
] as const;

export const CANCELLATION_CATEGORIES = [
  "Unsafe condition found",
  "PPE not followed",
  "Fire/gas risk",
  "Weather",
  "Incident nearby",
  "Other",
] as const;

export type CancellationCategory = (typeof CANCELLATION_CATEGORIES)[number];

export const PERMIT_STATUS_META: Record<
  string,
  { label: string; color: string; bg: string; border: string }
> = {
  DRAFT: {
    label: "Draft",
    color: "text-slate-700",
    bg: "bg-slate-100",
    border: "border-slate-300",
  },
  PENDING_MANAGER: {
    label: "Pending Manager",
    color: "text-amber-800",
    bg: "bg-amber-100",
    border: "border-amber-300",
  },
  PENDING_SAFETY: {
    label: "Pending Safety (ESH)",
    color: "text-blue-800",
    bg: "bg-blue-100",
    border: "border-blue-300",
  },
  PENDING_HR: {
    label: "Pending HR & Admin",
    color: "text-indigo-800",
    bg: "bg-indigo-100",
    border: "border-indigo-300",
  },
  APPROVED: {
    label: "Approved (Active)",
    color: "text-emerald-800",
    bg: "bg-emerald-100",
    border: "border-emerald-300",
  },
  EXTENSION_PENDING: {
    label: "Extension Pending",
    color: "text-purple-800",
    bg: "bg-purple-100",
    border: "border-purple-300",
  },
  SENT_BACK: {
    label: "Sent Back",
    color: "text-orange-800",
    bg: "bg-orange-100",
    border: "border-orange-300",
  },
  REJECTED: {
    label: "Rejected",
    color: "text-red-800",
    bg: "bg-red-100",
    border: "border-red-300",
  },
  EXPIRED: {
    label: "Expired",
    color: "text-rose-900",
    bg: "bg-rose-100",
    border: "border-rose-300",
  },
  CLOSED: {
    label: "Closed",
    color: "text-teal-900",
    bg: "bg-teal-100",
    border: "border-teal-300",
  },
  CANCELLED: {
    label: "Cancelled (Safety Stop)",
    color: "text-red-900",
    bg: "bg-red-100",
    border: "border-red-400",
  },
};
