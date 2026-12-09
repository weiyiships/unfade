import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { card, textLink } from "@/components/ui-classes";

export const metadata: Metadata = { title: "Sign up · Unfade" };

/** FR-7 signup. Restoring stays available without an account. */
export default function SignupPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-4 sm:p-8">
      <div className={`${card} flex flex-col gap-6 p-6`}>
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold tracking-tight">
            Create an account
          </h1>
          <p className="text-muted text-sm">
            Keep your restored photos and come back to them later. You can still
            restore a photo without an account.
          </p>
        </div>
        <AuthForm mode="signup" />
      </div>
      <p className="text-center text-sm">
        Already have an account?{" "}
        <Link href="/login" className={textLink}>
          Log in
        </Link>
      </p>
    </main>
  );
}
