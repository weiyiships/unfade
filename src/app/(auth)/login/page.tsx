import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { card, textLink } from "@/components/ui-classes";

export const metadata: Metadata = { title: "Log in · Unfade" };

/** FR-7 login. */
export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-4 sm:p-8">
      <div className={`${card} flex flex-col gap-6 p-6`}>
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Log in</h1>
          <p className="text-muted text-sm">
            Welcome back. Your restored photos are waiting.
          </p>
        </div>
        <AuthForm mode="login" />
      </div>
      <p className="text-center text-sm">
        New to Unfade?{" "}
        <Link href="/signup" className={textLink}>
          Create an account
        </Link>
      </p>
    </main>
  );
}
