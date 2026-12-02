import { redirect } from "next/navigation";
import { getCurrentUser, SessionUser } from "./auth";
import type { UserRole } from "./validation";

export async function requirePageUser(
  allowedRoles?: UserRole[],
  options?: { allowMustChangePassword?: boolean; currentPath?: string }
): Promise<{ user: SessionUser; forbidden: false } | { user: SessionUser; forbidden: true }> {
  const user = await getCurrentUser();
  if (!user) {
    const nextParam = options?.currentPath
      ? `?next=${encodeURIComponent(options.currentPath)}`
      : "";
    redirect(`/login${nextParam}`);
  }

  if (user.mustChangePassword && !options?.allowMustChangePassword) {
    redirect("/change-password");
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return { user, forbidden: true };
  }

  return { user, forbidden: false };
}
