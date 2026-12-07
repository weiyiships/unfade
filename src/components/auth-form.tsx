"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import {
  loginSchema,
  PASSWORD_MIN_LENGTH,
  signupSchema,
} from "@/lib/validation/auth";
import { apiErrorSchema } from "@/lib/validation/restoration-view";

type Mode = "signup" | "login";
type Field = "name" | "email" | "password";

const COPY = {
  signup: { submit: "Sign up", url: "/api/auth/signup" },
  login: { submit: "Log in", url: "/api/auth/login" },
} as const;

const GENERIC_ERROR = "Something went wrong. Please try again.";

const inputClass =
  "border-foreground/30 bg-background focus-visible:outline-foreground aria-[invalid=true]:border-danger min-h-11 rounded-lg border px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2";

/** Signup and login forms (FR-7). Validates with the shared schemas first. */
export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const id = useId();
  const errorId = `${id}-error`;
  const [error, setError] = useState<{ message: string; field?: Field } | null>(
    null,
  );
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const raw = {
      ...(mode === "signup" ? { name: String(form.get("name") ?? "") } : {}),
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };
    const parsed = (mode === "signup" ? signupSchema : loginSchema).safeParse(
      raw,
    );
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      setError({
        message: issue?.message ?? GENERIC_ERROR,
        field:
          field === "name" || field === "email" || field === "password"
            ? field
            : undefined,
      });
      return;
    }

    setSending(true);
    setError(null);
    try {
      const response = await fetch(COPY[mode].url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (response.ok) {
        router.push("/");
        router.refresh();
        return;
      }
      const body = apiErrorSchema.safeParse(
        await response.json().catch(() => null),
      );
      setError({
        message:
          response.status < 500 && body.success
            ? body.data.error.message
            : GENERIC_ERROR,
      });
    } catch {
      setError({ message: GENERIC_ERROR });
    } finally {
      setSending(false);
    }
  }

  const fieldProps = (field: Field) => ({
    "aria-invalid": error?.field === field ? true : undefined,
    "aria-describedby": error?.field === field ? errorId : undefined,
  });

  return (
    <form noValidate onSubmit={submit} className="flex w-full flex-col gap-4">
      {mode === "signup" && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          Name
          <input
            name="name"
            autoComplete="name"
            className={inputClass}
            {...fieldProps("name")}
          />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          className={inputClass}
          {...fieldProps("email")}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Password
        <input
          name="password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          className={inputClass}
          aria-describedby={
            [
              mode === "signup" ? `${id}-hint` : "",
              error?.field === "password" ? errorId : "",
            ]
              .filter(Boolean)
              .join(" ") || undefined
          }
          aria-invalid={error?.field === "password" ? true : undefined}
        />
      </label>
      {mode === "signup" && (
        <p id={`${id}-hint`} className="text-foreground/70 -mt-3 text-sm">
          At least {PASSWORD_MIN_LENGTH} characters.
        </p>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-danger text-sm">
          {error.message}
        </p>
      )}

      <button
        type="submit"
        disabled={sending}
        className="bg-foreground text-background focus-visible:outline-foreground min-h-11 rounded-lg px-4 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {COPY[mode].submit}
      </button>
    </form>
  );
}
