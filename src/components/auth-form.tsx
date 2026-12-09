"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import {
  loginSchema,
  PASSWORD_MIN_LENGTH,
  signupSchema,
} from "@/lib/validation/auth";
import { apiErrorSchema } from "@/lib/validation/restoration-view";
import { Button } from "./ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "./ui/field";
import { Input } from "./ui/input";
import { DecorativeSpinner } from "./ui/spinner";

type Mode = "signup" | "login";
type FieldName = "name" | "email" | "password";

const COPY = {
  signup: { submit: "Sign up", url: "/api/auth/signup" },
  login: { submit: "Log in", url: "/api/auth/login" },
} as const;

const GENERIC_ERROR = "Something went wrong. Please try again.";

/** Signup and login forms (FR-7). Validates with the shared schemas first. */
export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const id = useId();
  const errorId = `${id}-error`;
  const [error, setError] = useState<{
    message: string;
    field?: FieldName;
  } | null>(null);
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

  const fieldProps = (field: FieldName) => ({
    "aria-invalid": error?.field === field ? true : undefined,
    "aria-describedby": error?.field === field ? errorId : undefined,
  });

  return (
    <form noValidate onSubmit={submit} className="w-full">
      <FieldGroup>
        {mode === "signup" && (
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              id={`${id}-name`}
              name="name"
              autoComplete="name"
              {...fieldProps("name")}
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            {...fieldProps("email")}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
          <Input
            id={`${id}-password`}
            name="password"
            type="password"
            autoComplete={
              mode === "signup" ? "new-password" : "current-password"
            }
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
          {mode === "signup" && (
            <FieldDescription id={`${id}-hint`}>
              At least {PASSWORD_MIN_LENGTH} characters.
            </FieldDescription>
          )}
        </Field>

        {error && <FieldError id={errorId}>{error.message}</FieldError>}

        <Button type="submit" disabled={sending} className="w-full">
          {sending && <DecorativeSpinner />}
          {COPY[mode].submit}
        </Button>
      </FieldGroup>
    </form>
  );
}
