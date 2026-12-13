import { ROLE_LIST } from "./auth-constant";

export const USER_ROLE = {
  ADMIN: "admin",
  KITCHEN: "kitchen",
  CASHIER: "cashier",
  GUEST: "guest",
} as const;

// role yang boleh dipilih admin ketika membuat user baru
export const ASSIGNABLE_ROLE_LIST = ROLE_LIST;

export const GUEST_ROLE_OPTION = {
  value: "guest",
  label: "Guest (demo)",
};

export type UserRole = (typeof USER_ROLE)[keyof typeof USER_ROLE];

export type PermissionModule =
  | "menu"
  | "table"
  | "user"
  | "order"
  | "reservation"
  | "order-item"
  | "order-status"
  | "payment";

const MODULE_WRITE_ROLES: Record<PermissionModule, readonly UserRole[]> = {
  menu: [USER_ROLE.ADMIN],
  table: [USER_ROLE.ADMIN],
  user: [USER_ROLE.ADMIN],
  order: [USER_ROLE.ADMIN, USER_ROLE.CASHIER, USER_ROLE.GUEST],
  reservation: [USER_ROLE.ADMIN, USER_ROLE.CASHIER],
  "order-item": [
    USER_ROLE.ADMIN,
    USER_ROLE.CASHIER,
    USER_ROLE.KITCHEN,
    USER_ROLE.GUEST,
  ],
  // memindahkan status item (pending -> process -> ready -> served)
  "order-status": [
    USER_ROLE.ADMIN,
    USER_ROLE.CASHIER,
    USER_ROLE.KITCHEN,
    USER_ROLE.GUEST,
  ],
  payment: [USER_ROLE.ADMIN, USER_ROLE.CASHIER],
};

export const DELETE_ROLES: readonly UserRole[] = [USER_ROLE.ADMIN];

export function isGuestRole(role?: string | null): boolean {
  return role === USER_ROLE.GUEST;
}

export function canWriteModule(
  role: string | null | undefined,
  module: PermissionModule,
): boolean {
  if (!role) return false;
  return MODULE_WRITE_ROLES[module].includes(role as UserRole);
}

export function canDeleteRole(role?: string | null) {
  if (!role) return false;
  return DELETE_ROLES.includes(role as UserRole);
}
