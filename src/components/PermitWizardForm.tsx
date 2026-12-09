"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ELECTRICAL_CONTROLS,
  EXCAVATION_CONTROLS,
  EXCAVATION_HAZARDS,
  HAND_GLOVE_OPTIONS,
  HEIGHT_CONTROLS,
  HEIGHT_HAZARDS,
  HOT_WORK_CONTROLS,
  PERMIT_CONFIG,
  PPE_ITEMS,
  WORK_TYPES,
  WorkTypeKey,
} from "@/lib/permit-config";
import type { PermitFormData } from "@/lib/validation";
import { toISTDateTimeLocalValue } from "@/lib/timezone";
import { SignaturePad } from "./SignaturePad";
import { AlertCircle, CheckCircle2, Plus, Trash2, ChevronLeft, ChevronRight, Send, Save } from "lucide-react";

interface MetaOption {
  id: string;
  name: string;
  email?: string | null;
  mobile?: string | null;
}

export interface InitialPermitValues {
  id?: string;
  permitNo?: string;
  assignedManagerId: string;
  areaOfWork: string;
  validFrom: string;
  validTo: string;
  workTypes: WorkTypeKey[];
  formData: PermitFormData;
  persons: Array<{ name: string; age: number; signature: string }>;
}

const STEP_TITLES = [
  "1. General & Validity",
  "2. Work Type & Hazards",
  "3. PPE Required",
  "4. Persons Allowed",
  "5. Declaration",
  "6. Review & Submit",
];

function defaultDates() {
  const now = new Date();
  const end = new Date(now.getTime() + 6 * 3600 * 1000);
  return {
    from: toISTDateTimeLocalValue(now),
    to: toISTDateTimeLocalValue(end),
  };
}

export function PermitWizardForm({
  areas,
  managers,
  defaultManagerId,
  workerName,
  initial,
}: {
  areas: MetaOption[];
  managers: MetaOption[];
  defaultManagerId: string;
  workerName: string;
  initial?: InitialPermitValues;
}) {
  const router = useRouter();
  const dates = defaultDates();

  void areas;
  const [step, setStep] = useState(0);
  const [assignedManagerId, setAssignedManagerId] = useState(
    initial?.assignedManagerId || defaultManagerId || managers[0]?.id || ""
  );
  const [areaOfWork, setAreaOfWork] = useState(initial?.areaOfWork || "");
  const [validFrom, setValidFrom] = useState(initial?.validFrom || dates.from);
  const [validTo, setValidTo] = useState(initial?.validTo || dates.to);
  const [workTypes, setWorkTypes] = useState<WorkTypeKey[]>(initial?.workTypes || []);

  const [formData, setFormData] = useState<PermitFormData>(
    initial?.formData ?? {
      emergencyContactNo: "",
      mainGate: "",
      supervisorMobileNo: "",
      mandoConcernedPerson: "",
      contractorsPerson: "",
      contactNumberMobile: "",
      mandoSupervisorName: "",
      numberOfPersonsCovered: 1,
      contractorName: "",
      otherWorkTypeText: "",
      workingAtHeight: {
        approxHeightMeters: "",
        hazards: [],
        otherHazard: "",
        controls: [],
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
      hotWork: { controls: [] },
      ppe: { items: ["Helmet", "Safety shoes"], handGlovesTypes: [], handGlovesOther: "" },
      contractorDeclaration: {
        accepted: false,
        name: workerName,
        signature: "",
        timestamp: "",
      },
    }
  );

  const [persons, setPersons] = useState<Array<{ name: string; age: number; signature: string }>>(
    initial?.persons?.length ? initial.persons : [{ name: workerName, age: 28, signature: "" }]
  );

  const [error, setError] = useState("");
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const toggleArrayItem = (arr: string[], item: string) =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  const toggleWorkType = (wt: WorkTypeKey) => {
    setWorkTypes((prev) =>
      prev.includes(wt) ? prev.filter((x) => x !== wt) : [...prev, wt]
    );
  };

  const handleSaveOrSubmit = async (action: "DRAFT" | "SUBMIT") => {
    setError("");
    setValidationErrors([]);
    setSaving(true);
    try {
      const payload = {
        assignedManagerId,
        areaOfWork,
        validFrom,
        validTo,
        workTypes,
        formData: {
          ...formData,
          numberOfPersonsCovered: persons.length || formData.numberOfPersonsCovered,
        },
        persons,
        action,
      };

      const url = initial?.id ? `/api/permits/${initial.id}` : "/api/permits";
      const method = initial?.id ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save permit.");
        if (Array.isArray(data.validationErrors)) {
          setValidationErrors(data.validationErrors);
        }
        return;
      }

      router.push(`/permits/${data.permit.id}`);
      router.refresh();
    } catch {
      setError("Network error while saving permit.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-blue-700">
              HL Mando
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              {initial?.id ? `Edit Permit (${initial.permitNo})` : "New Safe Work Permit"}
            </h1>
          </div>
          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
            Step {step + 1} of {STEP_TITLES.length}
          </span>
        </div>

        {/* Stepper pills */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
          {STEP_TITLES.map((title, idx) => (
            <button
              key={title}
              type="button"
              onClick={() => setStep(idx)}
              className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-left text-xs font-semibold transition ${step === idx
                ? "border-blue-600 bg-blue-600 text-white"
                : idx < step
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
            >
              {title}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <div className="flex items-start gap-2 font-semibold">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          {validationErrors.length > 0 && (
            <ul className="mt-2 list-disc pl-7 text-xs space-y-1">
              {validationErrors.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Step Content */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        {step === 0 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900">A. Header & General Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Assigned Manager (Approver) *
                </label>
                <select
                  value={assignedManagerId}
                  onChange={(e) => setAssignedManagerId(e.target.value)}
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Area of Work *
                </label>
                <input
                  type="text"
                  placeholder="Enter area of work"
                  value={areaOfWork}
                  onChange={(e) => setAreaOfWork(e.target.value)}
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Validity From (IST) *
                </label>
                <input
                  type="datetime-local"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Validity To (IST — max {PERMIT_CONFIG.maxValidityHours}h) *
                </label>
                <input
                  type="datetime-local"
                  value={validTo}
                  onChange={(e) => setValidTo(e.target.value)}
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Contractor Name *
                </label>
                <input
                  type="text"
                  placeholder="Enter contractor name"
                  value={formData.contractorName}
                  onChange={(e) =>
                    setFormData({ ...formData, contractorName: e.target.value })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Emergency Contact Number
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="Enter numbers only"
                  value={formData.emergencyContactNo}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      emergencyContactNo: e.target.value.replace(/\D/g, ""),
                    })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Main Gate
                </label>
                <input
                  type="text"
                  placeholder="Enter main gate"
                  value={formData.mainGate}
                  onChange={(e) => setFormData({ ...formData, mainGate: e.target.value })}
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Supervisor Mobile No
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="Enter numbers only"
                  value={formData.supervisorMobileNo}
                  onChange={(e) =>
                    setFormData({ ...formData, supervisorMobileNo: e.target.value.replace(/\D/g, "") })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Mando Concerned Person
                </label>
                <input
                  type="text"
                  value={formData.mandoConcernedPerson}
                  onChange={(e) =>
                    setFormData({ ...formData, mandoConcernedPerson: e.target.value })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Supervisor Name
                </label>
                <input
                  type="text"
                  placeholder="Enter supervisor name"
                  value={formData.contractorsPerson}
                  onChange={(e) =>
                    setFormData({ ...formData, contractorsPerson: e.target.value })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  Contact Number (Mobile)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="Enter numbers only"
                  value={formData.contactNumberMobile}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      contactNumberMobile: e.target.value.replace(/\D/g, ""),
                    })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  ESIC / INSURANCE NO
                </label>
                <input
                  type="text"
                  value={formData.mandoSupervisorName}
                  onChange={(e) =>
                    setFormData({ ...formData, mandoSupervisorName: e.target.value })
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">B. Type of Work (Select all that apply) *</h2>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                {WORK_TYPES.map((wt) => {
                  const active = workTypes.includes(wt.key);
                  return (
                    <label
                      key={wt.key}
                      className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm font-semibold transition ${active
                        ? "border-blue-600 bg-blue-50 text-blue-900"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        }`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleWorkType(wt.key)}
                        className="h-5 w-5 accent-blue-600"
                      />
                      <span>{wt.label}</span>
                    </label>
                  );
                })}
              </div>
              {workTypes.includes("OTHER") && (
                <div className="mt-3">
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                    Specify Other Work Type *
                  </label>
                  <input
                    type="text"
                    value={formData.otherWorkTypeText}
                    onChange={(e) =>
                      setFormData({ ...formData, otherWorkTypeText: e.target.value })
                    }
                    placeholder="Describe other work..."
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}
            </div>

            {/* C. WORKING AT HEIGHT */}
            {workTypes.includes("WORKING_AT_HEIGHT") && (
              <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">C. WORKING AT HEIGHT</h3>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Approx height (meters):
                    </label>
                    <input
                      type="text"
                      value={formData.workingAtHeight.approxHeightMeters}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          workingAtHeight: {
                            ...formData.workingAtHeight,
                            approxHeightMeters: e.target.value,
                          },
                        })
                      }
                      placeholder="e.g. 4.5"
                      className="min-h-[38px] w-24 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-bold uppercase text-slate-700">Hazards</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {HEIGHT_HAZARDS.map((item) => (
                      <label key={item} className="flex items-center gap-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={formData.workingAtHeight.hazards.includes(item)}
                          onChange={() =>
                            setFormData({
                              ...formData,
                              workingAtHeight: {
                                ...formData.workingAtHeight,
                                hazards: toggleArrayItem(formData.workingAtHeight.hazards, item),
                              },
                            })
                          }
                          className="h-4 w-4 accent-blue-600"
                        />
                        <span>{item}</span>
                      </label>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Other hazard..."
                    value={formData.workingAtHeight.otherHazard}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        workingAtHeight: {
                          ...formData.workingAtHeight,
                          otherHazard: e.target.value,
                        },
                      })
                    }
                    className="mt-2 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>

                <div>
                  <div className="mb-2 text-xs font-bold uppercase text-slate-700">
                    Controls (Full body harness is mandatory)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {HEIGHT_CONTROLS.map((item) => (
                      <label key={item} className="flex items-center gap-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={formData.workingAtHeight.controls.includes(item)}
                          onChange={() =>
                            setFormData({
                              ...formData,
                              workingAtHeight: {
                                ...formData.workingAtHeight,
                                controls: toggleArrayItem(formData.workingAtHeight.controls, item),
                              },
                            })
                          }
                          className="h-4 w-4 accent-blue-600"
                        />
                        <span className={item === "Full body harness" ? "font-bold text-slate-900" : ""}>
                          {item} {item === "Full body harness" ? "*" : ""}
                        </span>
                      </label>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Other specific control..."
                    value={formData.workingAtHeight.otherControl}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        workingAtHeight: {
                          ...formData.workingAtHeight,
                          otherControl: e.target.value,
                        },
                      })
                    }
                    className="mt-2 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              </div>
            )}

            {/* D. EXCAVATION WORK */}
            {workTypes.includes("EXCAVATION_WORK") && (
              <div className="space-y-4 rounded-xl border border-orange-200 bg-orange-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">D. EXCAVATION WORK</h3>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Approx depth (meters) *:
                    </label>
                    <input
                      type="text"
                      value={formData.excavationWork.approxDepthMeters}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          excavationWork: {
                            ...formData.excavationWork,
                            approxDepthMeters: e.target.value,
                          },
                        })
                      }
                      placeholder="e.g. 1.5"
                      className="min-h-[38px] w-24 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-bold uppercase text-slate-700">Hazards</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {EXCAVATION_HAZARDS.map((item) => (
                      <label key={item} className="flex items-center gap-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={formData.excavationWork.hazards.includes(item)}
                          onChange={() =>
                            setFormData({
                              ...formData,
                              excavationWork: {
                                ...formData.excavationWork,
                                hazards: toggleArrayItem(formData.excavationWork.hazards, item),
                              },
                            })
                          }
                          className="h-4 w-4 accent-blue-600"
                        />
                        <span>{item}</span>
                      </label>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Other hazard..."
                    value={formData.excavationWork.otherHazard}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        excavationWork: {
                          ...formData.excavationWork,
                          otherHazard: e.target.value,
                        },
                      })
                    }
                    className="mt-2 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>

                <div>
                  <div className="mb-2 text-xs font-bold uppercase text-slate-700">Controls</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {EXCAVATION_CONTROLS.map((item) => (
                      <label key={item} className="flex items-center gap-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={formData.excavationWork.controls.includes(item)}
                          onChange={() =>
                            setFormData({
                              ...formData,
                              excavationWork: {
                                ...formData.excavationWork,
                                controls: toggleArrayItem(formData.excavationWork.controls, item),
                              },
                            })
                          }
                          className="h-4 w-4 accent-blue-600"
                        />
                        <span>{item}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* E. ELECTRICAL WORK */}
            {workTypes.includes("ELECTRICAL_WORK") && (
              <div className="space-y-3 rounded-xl border border-yellow-300 bg-yellow-50/50 p-4">
                <h3 className="text-base font-bold text-slate-900">E. ELECTRICAL WORK</h3>
                <p className="rounded-lg border border-yellow-300 bg-yellow-100/80 px-3 py-2 text-xs font-semibold text-yellow-900">
                  Note: Checklist specific to electric work to be filled by concerned maintenance engineer and verified by ESH.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {ELECTRICAL_CONTROLS.map((item) => (
                    <label key={item} className="flex items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={formData.electricalWork.controls.includes(item)}
                        onChange={() =>
                          setFormData({
                            ...formData,
                            electricalWork: {
                              ...formData.electricalWork,
                              controls: toggleArrayItem(formData.electricalWork.controls, item),
                            },
                          })
                        }
                        className="h-4 w-4 accent-blue-600"
                      />
                      <span>{item}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* F. HOT WORK */}
            {workTypes.includes("HOT_WORK") && (
              <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/40 p-4">
                <h3 className="text-base font-bold text-slate-900">
                  F. HOT WORK (welding, gas cutting, grinding, or any work generating spark)
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {HOT_WORK_CONTROLS.map((item) => (
                    <label key={item} className="flex items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={formData.hotWork.controls.includes(item)}
                        onChange={() =>
                          setFormData({
                            ...formData,
                            hotWork: {
                              controls: toggleArrayItem(formData.hotWork.controls, item),
                            },
                          })
                        }
                        className="h-4 w-4 accent-blue-600"
                      />
                      <span className={item === "Fire extinguisher" ? "font-bold text-slate-900" : ""}>
                        {item} {item === "Fire extinguisher" ? "*" : ""}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-slate-900">G. PPE TO BE USED DURING WORK</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
              {PPE_ITEMS.map((item) => {
                const active = formData.ppe.items.includes(item);
                return (
                  <label
                    key={item}
                    className={`flex min-h-[46px] cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm font-medium ${active ? "border-blue-600 bg-blue-50" : "border-slate-200 bg-slate-50"
                      }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() =>
                        setFormData({
                          ...formData,
                          ppe: {
                            ...formData.ppe,
                            items: toggleArrayItem(formData.ppe.items, item),
                          },
                        })
                      }
                      className="h-4 w-4 accent-blue-600"
                    />
                    <span>{item}</span>
                  </label>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-2 text-xs font-bold uppercase text-slate-700">
                Hand Gloves (Sub-options)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {HAND_GLOVE_OPTIONS.map((opt, i) => (
                  <label key={opt} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={formData.ppe.handGlovesTypes.includes(opt)}
                      onChange={() =>
                        setFormData({
                          ...formData,
                          ppe: {
                            ...formData.ppe,
                            handGlovesTypes: toggleArrayItem(formData.ppe.handGlovesTypes, opt),
                          },
                        })
                      }
                      className="h-4 w-4 accent-blue-600"
                    />
                    <span>
                      {i + 1}. {opt}
                    </span>
                  </label>
                ))}
              </div>
              <input
                type="text"
                placeholder="Other hand gloves..."
                value={formData.ppe.handGlovesOther}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    ppe: { ...formData.ppe, handGlovesOther: e.target.value },
                  })
                }
                className="mt-3 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                H. PERSONS ALLOWED FOR WORK ({persons.length})
              </h2>
              <button
                type="button"
                onClick={() =>
                  setPersons((prev) => [...prev, { name: "", age: 25, signature: "" }])
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" /> Add Person
              </button>
            </div>

            <div className="space-y-4">
              {persons.map((p, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-600">
                      Person #{idx + 1}
                    </span>
                    {persons.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPersons((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => {
                          const next = [...persons];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setPersons(next);
                        }}
                        placeholder="Worker full name"
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Age (18-75) *
                      </label>
                      <input
                        type="number"
                        min={18}
                        max={75}
                        value={p.age}
                        onChange={(e) => {
                          const next = [...persons];
                          next[idx] = { ...next[idx], age: Number(e.target.value) };
                          setPersons(next);
                        }}
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      />
                    </div>
                  </div>
                  <SignaturePad
                    value={p.signature}
                    onChange={(sig) => {
                      const next = [...persons];
                      next[idx] = { ...next[idx], signature: sig };
                      setPersons(next);
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900">I. Contractor&apos;s Declaration</h2>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-800">
                &ldquo;I have understood all the instructions and procedures to be followed during work.&rdquo;
              </p>
              <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-300 bg-white p-3">
                <input
                  type="checkbox"
                  checked={formData.contractorDeclaration.accepted}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      contractorDeclaration: {
                        ...formData.contractorDeclaration,
                        accepted: e.target.checked,
                        timestamp: e.target.checked ? new Date().toISOString() : "",
                      },
                    })
                  }
                  className="h-5 w-5 accent-blue-600"
                />
                <span className="text-sm font-bold text-slate-900">
                  I accept and confirm this declaration *
                </span>
              </label>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                Contractor Representative Name *
              </label>
              <input
                type="text"
                value={formData.contractorDeclaration.name}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    contractorDeclaration: {
                      ...formData.contractorDeclaration,
                      name: e.target.value,
                    },
                  })
                }
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            <SignaturePad
              label="Contractor Signature *"
              value={formData.contractorDeclaration.signature}
              onChange={(sig) =>
                setFormData({
                  ...formData,
                  contractorDeclaration: {
                    ...formData.contractorDeclaration,
                    signature: sig,
                  },
                })
              }
            />
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Review & Submit Permit</h2>
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <span className="text-xs font-bold text-slate-500">Area of Work</span>
                <div className="font-semibold text-slate-900">{areaOfWork || "-"}</div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-500">Assigned Manager</span>
                <div className="font-semibold text-slate-900">
                  {managers.find((m) => m.id === assignedManagerId)?.name || "-"}
                </div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-500">Validity (IST)</span>
                <div className="font-semibold text-slate-900">
                  {validFrom.replace("T", " ")} → {validTo.replace("T", " ")}
                </div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-500">Work Types</span>
                <div className="font-semibold text-slate-900">
                  {workTypes.length > 0 ? workTypes.join(", ") : "None selected"}
                </div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-500">Persons Covered</span>
                <div className="font-semibold text-slate-900">{persons.length} person(s)</div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-500">Declaration</span>
                <div className="font-semibold text-slate-900">
                  {formData.contractorDeclaration.accepted ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> Accepted
                    </span>
                  ) : (
                    <span className="text-red-600">Not accepted yet</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveOrSubmit("DRAFT")}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
              >
                <Save className="h-4 w-4" /> Save as Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveOrSubmit("SUBMIT")}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-emerald-700 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Send className="h-4 w-4" /> {saving ? "Submitting..." : "Submit for Manager Approval"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Navigation */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          className="inline-flex min-h-[46px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" /> Previous
        </button>

        {step < STEP_TITLES.length - 1 && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(STEP_TITLES.length - 1, s + 1))}
            className="inline-flex min-h-[46px] items-center gap-1 rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800"
          >
            Next <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
