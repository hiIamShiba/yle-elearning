import { redirect } from "next/navigation";
import { getProfile } from "@/lib/auth/get-profile";
import { getRoleHome } from "@/lib/auth/workspace-home";

/**
 * Signed-in visitors go straight to their role home. Signed-out visitors go to /login.
 */
export default async function HomePage() {
  const profile = await getProfile();
  redirect(profile ? getRoleHome(profile.role) : "/login");
}
