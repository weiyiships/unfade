import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Sign up · Unfade" };

/** FR-7 signup. Restoring stays available without an account. */
export default function SignupPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-4 sm:p-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Create an account</h1>
        <p className="text-foreground/70 text-sm">
          Keep your restored photos and come back to them later. You can still
          restore a photo without an account.
        </p>
      </div>
      <AuthForm mode="signup" />
      <p className="text-sm">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium underline underline-offset-4"
        >
          Log in
        </Link>
      </p>
    </main>
  );
}
