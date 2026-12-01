import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

// Roles (FR-A8.1). Admin runs everything; Staff only processes orders and can see
// stock (no settings, reports, users or activity log); Customers have no admin access.
// Resources for later phases are declared now so the role shape stays stable.
export const statement = {
  ...defaultStatements,
  orders: ["read", "update"],
  catalog: ["read", "update"],
  customers: ["read", "update"],
  settings: ["read", "update"],
  reports: ["read"],
  activity: ["read"],
} as const;

export const ac = createAccessControl(statement);

export const roles = {
  admin: ac.newRole({
    ...adminAc.statements,
    orders: ["read", "update"],
    catalog: ["read", "update"],
    customers: ["read", "update"],
    settings: ["read", "update"],
    reports: ["read"],
    activity: ["read"],
  }),
  staff: ac.newRole({
    orders: ["read", "update"],
    catalog: ["read"],
  }),
  customer: ac.newRole({}),
};

export type Role = keyof typeof roles;
export const STAFF_ROLES = ["admin", "staff"] as const satisfies readonly Role[];
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(role: string | null | undefined): role is StaffRole {
  return role === "admin" || role === "staff";
}
