import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Log in · Unfade" };

/** FR-7 login. */
export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-4 sm:p-8">
      <h1 className="text-2xl font-semibold">Log in</h1>
      <AuthForm mode="login" />
      <p className="text-sm">
        New to Unfade?{" "}
        <Link
          href="/signup"
          className="font-medium underline underline-offset-4"
        >
          Create an account
        </Link>
      </p>
    </main>
  );
}
