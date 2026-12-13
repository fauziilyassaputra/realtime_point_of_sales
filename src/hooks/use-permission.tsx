import {
  canDeleteRole,
  canWriteModule,
  isGuestRole,
  PermissionModule,
} from "@/constants/role-constant";
import { useAuthStore } from "@/stores/auth-store";

export function usePermission() {
  const role = useAuthStore((state) => state.profile.role);

  return {
    role,
    isGuest: isGuestRole(role),
    canDelete: canDeleteRole(role),
    can: (module: PermissionModule) => canWriteModule(role, module),
  };
}
