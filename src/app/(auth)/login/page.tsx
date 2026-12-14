import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { title: "Log in · Unfade" };

/** FR-7 login, laid out like shadcn/ui's login-01 block. */
export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">Log in to your account</h1>
          </CardTitle>
          <CardDescription>
            Enter your email and password to see your restored photos.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <AuthForm mode="login" />
          <p className="text-muted-foreground text-center text-sm">
            New to Unfade?{" "}
            <Link
              href="/signup"
              className="text-foreground underline underline-offset-4"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
