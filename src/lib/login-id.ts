/**
 * Generate a base Login ID from a user's full name:
 * - Removes bracketed role titles such as "(ESH Lead)" or "[ESH Lead]"
 * - Keeps capital letters, lowercase letters, and digits
 * - Removes all spaces and special characters
 * Example: "Ananya Menon (ESH Lead)" -> "AnanyaMenon"
 */
export function generateBaseLoginId(fullName: string): string {
  const withoutBrackets = fullName
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ");
  const stripped = withoutBrackets.replace(/[^A-Za-z0-9]/g, "");
  return stripped || "User";
}

export function normalizeLoginIdForLookup(loginId: string): string {
  return loginId.trim().toLowerCase();
}

/**
 * Given a desired base loginId and a set of existing lowercase loginIds,
 * returns the base if available (case-insensitively), or base + 2, base + 3, ...
 */
export function resolveUniqueLoginIdFromSet(
  baseLoginId: string,
  takenLowerIds: Set<string>
): string {
  const cleanBase = baseLoginId.trim() || "User";
  if (!takenLowerIds.has(cleanBase.toLowerCase())) {
    return cleanBase;
  }
  let suffix = 2;
  while (takenLowerIds.has(`${cleanBase}${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${cleanBase}${suffix}`;
}
