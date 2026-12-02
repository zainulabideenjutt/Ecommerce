import { z } from "zod";

// Admin/Staff account rules, used by the API and the admin forms (same messages on both sides).
export const staffRoleSchema = z.enum(["admin", "staff"]);

export const createStaffUserSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  password: z.string().min(10, "Use at least 10 characters").max(128),
  role: staffRoleSchema,
});

export const updateStaffUserSchema = z
  .object({
    name: z.string().trim().min(2, "Enter a name").max(80).optional(),
    email: z.email("Enter a valid email address").trim().toLowerCase().optional(),
    password: z.string().min(10, "Use at least 10 characters").max(128).optional(),
    role: staffRoleSchema.optional(),
    disabled: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.email !== undefined ||
      v.password !== undefined ||
      v.role !== undefined ||
      v.disabled !== undefined,
    "Nothing to update",
  );

export const editStaffUserFormSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  password: z.union([z.literal(""), z.string().min(10, "Use at least 10 characters").max(128)]),
  role: staffRoleSchema,
});

export interface StaffUserRow {
  id: string;
  name: string;
  email: string;
  role: z.infer<typeof staffRoleSchema>;
  disabled: boolean;
  createdAt: number;
}
