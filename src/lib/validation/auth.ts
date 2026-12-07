import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes (bcryptjs README). */
export const PASSWORD_MAX_BYTES = 72;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, { error: "Enter a valid email address" })
  .pipe(z.email({ error: "Enter a valid email address" }));

/** Signup form and `POST /api/auth/signup` (FR-7). */
export const signupSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, { error: "Enter your name" })
      .max(100, { error: "Name must be 100 characters or fewer" }),
    email,
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, {
        error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
      })
      .refine(
        (password) =>
          new TextEncoder().encode(password).length <= PASSWORD_MAX_BYTES,
        { error: `Password must be ${PASSWORD_MAX_BYTES} bytes or fewer` },
      ),
  })
  .strict();

/**
 * Login form and `POST /api/auth/login`. No password rules: a wrong password
 * of any length gets the same generic answer.
 */
export const loginSchema = z
  .object({
    email,
    password: z.string().min(1, { error: "Enter your password" }),
  })
  .strict();

export type SignupInput = z.input<typeof signupSchema>;
export type LoginInput = z.input<typeof loginSchema>;
