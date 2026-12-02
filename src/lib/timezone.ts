export const DISPLAY_TIMEZONE = "Asia/Kolkata";

/**
 * Formats a UTC Date or ISO string in Asia/Kolkata (IST) for UI, emails, and PDFs.
 */
export function formatIST(
  dateInput: Date | string | null | undefined,
  options?: { dateOnly?: boolean; timeOnly?: boolean; withSeconds?: boolean }
): string {
  if (!dateInput) return "-";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "-";

  if (options?.dateOnly) {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: DISPLAY_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  if (options?.timeOnly) {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: DISPLAY_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      second: options.withSeconds ? "2-digit" : undefined,
      hour12: true,
    }).format(date);
  }

  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: DISPLAY_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: options?.withSeconds ? "2-digit" : undefined,
      hour12: true,
    }).format(date) + " IST"
  );
}

/**
 * Converts a Date (UTC) into an HTML datetime-local input string in Asia/Kolkata (YYYY-MM-DDTHH:mm).
 */
export function toISTDateTimeLocalValue(dateInput: Date | string | null | undefined): string {
  if (!dateInput) return "";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DISPLAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/**
 * Parses a datetime-local string entered by a user in IST (Asia/Kolkata) or an ISO string with offset into a UTC Date.
 */
export function parseISTInputToUTC(value: string): Date {
  const trimmed = value.trim();
  // If it already includes timezone info (Z or +HH:MM / -HH:MM), parse directly
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(trimmed);
  }
  // Treat naive datetime-local (YYYY-MM-DDTHH:mm or YYYY-MM-DD HH:mm) as Asia/Kolkata (+05:30)
  const normalized = trimmed.replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(normalized)) {
    const withSeconds = normalized.length === 16 ? `${normalized}:00` : normalized;
    return new Date(`${withSeconds}+05:30`);
  }
  return new Date(trimmed);
}

export function formatWaitingDuration(fromDate: Date | string | null | undefined, now = new Date()): string {
  if (!fromDate) return "-";
  const start = typeof fromDate === "string" ? new Date(fromDate) : fromDate;
  const diffMs = Math.max(0, now.getTime() - start.getTime());
  const totalMins = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  return `${mins}m`;
}
